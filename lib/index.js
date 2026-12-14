/**
 * 代码问答台的宿主半：
 *  - 用插件自己的 webServer 路由读取本机工作区（扫描目录、读文件、静态摘要）；
 *  - 通过可选的 llm / agentDefaultModel 服务，把「讲解文件 / 讲解模块 / 代码地图 / 代码问答」
 *    以 SSE 流式吐给浏览器半。
 *
 * 设计约束：
 *  - 路由全部 auth: 'required'，未登录的匿名请求由 webServer 直接拒绝；
 *  - 只读：任何接口都不写文件，也不接受任意命令；
 *  - 所有路径都先做「工作区根目录内」校验（含 realpath），避免越界读取。
 */

import { promises as fsp } from 'node:fs'
import { basename, resolve, sep } from 'node:path'

import {
  analyzeText,
  describeModuleDigest,
  detectLanguage,
  extractDocComment,
  isAnalyzableFile,
  looksLikeObjectiveC,
  moduleOf,
  IGNORED_DIRS,
  LANGUAGE_LABELS,
} from './analyze.js'

export const name = 'dsh-code-qa'
export const inject = ['webServer']

const PREFIX = '/code-workbench'
const API_PREFIX = PREFIX + '/api/'
const MAX_ENTRIES = 5000
const MAX_DIRS = 4000
const MAX_SCAN_DEPTH = 9
const MAX_FILE_BYTES = 512 * 1024
const MAX_BODY_BYTES = 2 * 1024 * 1024
const MAX_CONTEXT_CHARS = 40000
const PLUGIN_VERSION = '1.3.0'

const runtime = {
  llm: null,
  agentDefaultModel: null,
  defaultDirectory: '',
}

/** 由 workspaceRegistry 提供的真实工作区列表；没有该服务时返回空数组。 */
let listWorkspaces = () => []

/**
 * 取一个活动会话 id 交给模型适配器。
 *
 * opencode-go 之类的网关要求请求带 `x-opencode-session`，没有就 400 MissingSessionID；
 * DSH 的适配器用 GenerateOptions.sessionId 生成这个头。面板本身不属于任何会话，所以优先借一个
 * 正在运行的会话；宿主里一个都没有时退回一个稳定的面板级 id。
 */
let pickSessionId = () => ''
const PANEL_SESSION_FALLBACK = 'code-workbench-panel'

function messageOf(error) {
  if (!error) return '未知错误'
  if (typeof error === 'string') return error
  return String(error.message || error.error || error)
}

function normalizeModel(value) {
  if (!value) return null
  if (typeof value === 'string') {
    const text = value.trim()
    const slash = text.indexOf('/')
    if (slash > 0 && slash < text.length - 1) return { provider: text.slice(0, slash), model: text.slice(slash + 1) }
    return null
  }
  if (typeof value === 'object') {
    const provider = String(value.provider || value.providerId || '').trim()
    const model = String(value.model || value.id || '').trim()
    if (!provider || !model) return null
    return { provider, model }
  }
  return null
}

function followModel() {
  try {
    const selection = runtime.agentDefaultModel && typeof runtime.agentDefaultModel.currentSelection === 'function'
      ? runtime.agentDefaultModel.currentSelection()
      : null
    return normalizeModel(selection)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------- HTTP 小工具

function sendJson(res, status, value) {
  if (res.writableEnded) return
  const body = JSON.stringify(value)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
    'content-length': String(Buffer.byteLength(body, 'utf8')),
  })
  res.end(body)
}

async function readJsonBody(req, limitBytes = MAX_BODY_BYTES) {
  const chunks = []
  let total = 0
  for await (const chunk of req) {
    total += chunk.length
    if (total > limitBytes) throw new Error('请求体过大（上限 ' + Math.round(limitBytes / 1024) + ' KB）')
    chunks.push(chunk)
  }
  if (chunks.length === 0) return {}
  const text = Buffer.concat(chunks).toString('utf8').trim()
  if (text === '') return {}
  try {
    const parsed = JSON.parse(text)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    throw new Error('请求体不是合法 JSON')
  }
}

// ---------------------------------------------------------------- 路径与扫描

async function assertRoot(rootInput) {
  const raw = String(rootInput || '').trim()
  if (!raw) throw new Error('请先选择要阅读的代码目录')
  const root = resolve(raw)
  let stat
  try {
    stat = await fsp.stat(root)
  } catch {
    throw new Error('目录不存在或不可读：' + root)
  }
  if (!stat.isDirectory()) throw new Error('不是目录：' + root)
  return { root, realRoot: await fsp.realpath(root) }
}

async function resolveInside(realRoot, relPath) {
  const rel = String(relPath || '').replace(/\\/g, '/').replace(/^\/+/, '')
  if (!rel) throw new Error('缺少文件路径')
  if (rel.split('/').includes('..')) throw new Error('路径越界')
  const target = resolve(realRoot, rel)
  if (target !== realRoot && !target.startsWith(realRoot + sep)) throw new Error('路径越界')
  let real
  try {
    real = await fsp.realpath(target)
  } catch {
    throw new Error('文件不存在：' + rel)
  }
  if (real !== realRoot && !real.startsWith(realRoot + sep)) throw new Error('符号链接指向工作区之外：' + rel)
  return real
}

/** 递归扫描工作区，返回扁平文件表与模块统计（有上限、有深度限制、跳过依赖与产物目录）。 */
async function scanWorkspace(rootInput) {
  const { root, realRoot } = await assertRoot(rootInput)
  const files = []
  const pending = [{ dir: realRoot, rel: '', depth: 0 }]
  let truncated = false
  let directories = 0
  let mFilesSampled = 0
  let mFilesObjectiveC = 0
  while (pending.length > 0) {
    if (directories >= MAX_DIRS) {
      truncated = true
      break
    }
    const current = pending.shift()
    directories += 1
    let entries
    try {
      entries = await fsp.readdir(current.dir, { withFileTypes: true })
    } catch {
      continue
    }
    entries.sort((left, right) => left.name.localeCompare(right.name))
    for (const entry of entries) {
      if (files.length >= MAX_ENTRIES) {
        truncated = true
        break
      }
      if (entry.name.startsWith('.')) continue
      const rel = current.rel ? current.rel + '/' + entry.name : entry.name
      if (entry.isDirectory()) {
        if (IGNORED_DIRS.has(entry.name.toLowerCase())) continue
        if (current.depth + 1 > MAX_SCAN_DEPTH) {
          truncated = true
          continue
        }
        pending.push({ dir: resolve(current.dir, entry.name), rel, depth: current.depth + 1 })
        continue
      }
      if (!entry.isFile()) continue
      if (!isAnalyzableFile(entry.name)) continue
      let size = 0
      let mtimeMs = 0
      try {
        const stat = await fsp.stat(resolve(current.dir, entry.name))
        size = stat.size
        mtimeMs = stat.mtimeMs
      } catch {
        continue
      }
      let lang = detectLanguage(rel)
      if (lang === 'matlab' && /\.m$/i.test(entry.name) && mFilesSampled < 200) {
        // `.m` 既可能是 MATLAB 也可能是 Objective-C：抽样读头部做判定，超出抽样上限的按样本多数归类。
        try {
          const head = await readHead(resolve(current.dir, entry.name), 4096)
          const objectiveC = looksLikeObjectiveC(head)
          if (objectiveC) mFilesObjectiveC += 1
          mFilesSampled += 1
          lang = objectiveC ? 'objectivec' : 'matlab'
        } catch {
          /* 读不到头部就按扩展名的默认判断 */
        }
      } else if (lang === 'matlab' && mFilesSampled >= 200) {
        lang = mFilesObjectiveC * 2 > mFilesSampled ? 'objectivec' : 'matlab'
      }
      files.push({ path: rel, size, mtimeMs, lang })
    }
    if (truncated && files.length >= MAX_ENTRIES) break
  }
  files.sort((left, right) => left.path.localeCompare(right.path))
  const modules = []
  const byModule = new Map()
  for (const file of files) {
    const moduleName = moduleOf(file.path)
    if (!byModule.has(moduleName)) {
      const record = { name: moduleName, files: 0, bytes: 0 }
      byModule.set(moduleName, record)
      modules.push(record)
    }
    const record = byModule.get(moduleName)
    record.files += 1
    record.bytes += file.size
  }
  modules.sort((left, right) => (left.name === '(root)' ? -1 : right.name === '(root)' ? 1 : left.name.localeCompare(right.name)))
  const signature = files.length + ':' + files.reduce((sum, file) => sum + Math.max(0, Math.round(file.mtimeMs)), 0)
  return {
    root,
    name: basename(root) || root,
    files,
    modules,
    truncated,
    count: files.length,
    signature,
  }
}

async function readSourceFile(rootInput, relPath) {
  const { root, realRoot } = await assertRoot(rootInput)
  const real = await resolveInside(realRoot, relPath)
  const stat = await fsp.stat(real)
  if (!stat.isFile()) throw new Error('不是文件：' + relPath)
  if (stat.size > MAX_FILE_BYTES) {
    throw new Error('文件过大（' + Math.round(stat.size / 1024) + ' KB，上限 ' + Math.round(MAX_FILE_BYTES / 1024) + ' KB）')
  }
  const buffer = await fsp.readFile(real)
  if (buffer.includes(0)) throw new Error('这是二进制文件，无法作为代码阅读：' + relPath)
  const text = buffer.toString('utf8')
  const normalized = String(relPath).replace(/\\/g, '/').replace(/^\/+/, '')
  return {
    root,
    path: normalized,
    text,
    mtimeMs: stat.mtimeMs,
    digest: analyzeText({ path: normalized, text }),
  }
}

/** 只读文件头部若干字节：仓库结构地图只需要首行文档注释，没必要整文件读入。 */
async function readHead(realPath, bytes = 8192) {
  const handle = await fsp.open(realPath, 'r')
  try {
    const buffer = Buffer.alloc(bytes)
    const { bytesRead } = await handle.read(buffer, 0, bytes, 0)
    return buffer.subarray(0, bytesRead).toString('utf8')
  } finally {
    await handle.close()
  }
}

// ---------------------------------------------------------------- 模型上下文

function clip(text, limit) {
  const value = String(text || '')
  return value.length <= limit ? value : value.slice(0, limit) + '\n…（已截断）'
}

function readmeExcerpt(root, files) {
  const candidates = files
    .filter(file => /^(README|readme)(\.(md|markdown|txt))?$/i.test(file.path) || /^docs?\/(readme|index)\.(md|markdown)$/i.test(file.path))
    .slice(0, 2)
  return candidates
}

/** 生成「仓库结构」上下文：模块、每个模块的代表文件与首行说明，以及 README 摘要。 */
async function buildRepoContext(rootInput, scan, maxChars) {
  const { realRoot } = await assertRoot(rootInput)
  const limit = Number.isFinite(maxChars) && maxChars > 0 ? Math.floor(maxChars) : 26000
  const lines = []
  lines.push('仓库：' + scan.name + '（' + scan.count + ' 个可读文件，' + scan.modules.length + ' 个模块）')
  const languageCounts = new Map()
  for (const file of scan.files) {
    if (file.lang === 'text') continue
    languageCounts.set(file.lang, (languageCounts.get(file.lang) || 0) + 1)
  }
  const topLanguages = Array.from(languageCounts.entries()).sort((left, right) => right[1] - left[1]).slice(0, 6)
  if (topLanguages.length > 0) {
    lines.push('主要语言：' + topLanguages.map(([language, count]) => (LANGUAGE_LABELS[language] || language) + '×' + count).join('、'))
  }
  // 递归目录轮廓：问答时要能看见「子文件夹里也有代码」，而不是只有第一层模块。
  const dirCounts = new Map()
  for (const file of scan.files) {
    const segments = file.path.split('/')
    for (let i = 1; i < segments.length; i += 1) {
      const key = segments.slice(0, i).join('/')
      dirCounts.set(key, (dirCounts.get(key) || 0) + 1)
    }
  }
  if (dirCounts.size > 0) {
    const outline = Array.from(dirCounts.entries())
      .filter(([key]) => key.split('/').length <= 3)
      .sort((left, right) => left[0].localeCompare(right[0]))
      .slice(0, 120)
    if (outline.length > 0) {
      lines.push('目录结构（含所有子目录的累计文件数）：')
      for (const [dir, count] of outline) {
        lines.push('  '.repeat(dir.split('/').length - 1) + '- ' + dir + '/ (' + count + ')')
      }
    }
  }
  if (scan.truncated) lines.push('（文件过多，扫描结果已截断）')
  const perModule = new Map()
  for (const file of scan.files) {
    const moduleName = moduleOf(file.path)
    if (!perModule.has(moduleName)) perModule.set(moduleName, [])
    perModule.get(moduleName).push(file)
  }
  let budget = Math.max(1500, Math.min(9000, Math.floor(limit * 0.35)))
  for (const moduleInfo of scan.modules.slice(0, 40)) {
    const files = perModule.get(moduleInfo.name) || []
    const ranked = files
      .slice()
      .sort((left, right) => {
        const entryScore = file => (/^(index|main|app|server|cli|__init__|mod|lib)\./i.test(basename(file.path)) ? 0 : 1)
        return entryScore(left) - entryScore(right) || right.size - left.size
      })
      .slice(0, 4)
    const described = []
    for (const file of ranked) {
      if (budget > 0) {
        try {
          const real = await resolveInside(realRoot, file.path)
          const head = await readHead(real, 8192)
          const doc = extractDocComment(head, detectLanguage(file.path, head))
          const firstLine = doc ? doc.split('\n')[0].slice(0, 110) : ''
          budget -= firstLine.length
          described.push({
            path: file.path,
            langLabel: LANGUAGE_LABELS[file.lang] || file.lang,
            size: file.size,
            doc: firstLine,
            counts: {},
            codeLines: Math.max(1, Math.round(file.size / 32)),
          })
        } catch {
          /* 读不到头部就只保留文件条目 */
        }
      }
      if (!described.some(item => item.path === file.path)) {
        described.push({
          path: file.path,
          langLabel: LANGUAGE_LABELS[file.lang] || file.lang,
          size: file.size,
          doc: '',
          counts: {},
          codeLines: Math.max(1, Math.round(file.size / 32)),
        })
      }
    }
    lines.push(describeModuleDigest(moduleInfo.name, described, 6))
  }
  if (scan.modules.length > 40) lines.push('（模块过多，仅列出前 40 个模块）')
  const readmes = readmeExcerpt(scan.root, scan.files)
  for (const file of readmes) {
    try {
      const real = await resolveInside(realRoot, file.path)
      // 只读头部：README 可能是几十 MB 的生成物，整文件读入会把宿主内存拖垮。
      const head = await readHead(real, 8192)
      lines.push('\nREADME 摘要（' + file.path + '）：\n' + clip(head, 1400))
    } catch {
      /* README 读不到不影响结构地图 */
    }
  }
  return clip(lines.join('\n'), limit)
}

// ---------------------------------------------------------------- 提示词

const SYSTEMS = {
  zh: {
    explainFile: [
      '你是资深软件工程师，正在给同事讲清一份代码库里的一个文件。',
      '用中文回答，Markdown 排版，结构固定为：',
      '1. 一句话结论（这个文件负责什么）；',
      '2. 关键组成（按函数/类/接口列出，引用真实名字与行号）；',
      '3. 执行流程或数据流（有调用关系时按步骤写）；',
      '4. 依赖与外部影响（读写了什么、被谁调用，依据导入与符号判断）；',
      '5. 风险与可改进点（最多 3 条，指出具体位置）。',
      '只能依据给出的代码与摘要，不要编造不存在的函数、文件或行为；信息不足时明确说「从代码看无法确定」。',
    ].join('\n'),
    explainModule: [
      '你是资深软件工程师，正在给同事介绍一个代码文件夹（包含它的所有子文件夹）。',
      '用中文回答，Markdown 排版：先给文件夹定位（它在系统里承担什么），再按子文件夹/文件说明各自职责，',
      '然后画出一段简明的调用/数据流（用文字或有序列表），最后给 2-3 条风险与改进建议。',
      '引用真实文件路径、函数名与行号；不要编造不存在的文件或行为。',
    ].join('\n'),
    map: [
      '你是资深软件工程师，正在为一份代码库写「代码地图」，供同事快速上手。',
      '用中文回答，Markdown 排版：',
      '1. 项目定位与运行入口；',
      '2. 按子文件夹展开的结构清单（每个文件夹一句话职责 + 代表文件，必须覆盖给出的各级子目录）；',
      '3. 关键数据流或调用链（从入口到核心逻辑）；',
      '4. 阅读顺序建议（先看哪 3-5 个文件）；',
      '5. 明显的技术债或风险（最多 3 条）。',
      '只能依据给出的目录结构与摘要；不要编造不存在的模块。',
    ].join('\n'),
    chat: [
      '你是嵌在代码阅读器里的资深工程师搭档，正在和用户讨论这份代码库。',
      '用中文回答，Markdown 排版；优先引用具体文件路径、函数名与行号。',
      '回答保持聚焦：先用 1-2 句给出结论，再按需展开；不要重复用户已经知道的内容。',
      '只能依据提供的代码与上下文作答；不确定时明确说明缺什么信息，不要编造不存在的代码。',
    ].join('\n'),
  },
  en: {
    explainFile: [
      'You are a senior software engineer explaining one file of a codebase to a colleague.',
      'Answer in English with Markdown, in this fixed structure:',
      '1. one-sentence purpose;',
      '2. key parts (functions/classes/interfaces, with their real names and line numbers);',
      '3. control or data flow as ordered steps;',
      '4. dependencies and side effects based on imports and symbols;',
      '5. risks and improvements (at most 3, with locations).',
      'Use only the provided code and digest; never invent functions, files, or behaviour; say "the code does not determine this" when unsure.',
    ].join('\n'),
    explainModule: [
      'You are a senior software engineer introducing one code folder (including all of its subfolders).',
      'Answer in English with Markdown: state the folder\'s role, explain each subfolder and file, sketch the control/data flow, then give 2-3 risks or improvements.',
      'Cite real paths, symbol names and line numbers; never invent files or behaviour.',
    ].join('\n'),
    map: [
      'You are a senior software engineer writing a codebase map for a new teammate.',
      'Answer in English with Markdown: project purpose and entry point; a structure list covering every given subfolder with a one-line role and representative files; key flows; suggested reading order; at most 3 notable risks.',
      'Use only the provided structure and digests; never invent modules.',
    ].join('\n'),
    chat: [
      'You are a senior engineer embedded in a code reader, discussing this codebase with the user.',
      'Answer in English with Markdown and cite real file paths, symbol names, and line numbers.',
      'Stay focused: give the conclusion in 1-2 sentences first, then expand as needed.',
      'Use only the provided code and context; when unsure, say what is missing instead of inventing code.',
    ].join('\n'),
  },
}

function pickSystems(lang) {
  return lang === 'en' ? SYSTEMS.en : SYSTEMS.zh
}

/** MATLAB 文件额外的讲解要求：参数、toolbox 依赖、维度与性能，都是看懂 MATLAB 工程的关键点。 */
const MATLAB_HINT = {
  zh: '\n这份文件是 MATLAB 代码：请额外说明每个函数的输入/输出参数与调用约束（arguments 块、nargin/nargout 约定）、依赖的 toolbox 函数、可能的数据维度/内存与向量化性能风险；classdef 请说明 properties/methods 的组织。',
  en: '\nThis file is MATLAB: also cover each function\'s inputs/outputs and call constraints (arguments block, nargin/nargout conventions), the toolbox functions it relies on, and likely data dimensions, memory and vectorization risks; for classdef, explain how properties/methods are organised.',
}

function fileSection(file, limit = 16000) {
  const header = ['文件：' + file.path, '语言：' + (LANGUAGE_LABELS[file.digest.lang] || file.digest.lang), '行数：' + file.digest.lines, '']
  return header.join('\n') + '```' + file.digest.lang + '\n' + clip(file.text, limit) + '\n```'
}

// ---------------------------------------------------------------- SSE 与模型流

async function streamModel(emit, options, signal) {
  const llm = runtime.llm
  if (!llm || typeof llm.stream !== 'function') throw new Error('当前宿主没有可用的模型服务，无法生成讲解或回答')
  if (!options.model) throw new Error('没有可用的模型：请在右侧选择模型，或先在 DSH 里设置默认模型')
  let text = ''
  let usage = null
  let finishKind = ''
  const streamOptions = {
    provider: options.model.provider,
    model: options.model.model,
    system: options.system,
    temperature: 0.2,
    messages: options.messages,
    signal,
  }
  // 有会话 id 就带上：opencode-go 一类网关靠它生成 x-opencode-session，否则直接 400。
  if (options.sessionId) streamOptions.sessionId = options.sessionId
  const stream = llm.stream(streamOptions)
  emit('start', { model: options.model.provider + '/' + options.model.model })
  for await (const chunk of stream) {
    // 客户端已断开时不再消费后续增量：adapter 即使用自己的取消语义，也不该继续烧 token。
    if (signal && signal.aborted) break
    if (!chunk) continue
    if (chunk.type === 'text-delta') {
      const piece = String(chunk.text || '')
      if (piece) {
        text += piece
        emit('delta', { text: piece })
      }
      continue
    }
    if (chunk.type === 'usage') {
      usage = chunk.usage || usage
      continue
    }
    if (chunk.type === 'finish') {
      const reason = chunk.reason || {}
      finishKind = String(reason.kind || '')
      if (reason.kind === 'error') throw new Error((reason.failure && reason.failure.message) || '模型调用失败')
      if (reason.kind === 'aborted') throw Object.assign(new Error('已停止生成'), { aborted: true })
      if (reason.kind === 'max-tokens') emit('notice', { text: '输出达到模型长度上限，回答可能被截断' })
    }
  }
  if (!text.trim()) throw new Error('模型没有返回内容')
  emit('done', { text, usage, finish: finishKind })
  emit('end', { ok: true })
}

function createSseWriter(res) {
  return (event, data) => {
    if (res.writableEnded || res.destroyed) return
    try {
      res.write('event: ' + event + '\ndata: ' + JSON.stringify(data || {}) + '\n\n')
    } catch {
      /* 客户端已经断开 */
    }
  }
}

async function openSse(req, res) {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  })
  if (typeof res.flushHeaders === 'function') res.flushHeaders()
  // 心跳：长排队或慢首字时别让中间层按空闲超时切断连接。
  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) return
    try {
      res.write(': ping\n\n')
    } catch {
      /* 客户端已断开 */
    }
  }, 15000)
  const controller = new AbortController()
  // 客户端断开时 res 会 close；正常结束时 writableEnded 已为 true，不会误中止。
  const onClose = () => {
    if (!res.writableEnded) controller.abort()
  }
  res.on('close', onClose)
  const write = createSseWriter(res)
  return {
    signal: controller.signal,
    write,
    close() {
      clearInterval(heartbeat)
      res.off('close', onClose)
      if (!res.writableEnded) res.end()
    },
  }
}

// ---------------------------------------------------------------- 业务路由

function moduleFiles(scan, moduleName) {
  return scan.files.filter(file => moduleOf(file.path) === moduleName)
}

/** 文件夹口径（含所有子文件夹）：'' 或 '(root)' 表示根目录直属文件，其余按前缀匹配。 */
function folderFiles(scan, folder) {
  const name = String(folder || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  if (!name || name === '(root)') return scan.files.filter(file => !file.path.includes('/'))
  return scan.files.filter(file => file.path === name || file.path.startsWith(name + '/'))
}

async function buildModuleContext(root, scan, folderName) {
  const folder = String(folderName || '').replace(/\\/g, '/').replace(/^\/+|\/+$/g, '')
  const files = folderFiles(scan, folder)
  if (files.length === 0) throw new Error('文件夹里没有可读文件：' + (folder || '(root)'))
  const { realRoot } = await assertRoot(root)
  const ranked = files.slice().sort((left, right) => right.size - left.size)
  const digests = []
  const loaded = []
  let budget = 36000
  for (const file of ranked) {
    if (loaded.length >= 3 || budget <= 0) break
    if (file.size > 220 * 1024) continue
    try {
      const real = await resolveInside(realRoot, file.path)
      const text = await fsp.readFile(real, 'utf8')
      const digest = analyzeText({ path: file.path, text: clip(text, 60000) })
      digests.push({ path: file.path, langLabel: LANGUAGE_LABELS[digest.lang] || digest.lang, codeLines: digest.codeLines, doc: digest.doc, counts: digest.counts })
      const slice = clip(text, Math.min(14000, Math.max(2000, budget)))
      budget -= slice.length
      loaded.push({ path: file.path, lang: digest.lang, text: slice })
    } catch {
      continue
    }
  }
  for (const file of files) {
    if (digests.some(item => item.path === file.path)) continue
    digests.push({ path: file.path, langLabel: LANGUAGE_LABELS[file.lang] || file.lang, codeLines: Math.max(1, Math.round(file.size / 32)), doc: '', counts: {} })
  }
  const subfolders = new Set()
  for (const file of files) {
    const segments = file.path.split('/')
    for (let i = 1; i < segments.length - 1; i += 1) subfolders.add(segments.slice(0, i + 1).join('/'))
  }
  const digestText = describeModuleDigest(folder || '(root)', digests, 60)
  const bodies = loaded.map(file => '### ' + file.path + '\n```' + file.lang + '\n' + file.text + '\n```').join('\n\n')
  const header = '文件夹：' + (folder || '(root)')
    + '（含 ' + files.length + ' 个可读文件、' + subfolders.size + ' 个子文件夹；以下是整个子树的代码与摘要）'
  return clip(header + '\n\n' + digestText + '\n\n' + bodies, MAX_CONTEXT_CHARS)
}

async function handleApi(req, res, method, payload) {
  const lang = payload.lang === 'en' ? 'en' : 'zh'
  const systems = pickSystems(lang)

  if (method === 'defaults') {
    const models = await listModels()
    // 宿主默认目录常常是 profile 目录（没有代码）；DSH 工作区才是用户真正的代码目录，优先给它。
    const workspaces = listWorkspaces()
    const preferred = (workspaces[0] && workspaces[0].path) || runtime.defaultDirectory
    return sendJson(res, 200, {
      ok: true,
      value: {
        defaultDirectory: preferred,
        workspaces,
        defaultModel: followModel(),
        models,
        llm: Boolean(runtime.llm && typeof runtime.llm.stream === 'function'),
        version: PLUGIN_VERSION,
      },
    })
  }

  if (method === 'scan') {
    const scan = await scanWorkspace(payload.root)
    return sendJson(res, 200, { ok: true, value: scan })
  }

  if (method === 'file') {
    const file = await readSourceFile(payload.root, payload.path)
    return sendJson(res, 200, { ok: true, value: file })
  }

  if (method === 'models') {
    return sendJson(res, 200, { ok: true, value: { models: await listModels(), defaultModel: followModel() } })
  }

  if (method === 'diag') {
    // 面板上的「自检」：说明模型服务到底能不能用、用的是哪个模型、一次最小调用失败在哪里。
    const llm = runtime.llm
    const providers = []
    try {
      if (llm && typeof llm.listProviders === 'function') {
        for (const item of llm.listProviders() || []) providers.push(String((item && item.id) || item))
      }
    } catch {
      /* provider 目录读不到不影响结论 */
    }
    const models = await listModels()
    const model = followModel() || (models[0] ? { provider: models[0].provider, model: models[0].id } : null)
    const sessionId = pickSessionId() || PANEL_SESSION_FALLBACK
    const report = {
      version: PLUGIN_VERSION,
      llmService: Boolean(llm),
      streamMethod: Boolean(llm && typeof llm.stream === 'function'),
      defaultModel: followModel(),
      providers,
      modelCount: models.length,
      models: models.slice(0, 8).map(item => item.provider + '/' + item.id),
      workspaceCount: listWorkspaces().length,
      defaultDirectory: runtime.defaultDirectory,
      sessionId,
      liveSessions: pickSessionId() ? 'live' : 'fallback',
      probe: null,
    }
    if (!llm || typeof llm.stream !== 'function') {
      report.probe = { ok: false, error: '宿主没有可用的 llm 服务（或未注入）' }
    } else if (!model) {
      report.probe = { ok: false, error: '没有解析到任何模型：默认模型为空，模型列表也为空' }
    } else {
      const startedAt = Date.now()
      try {
        let text = ''
        const stream = llm.stream({
          provider: model.provider,
          model: model.model,
          sessionId,
          system: '只回复 ok 两个字符。',
          messages: [{ role: 'user', content: [{ type: 'text', text: '回复 ok' }] }],
          maxTokens: 16,
        })
        for await (const chunk of stream) {
          if (!chunk) continue
          if (chunk.type === 'text-delta') text += String(chunk.text || '')
          if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'error') {
            throw new Error((chunk.reason.failure && chunk.reason.failure.message) || '模型返回 error')
          }
          if (chunk.type === 'finish' && chunk.reason && chunk.reason.kind === 'aborted') {
            throw new Error((chunk.reason.failure && chunk.reason.failure.message) || '模型中止')
          }
        }
        report.probe = { ok: true, model: model.provider + '/' + model.model, text: text.slice(0, 120), ms: Date.now() - startedAt }
      } catch (error) {
        report.probe = { ok: false, model: model.provider + '/' + model.model, error: messageOf(error), ms: Date.now() - startedAt }
      }
    }
    console.log('[dsh-code-workbench] 自检：' + JSON.stringify(report.probe))
    return sendJson(res, 200, { ok: true, value: report })
  }

  if (method === 'explain' || method === 'map' || method === 'chat') {
    const scope = String(payload.scope || (method === 'chat' ? 'chat' : 'file'))
    let model = normalizeModel(payload.model) || followModel()
    if (!model) {
      // 默认模型缺失时退到模型目录里的第一个可选项，别让「讲解」直接死在模型解析上。
      try {
        const rows = await listModels()
        if (rows[0]) model = { provider: rows[0].provider, model: rows[0].id }
      } catch {
        /* 目录读不到就保持 null，交由 streamModel 报出明确原因 */
      }
    }
    const sessionId = pickSessionId() || PANEL_SESSION_FALLBACK
    const sse = await openSse(req, res)
    try {
      if (method === 'explain' && scope === 'file') {
        const file = await readSourceFile(payload.root, payload.path)
        const matlabHint = file.digest.lang === 'matlab' ? (MATLAB_HINT[lang] || MATLAB_HINT.zh) : ''
        await streamModel(sse.write, {
          model,
          sessionId,
          system: systems.explainFile + matlabHint,
          messages: [{ role: 'user', content: [{ type: 'text', text: fileSection(file, 60000) + (payload.focus ? '\n用户特别关注：' + clip(payload.focus, 2000) : '') }] }],
        }, sse.signal)
      } else if (method === 'explain' && scope === 'module') {
        const scan = await scanWorkspace(payload.root)
        const folderName = String(payload.folder || payload.module || '')
        const context = await buildModuleContext(scan.root, scan, folderName)
        await streamModel(sse.write, {
          model,
          sessionId,
          system: systems.explainModule,
          messages: [{ role: 'user', content: [{ type: 'text', text: context }] }],
        }, sse.signal)
      } else if (method === 'map' || (method === 'explain' && scope === 'repo')) {
        const scan = await scanWorkspace(payload.root)
        const context = await buildRepoContext(scan.root, scan)
        await streamModel(sse.write, {
          model,
          sessionId,
          system: systems.map,
          messages: [{ role: 'user', content: [{ type: 'text', text: context }] }],
        }, sse.signal)
      } else if (method === 'chat') {
        const question = String(payload.question || '').trim()
        if (!question) throw new Error('缺少问题内容')
        const scan = await scanWorkspace(payload.root)
        // 越具体的信息越靠前：选中片段 → 当前文件 → 附带文件 → 仓库结构。
        // 上下文按总预算裁剪时，被截掉的是最后面的仓库结构，而不是用户正盯着的那段代码。
        const parts = []
        if (payload.activePath) {
          try {
            const file = await readSourceFile(scan.root, payload.activePath)
            if (payload.selection) {
              parts.push('## 用户在 ' + payload.activePath + ' 中选中的代码\n```' + file.digest.lang + '\n' + clip(payload.selection, 6000) + '\n```')
              parts.push('## 当前文件（选中片段所在文件）\n' + fileSection(file, 10000))
            } else {
              parts.push('## 当前查看的文件\n' + fileSection(file, 20000))
            }
          } catch {
            /* 当前文件读不到就只用其余上下文 */
          }
        }
        const attached = Array.isArray(payload.files) ? payload.files.slice(0, 4) : []
        for (const relPath of attached) {
          try {
            const file = await readSourceFile(scan.root, relPath)
            parts.push('## 用户附带文件\n' + fileSection(file, 9000))
          } catch (error) {
            parts.push('## 用户附带文件\n（读取失败：' + (relPath || '未知') + ' — ' + messageOf(error) + '）')
          }
        }
        const repoContext = await buildRepoContext(scan.root, scan, 16000)
        parts.push('## 仓库结构\n' + repoContext)
        const history = Array.isArray(payload.history) ? payload.history.slice(-8) : []
        const transcript = []
        for (const turn of history) {
          const text = clip(turn && turn.text ? turn.text : '', 4000)
          if (!text) continue
          const speaker = turn && turn.role === 'assistant'
            ? (lang === 'en' ? 'Assistant' : '助手')
            : (lang === 'en' ? 'User' : '用户')
          transcript.push(speaker + '：' + text)
        }
        if (transcript.length > 0) parts.push('## 之前的对话\n' + transcript.join('\n\n'))
        parts.push('## 现在的问题\n' + question)
        // 只用一条 user 消息：伪造 assistant 轮会让模型适配器读 source.replayState 时崩溃
        // （Cannot read properties of undefined），历史因此折成转录文本放进同一条消息。
        const messages = [{ role: 'user', content: [{ type: 'text', text: clip(parts.join('\n\n'), MAX_CONTEXT_CHARS) }] }]
        await streamModel(sse.write, { model, sessionId, system: systems.chat, messages }, sse.signal)
      } else {
        throw new Error('未知的请求范围：' + scope)
      }
    } catch (error) {
      if (sse.signal.aborted) {
        // 调用方主动断开：静默关闭，不再写事件。
      } else if (error && error.aborted) {
        // 模型侧中止（不是用户点停止）：仍要给出终止事件，浏览器才知道这不是完整回答。
        sse.write('end', { ok: false, stopped: true })
      } else {
        console.error('[dsh-code-workbench] 生成失败：' + messageOf(error))
        sse.write('error', { message: messageOf(error) })
        sse.write('end', { ok: false })
      }
    } finally {
      sse.close()
    }
    return undefined
  }

  throw new Error('未知接口：' + method)
}

const modelCache = { at: 0, value: [], pending: null }
const MODEL_CACHE_MS = 60 * 1000
const MODEL_EMPTY_CACHE_MS = 30 * 1000
const MODEL_LOOKUP_TIMEOUT_MS = 5000
const MODEL_TOTAL_BUDGET_MS = 6000

function withTimeout(promise, ms) {
  let timer
  const timeout = new Promise((resolve) => {
    timer = setTimeout(() => resolve(null), ms)
  })
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer))
}

async function readModels() {
  const llm = runtime.llm
  if (!llm || typeof llm.listProviders !== 'function') return []
  let providers = []
  try {
    providers = llm.listProviders() || []
  } catch {
    return []
  }
  const out = []
  for (const provider of providers) {
    const id = String(provider && provider.id ? provider.id : '')
    if (!id) continue
    if (typeof llm.listModels !== 'function') continue
    try {
      // 远端目录可能慢或不可达：单个 provider 最多等 5 秒，超时就跳过而不是卡住面板。
      const models = await withTimeout(Promise.resolve().then(() => llm.listModels(id)), MODEL_LOOKUP_TIMEOUT_MS)
      for (const model of models || []) {
        const modelId = String(model && model.id ? model.id : '')
        if (!modelId) continue
        out.push({ provider: id, id: modelId, name: String(model.name || modelId) })
      }
    } catch {
      /* 单个 provider 的模型目录失败不影响其它 provider */
    }
  }
  return out.slice(0, 200)
}

async function listModels() {
  const now = Date.now()
  const ttl = modelCache.value.length > 0 ? MODEL_CACHE_MS : MODEL_EMPTY_CACHE_MS
  // 空结果也缓存（更短 TTL）：离线时不该每次打开面板都重试全部 provider。
  if (modelCache.at > 0 && now - modelCache.at < ttl) return modelCache.value
  if (modelCache.pending) return modelCache.pending
  modelCache.pending = withTimeout(readModels(), MODEL_TOTAL_BUDGET_MS)
    .then((value) => {
      if (Array.isArray(value)) modelCache.value = value
      modelCache.at = Date.now()
      modelCache.pending = null
      return modelCache.value
    })
    .catch(() => {
      modelCache.pending = null
      return modelCache.value
    })
  return modelCache.pending
}

export function apply(ctx) {
  const webServer = ctx.get('webServer')
  if (webServer === undefined) {
    console.error('[dsh-code-workbench] webServer 服务不可用，插件未加载')
    return
  }

  ctx.inject(['llm', 'agentDefaultModel'], (scope) => {
    runtime.llm = scope.llm
    runtime.agentDefaultModel = scope.agentDefaultModel
    console.log('[dsh-code-workbench] 已接入宿主模型服务')
    try {
      scope.effect(() => () => {
        runtime.llm = null
        runtime.agentDefaultModel = null
        modelCache.value = []
        modelCache.at = 0
        modelCache.pending = null
      })
    } catch {
      /* 老版本 cordis 没有 effect 时忽略 */
    }
  })

  ctx.inject(['workingDirectory'], (scope) => {
    try {
      runtime.defaultDirectory = String(scope.workingDirectory?.defaultDirectory || '')
    } catch {
      runtime.defaultDirectory = ''
    }
    try {
      scope.effect(() => () => {
        runtime.defaultDirectory = ''
      })
    } catch {
      /* 同上 */
    }
  })

  ctx.inject(['workspaceRegistry'], (scope) => {
    listWorkspaces = () => {
      try {
        const rows = scope.workspaceRegistry.list() || []
        return rows
          .map(row => ({
            id: String((row && row.id) || ''),
            title: String((row && (row.title || row.name)) || (row && row.path) || ''),
            path: String((row && (row.path || row.directory)) || ''),
          }))
          .filter(row => row.path)
      } catch {
        return []
      }
    }
    try {
      scope.effect(() => () => {
        listWorkspaces = () => []
      })
    } catch {
      /* 同上 */
    }
  })

  ctx.inject(['agents'], (scope) => {
    pickSessionId = () => {
      try {
        const agents = scope.agents.list() || []
        // 取最近注册的一个活动会话：只有一个时就是它，多个时优先用最新的。
        const last = agents[agents.length - 1]
        return last && last.id ? String(last.id) : ''
      } catch {
        return ''
      }
    }
    try {
      scope.effect(() => () => {
        pickSessionId = () => ''
      })
    } catch {
      /* 同上 */
    }
  })

  const handler = async (req, res) => {
    try {
      const url = new URL(req.url || '/', 'http://localhost')
      if (!url.pathname.startsWith(API_PREFIX)) {
        sendJson(res, 404, { ok: false, error: '未知路由：' + url.pathname })
        return
      }
      const method = url.pathname.slice(API_PREFIX.length).replace(/\/+$/, '')
      if (!method) {
        sendJson(res, 404, { ok: false, error: '缺少接口名' })
        return
      }
      if (req.method === 'GET') {
        if (method === 'defaults' || method === 'models') {
          await handleApi(req, res, method, {})
          return
        }
        sendJson(res, 405, { ok: false, error: '该接口只接受 POST' })
        return
      }
      if (req.method !== 'POST') {
        sendJson(res, 405, { ok: false, error: '只支持 GET / POST' })
        return
      }
      const payload = await readJsonBody(req)
      await handleApi(req, res, method, payload)
    } catch (error) {
      if (res.headersSent) {
        try {
          res.destroy()
        } catch {
          /* 忽略 */
        }
        return
      }
      // 已知的校验失败是请求问题，用 4xx 表达，让调用方与监控不必从 200 的 body 里猜。
      sendJson(res, 400, { ok: false, error: messageOf(error) })
    }
  }

  ctx.effect(() => webServer.register({ kind: 'prefix', path: PREFIX, auth: 'required', handler }))
  console.log('[dsh-code-workbench] 宿主已加载：' + PREFIX + '/api/*')
}
