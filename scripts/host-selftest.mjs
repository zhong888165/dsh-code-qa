/**
 * 宿主半集成自检：不启动 DSH，用最小的 ctx / webServer / 模型桩驱动 apply()，
 * 直接调用注册出来的 HTTP 处理器，覆盖扫描、读文件、越界防护、模型流式事件与错误分支。
 *
 *   node scripts/host-selftest.mjs
 */
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { apply } from '../lib/index.js'

const here = dirname(fileURLToPath(import.meta.url))
const packageRoot = resolve(here, '..')

const results = []
function check(name, passed, detail) {
  results.push({ name, passed })
  if (passed) console.log('ok   ' + name)
  else console.error('FAIL ' + name + (detail ? ' — ' + detail : ''))
}

function makeRequest(method, url, body) {
  const payload = body === undefined ? '' : JSON.stringify(body)
  const chunks = payload ? [Buffer.from(payload, 'utf8')] : []
  return {
    method,
    url,
    headers: { host: '127.0.0.1', 'content-type': 'application/json' },
    async *[Symbol.asyncIterator]() {
      for (const chunk of chunks) yield chunk
    },
  }
}

function makeResponse() {
  const state = { status: 0, headers: {}, chunks: [], ended: false, writableEnded: false }
  const response = {
    get writableEnded() {
      return state.ended
    },
    headersSent: false,
    writeHead(status, headers) {
      state.status = status
      state.headers = headers || {}
      response.headersSent = true
      return response
    },
    write(chunk) {
      state.chunks.push(String(chunk))
      return true
    },
    end(chunk) {
      if (chunk) state.chunks.push(String(chunk))
      state.ended = true
    },
    flushHeaders() {},
    on() {},
    off() {},
    destroy() {
      state.ended = true
    },
    _state: state,
  }
  return response
}

function parseJson(response) {
  const text = response._state.chunks.join('')
  try {
    return { text, json: JSON.parse(text) }
  } catch {
    return { text, json: null }
  }
}

function parseSse(text) {
  const events = []
  for (const block of text.split('\n\n')) {
    const lines = block.split('\n')
    let event = 'message'
    let data = ''
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) data += line.slice(5).trim()
    }
    if (!event || (!data && event === 'message')) continue
    events.push({ event, data })
  }
  return events
}

// ---------------------------------------------------------------- 桩装配

const routes = []
const fakeWebServer = {
  register(route) {
    routes.push(route)
    return () => {}
  },
}
let fakeMode = ''
let lastStreamOptions = null
const fakeLlm = {
  listProviders: () => [{ id: 'fake', name: 'Fake' }],
  listModels: async (provider) => (provider === 'fake' ? [{ provider: 'fake', id: 'fake-1', name: 'Fake One' }] : []),
  stream(options) {
    lastStreamOptions = options
    if (fakeMode === 'aborted') {
      return (async function* generate() {
        yield { type: 'text-delta', index: 0, text: '半截回答' }
        yield { type: 'finish', reason: { kind: 'aborted', failure: { message: 'provider aborted' } } }
      })()
    }
    if (fakeMode === 'error') {
      return (async function* generate() {
        yield { type: 'text-delta', index: 0, text: '开始' }
        yield { type: 'finish', reason: { kind: 'error', failure: { message: 'provider exploded' } } }
      })()
    }
    const system = String(options.system || '')
    const isChat = system.includes('搭档') || system.includes('embedded in a code reader')
    const reply = isChat ? '## 结论\n这个仓库由 lib 与 scripts 两部分组成。' : '## 讲解\n- lib/index.js 负责宿主路由。'
    return (async function* generate() {
      yield { type: 'start' }
      for (const piece of reply.match(/[\s\S]{1,7}/g)) {
        yield { type: 'text-delta', index: 0, text: piece }
      }
      yield { type: 'usage', usage: { inputTokens: 10, outputTokens: 20 } }
      yield { type: 'finish', reason: { kind: 'stop' } }
    })()
  },
}
const fakeAgentDefaultModel = { currentSelection: () => ({ provider: 'fake', model: 'fake-1' }) }
const fakeWorkspaceRegistry = { list: () => [{ id: 'w1', path: 'D:/work/demo', title: 'demo' }] }
const fakeAgents = { list: () => [{ id: 'session-live-1' }] }

const disposers = []
const fakeCtx = {
  get(name) {
    if (name === 'webServer') return fakeWebServer
    if (name === 'llm') return fakeLlm
    if (name === 'connection') return undefined
    return undefined
  },
  inject(names, callback) {
    const available = {
      llm: fakeLlm,
      agentDefaultModel: fakeAgentDefaultModel,
      workingDirectory: { defaultDirectory: packageRoot },
      workspaceRegistry: fakeWorkspaceRegistry,
      agents: fakeAgents,
    }
    if (names.some(name => available[name] === undefined)) return
    const scope = {
      ...available,
      effect(fn) {
        const dispose = fn()
        disposers.push(dispose)
        return () => {}
      },
    }
    for (const name of names) scope[name] = available[name]
    callback(scope)
  },
  effect(fn) {
    const dispose = fn()
    disposers.push(dispose)
    return () => {}
  },
  plugin() {},
}

apply(fakeCtx)
check('注册了 webServer 路由', routes.length === 1 && routes[0].kind === 'prefix' && routes[0].auth === 'required', JSON.stringify(routes.map(route => route.kind)))
check('路由前缀正确', routes[0] && routes[0].path === '/code-workbench', routes[0] && routes[0].path)

async function call(method, url, body) {
  const request = makeRequest(method, url, body)
  const response = makeResponse()
  await routes[0].handler(request, response)
  return response
}

// ---------------------------------------------------------------- 用例

const defaultsResponse = await call('GET', '/code-workbench/api/defaults')
const defaults = parseJson(defaultsResponse)
check('defaults 接口可用', defaults.json && defaults.json.ok === true, defaults.text)
check('defaults 报告模型服务与默认模型', defaults.json && defaults.json.value.llm === true
  && defaults.json.value.defaultModel && defaults.json.value.defaultModel.provider === 'fake', defaults.text)
check('defaults 列出模型', defaults.json && defaults.json.value.models.length === 1, defaults.text)
check('defaults 优先给工作区目录', defaults.json && defaults.json.value.defaultDirectory === 'D:/work/demo', defaults.text)
check('defaults 返回工作区列表', defaults.json && Array.isArray(defaults.json.value.workspaces)
  && defaults.json.value.workspaces[0] && defaults.json.value.workspaces[0].path === 'D:/work/demo', defaults.text)

const diag = parseJson(await call('POST', '/code-workbench/api/diag', {}))
check('diag 报告模型服务可用', diag.json && diag.json.ok === true && diag.json.value.llmService === true, diag.text.slice(0, 400))
check('diag 的最小调用成功', diag.json && diag.json.value.probe && diag.json.value.probe.ok === true, JSON.stringify(diag.json && diag.json.value.probe))
check('diag 给出实际使用的模型', diag.json && diag.json.value.probe && String(diag.json.value.probe.model).includes('fake'), JSON.stringify(diag.json && diag.json.value.probe))
check('diag 报告借用的会话 id', diag.json && diag.json.value.sessionId === 'session-live-1' && diag.json.value.liveSessions === 'live', JSON.stringify(diag.json && { sessionId: diag.json.value.sessionId, live: diag.json.value.liveSessions }))

const scanResponse = await call('POST', '/code-workbench/api/scan', { root: packageRoot })
const scan = parseJson(scanResponse)
check('scan 扫描出文件', scan.json && scan.json.ok === true && scan.json.value.count >= 4, scan.text.slice(0, 400))
check('scan 归并出模块', scan.json && scan.json.value.modules.some(item => item.name === 'lib'), scan.text.slice(0, 400))
check('scan 过滤掉非代码目录', scan.json && scan.json.value.files.every(file => !file.path.includes('node_modules')), '')
check('scan 给出签名', scan.json && typeof scan.json.value.signature === 'string' && scan.json.value.signature.includes(':'), '')

const fileResponse = await call('POST', '/code-workbench/api/file', { root: packageRoot, path: 'lib/index.js' })
const file = parseJson(fileResponse)
check('file 读取源码', file.json && file.json.ok === true && file.json.value.text.includes('export function apply'), file.text.slice(0, 300))
check('file 返回静态解析', file.json && file.json.value.digest.symbols.some(item => item.name === 'apply'), '')
check('file 返回语言与行数', file.json && file.json.value.digest.lang === 'javascript' && file.json.value.digest.lines > 100, '')

const missingResponse = await call('POST', '/code-workbench/api/file', { root: packageRoot, path: 'lib/does-not-exist.js' })
const missing = parseJson(missingResponse)
check('缺失文件返回错误而不是崩溃', missing.json && missing.json.ok === false, missing.text)

const escapeResponse = await call('POST', '/code-workbench/api/file', { root: packageRoot, path: '../../secret.txt' })
const escape = parseJson(escapeResponse)
check('越界路径被拒绝', escape.json && escape.json.ok === false && /越界/.test(escape.json.error), escape.text)

const absoluteEscape = await call('POST', '/code-workbench/api/file', { root: packageRoot, path: 'C:/Windows/win.ini' })
const absolute = parseJson(absoluteEscape)
check('绝对路径不被当作包内路径', absolute.json && absolute.json.ok === false, absolute.text)

const noRoot = await call('POST', '/code-workbench/api/scan', {})
const noRootJson = parseJson(noRoot)
check('缺少目录时给出提示', noRootJson.json && noRootJson.json.ok === false && /目录/.test(noRootJson.json.error || ''), noRootJson.text)

const explainResponse = await call('POST', '/code-workbench/api/explain', { root: packageRoot, path: 'lib/index.js', scope: 'file', lang: 'zh' })
const explainEvents = parseSse(explainResponse._state.chunks.join(''))
check('explain 走 SSE', explainResponse._state.headers['content-type'] === 'text/event-stream; charset=utf-8', JSON.stringify(explainResponse._state.headers))
check('模型调用带上 sessionId', lastStreamOptions && lastStreamOptions.sessionId === 'session-live-1', JSON.stringify(lastStreamOptions && lastStreamOptions.sessionId))
check('explain 有增量与结束事件', explainEvents.some(item => item.event === 'delta') && explainEvents.some(item => item.event === 'end'), JSON.stringify(explainEvents.map(item => item.event)))
const explainText = explainEvents.filter(item => item.event === 'delta').map(item => JSON.parse(item.data).text).join('')
check('explain 拼接出完整回答', explainText.includes('宿主路由'), explainText.slice(0, 200))
check('explain 完成事件带全文', explainEvents.filter(item => item.event === 'done').length === 1, '')

const chatResponse = await call('POST', '/code-workbench/api/chat', {
  root: packageRoot,
  question: '这个仓库由哪几部分组成？',
  lang: 'zh',
  history: [{ role: 'user', text: '先介绍结构' }, { role: 'assistant', text: '好的。' }],
  files: ['lib/analyze.js'],
  activePath: 'lib/client.js',
  selection: 'const a = 1',
})
const chatEvents = parseSse(chatResponse._state.chunks.join(''))
const chatText = chatEvents.filter(item => item.event === 'delta').map(item => JSON.parse(item.data).text).join('')
check('chat 返回流式回答', chatText.includes('lib'), chatText.slice(0, 200))
check('chat 结束事件正常', chatEvents.some(item => item.event === 'end' && JSON.parse(item.data).ok === true), JSON.stringify(chatEvents.map(item => item.event)))
check('chat 不再伪造 assistant 消息', Array.isArray(lastStreamOptions && lastStreamOptions.messages)
  && lastStreamOptions.messages.length === 1
  && lastStreamOptions.messages[0].role === 'user'
  && lastStreamOptions.messages[0].content[0].text.includes('## 之前的对话'), JSON.stringify(lastStreamOptions && lastStreamOptions.messages.map(message => message.role)))

const badMethod = await call('PUT', '/code-workbench/api/scan', {})
const badMethodJson = parseJson(badMethod)
check('不支持的请求方法被拒绝', badMethod._state.status === 405 && badMethodJson.json && badMethodJson.json.ok === false, badMethodJson.text)

const unknown = await call('POST', '/code-workbench/api/nope', {})
const unknownJson = parseJson(unknown)
check('未知接口返回错误', unknownJson.json && unknownJson.json.ok === false && /未知接口/.test(unknownJson.json.error || ''), unknownJson.text)
check('校验失败使用 4xx 而不是 200', missingResponse._state.status === 400, String(missingResponse._state.status))

const outsideRoot = await call('POST', '/code-workbench/api/nope', {})
check('响应带 no-store', outsideRoot._state.headers['cache-control'] === 'no-store', '')

// 模型侧中止：必须仍然给出终止事件（end + stopped），不能静默 EOF 让浏览器把半截回答当完整回答。
fakeMode = 'aborted'
const abortedResponse = await call('POST', '/code-workbench/api/explain', { root: packageRoot, path: 'lib/index.js', scope: 'file' })
const abortedEvents = parseSse(abortedResponse._state.chunks.join(''))
check('模型侧中止仍发送终止事件', abortedEvents.some(item => item.event === 'end'), JSON.stringify(abortedEvents.map(item => item.event)))
check('模型侧中止标记 stopped', abortedEvents.some(item => item.event === 'end' && JSON.parse(item.data).stopped === true), abortedEvents.map(item => item.event).join(','))
check('模型侧中止不冒充错误', !abortedEvents.some(item => item.event === 'error'), '')

// 模型报错：error + end。
fakeMode = 'error'
const failedResponse = await call('POST', '/code-workbench/api/explain', { root: packageRoot, path: 'lib/index.js', scope: 'file' })
const failedEvents = parseSse(failedResponse._state.chunks.join(''))
check('模型错误发送 error 与 end', failedEvents.some(item => item.event === 'error') && failedEvents.some(item => item.event === 'end'), failedEvents.map(item => item.event).join(','))
fakeMode = ''

// 临时目录里放一个二进制文件，确认不会被当成代码读取
const tempRoot = await mkdtemp(join(tmpdir(), 'cw-selftest-'))
try {
  await writeFile(join(tempRoot, 'blob.bin'), Buffer.from([0, 1, 2, 3, 0, 255]))
  await writeFile(join(tempRoot, 'hello.py'), '"""示例模块。"""\n\ndef hello():\n    return 1\n')
  const tempScan = parseJson(await call('POST', '/code-workbench/api/scan', { root: tempRoot }))
  check('临时目录只列出文本文件', tempScan.json && tempScan.json.value.files.some(item => item.path === 'hello.py')
    && !tempScan.json.value.files.some(item => item.path === 'blob.bin'), tempScan.text.slice(0, 300))
  const tempFile = parseJson(await call('POST', '/code-workbench/api/file', { root: tempRoot, path: 'hello.py' }))
  check('Python 文件解析出函数', tempFile.json && tempFile.json.value.digest.symbols.some(item => item.name === 'hello'), tempFile.text.slice(0, 300))
  check('Python 文档注释被提取', tempFile.json && tempFile.json.value.digest.doc.includes('示例模块'), '')

  // MATLAB 与 Objective-C 共用 .m：扫描时抽样头部判定，/file 再按内容精确判定
  await writeFile(join(tempRoot, 'sea_clutter.m'), '% 海杂波样本生成\n% out = sea_clutter(cfg)\nfunction out = sea_clutter(cfg)\nout = zeros(cfg.n, 1);\nend\n\nclassdef ClutterModel < handle\n    properties\n        Alpha = 1\n    end\nend\n')
  await writeFile(join(tempRoot, 'Bridge.m'), '#import <Foundation/Foundation.h>\n@interface Bridge : NSObject\n@end\n@implementation Bridge\n@end\n')
  await writeFile(join(tempRoot, 'model.mlx'), Buffer.from([0x50, 0x4b, 0x03, 0x04]))
  const matlabScan = parseJson(await call('POST', '/code-workbench/api/scan', { root: tempRoot }))
  const matlabEntry = matlabScan.json && matlabScan.json.value.files.find(item => item.path === 'sea_clutter.m')
  const objcEntry = matlabScan.json && matlabScan.json.value.files.find(item => item.path === 'Bridge.m')
  check('扫描把 MATLAB .m 标成 matlab', matlabEntry && matlabEntry.lang === 'matlab', JSON.stringify(matlabEntry))
  check('扫描把 Objective-C .m 标成 objectivec', objcEntry && objcEntry.lang === 'objectivec', JSON.stringify(objcEntry))
  check('.mlx 不进入可读文件表', !(matlabScan.json && matlabScan.json.value.files.some(item => item.path === 'model.mlx')), '')

  const matlabFile = parseJson(await call('POST', '/code-workbench/api/file', { root: tempRoot, path: 'sea_clutter.m' }))
  const matlabDigest = matlabFile.json && matlabFile.json.value.digest
  check('MATLAB 文件解析出函数与类', matlabDigest && matlabDigest.symbols.some(item => item.name === 'sea_clutter')
    && matlabDigest.symbols.some(item => item.kind === 'class' && item.name === 'ClutterModel'), matlabFile.text.slice(0, 300))
  check('MATLAB 文件提取 % 文档头', matlabDigest && matlabDigest.doc.includes('海杂波样本生成'), JSON.stringify(matlabDigest && matlabDigest.doc))
  check('MATLAB 文件语言标签正确', matlabDigest && matlabDigest.lang === 'matlab' && matlabDigest.langLabel === 'MATLAB', '')

  // 递归文件夹：父目录没有直属文件，代码全在子目录里，也应该能生成文件夹讲解。
  await mkdir(join(tempRoot, 'deep', 'inner'), { recursive: true })
  await writeFile(join(tempRoot, 'deep', 'inner', 'leaf.m'), '% 叶子函数\nfunction y = leaf(x)\ny = x + 1;\nend\n')
  const folderResponse = await call('POST', '/code-workbench/api/explain', {
    root: tempRoot, scope: 'module', folder: 'deep', lang: 'zh',
  })
  const folderEvents = parseSse(folderResponse._state.chunks.join(''))
  check('递归文件夹讲解不再报“没有可读文件”', folderEvents.some(item => item.event === 'delta')
    && !folderEvents.some(item => item.event === 'error'), folderEvents.map(item => item.event).join(','))

  const leafExplain = await call('POST', '/code-workbench/api/explain', {
    root: tempRoot, scope: 'file', path: 'deep/inner/leaf.m', lang: 'zh',
  })
  const leafEvents = parseSse(leafExplain._state.chunks.join(''))
  check('子目录里的文件可按相对路径打开', leafEvents.some(item => item.event === 'delta'), leafEvents.map(item => item.event).join(','))
} finally {
  await rm(tempRoot, { recursive: true, force: true })
}

for (const dispose of disposers) {
  if (typeof dispose === 'function') dispose()
}

const failed = results.filter(item => !item.passed)
console.log('\n共 ' + results.length + ' 项，失败 ' + failed.length + ' 项')
if (failed.length > 0) process.exit(1)
console.log('宿主自检全部通过')
