/**
 * 代码问答台的静态分析层：语言识别、目录扫描策略、单文件摘要（文档注释 / 导入 / 符号）
 * 与仓库结构地图。全部零依赖、纯函数（除显式传入的读文件回调外），既供宿主路由使用，
 * 也方便单独做单元自检。
 */

/** 扫描时直接跳过的目录名（大小写不敏感）。 */
export const IGNORED_DIRS = new Set([
  'node_modules', '.git', '.hg', '.svn', '.dsh', 'dist', 'build', 'out', 'coverage',
  '.next', '.nuxt', '.svelte-kit', '.turbo', '.cache', 'target', 'bin', 'obj',
  '__pycache__', '.venv', 'venv', 'env', 'site-packages', '.idea', '.vscode',
  '.pytest_cache', '.mypy_cache', '.ruff_cache', 'vendor', 'Pods', 'DerivedData',
  '.gradle', '.terraform', 'logs', 'tmp', 'temp',
])

/** 不当作代码阅读的扩展名。 */
export const BINARY_EXTS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.ico', '.svg', '.pdf', '.zip',
  '.gz', '.7z', '.rar', '.tar', '.jar', '.class', '.exe', '.dll', '.so', '.dylib',
  '.o', '.a', '.obj', '.pdb', '.pyc', '.pyo', '.woff', '.woff2', '.ttf', '.otf',
  '.eot', '.mp3', '.mp4', '.wav', '.mov', '.avi', '.mkv', '.pt', '.pth', '.onnx',
  '.h5', '.hdf5', '.npy', '.npz', '.mat', '.pkl', '.pickle', '.db', '.sqlite',
  '.parquet', '.feather', '.xlsx', '.xls', '.docx', '.doc', '.pptx', '.csv',
  '.bin', '.dat', '.model', '.ckpt', '.safetensors', '.wasm', '.iso', '.img',
  '.dmg', '.apk', '.aab', '.tif', '.tiff', '.psd', '.sqlite3', '.class',
  // MATLAB：live script / Simulink 模型 / 图窗 / MEX 二进制都不是可读文本
  '.mlx', '.slx', '.mdl', '.fig', '.mexw64', '.mexa64', '.mexmaci64',
])

const LANG_BY_EXT = new Map(Object.entries({
  '.js': 'javascript', '.mjs': 'javascript', '.cjs': 'javascript', '.jsx': 'javascript',
  '.ts': 'typescript', '.mts': 'typescript', '.cts': 'typescript', '.tsx': 'typescript',
  '.py': 'python', '.pyw': 'python',
  '.java': 'java', '.kt': 'kotlin', '.kts': 'kotlin', '.scala': 'scala', '.groovy': 'groovy',
  '.cs': 'csharp', '.vb': 'vbnet',
  '.c': 'c', '.h': 'c', '.cc': 'cpp', '.cpp': 'cpp', '.cxx': 'cpp', '.hpp': 'cpp', '.hh': 'cpp',
  '.go': 'go', '.rs': 'rust', '.swift': 'swift', '.mm': 'objectivec',
  '.rb': 'ruby', '.php': 'php', '.lua': 'lua', '.pl': 'perl', '.r': 'r', '.jl': 'julia',
  '.sh': 'shell', '.bash': 'shell', '.zsh': 'shell', '.ps1': 'powershell', '.psm1': 'powershell',
  '.bat': 'batch', '.cmd': 'batch',
  '.sql': 'sql', '.html': 'html', '.htm': 'html', '.css': 'css', '.scss': 'scss', '.less': 'less',
  '.vue': 'vue', '.svelte': 'svelte', '.json': 'json', '.jsonc': 'json', '.yml': 'yaml',
  '.yaml': 'yaml', '.toml': 'toml', '.ini': 'ini', '.cfg': 'ini', '.conf': 'config',
  '.md': 'markdown', '.markdown': 'markdown', '.rst': 'rst', '.txt': 'text',
  '.xml': 'xml', '.gradle': 'groovy', '.dockerfile': 'dockerfile', '.makefile': 'makefile',
  '.cmake': 'cmake', '.tex': 'latex',
}))

/** 语言展示名，用于界面标签。 */
export const LANGUAGE_LABELS = {
  javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', java: 'Java',
  kotlin: 'Kotlin', scala: 'Scala', groovy: 'Groovy', csharp: 'C#', vbnet: 'VB.NET',
  c: 'C', cpp: 'C++', go: 'Go', rust: 'Rust', swift: 'Swift', objectivec: 'Objective-C',
  matlab: 'MATLAB',
  ruby: 'Ruby', php: 'PHP', lua: 'Lua', perl: 'Perl', r: 'R', julia: 'Julia',
  shell: 'Shell', powershell: 'PowerShell', batch: 'Batch', sql: 'SQL', html: 'HTML',
  css: 'CSS', scss: 'SCSS', less: 'Less', vue: 'Vue', svelte: 'Svelte', json: 'JSON',
  yaml: 'YAML', toml: 'TOML', ini: 'INI', config: 'Config', markdown: 'Markdown',
  rst: 'reStructuredText', text: 'Text', xml: 'XML', dockerfile: 'Dockerfile',
  makefile: 'Makefile', cmake: 'CMake', latex: 'LaTeX',
}

/**
 * Objective-C 与 MATLAB 共用 `.m`：有文本时按特征判定，没有文本时默认 MATLAB
 * （在 Windows 的开发环境里更常见；真正的 Objective-C 文件会被 @interface/#import 等强特征翻转）。
 */
export function looksLikeObjectiveC(text) {
  const sample = String(text || '').slice(0, 20000)
  if (!sample) return false
  if (/(?:^|\n)\s*(?:#import|#include\s*[<"])/.test(sample)) return true
  if (/(?:^|\n)\s*@(?:interface|implementation|protocol|end|property|synthesize|autoreleasepool)\b/.test(sample)) return true
  let matlabSignals = 0
  if (/(?:^|\n)\s*function\s+(?:\[[^\]]*\]\s*=\s*|\w+\s*=\s*)?\w+/.test(sample)) matlabSignals += 2
  if (/(?:^|\n)\s*classdef\s+\w+/.test(sample)) matlabSignals += 2
  if (/(?:^|\n)\s*%\{/.test(sample)) matlabSignals += 1
  if (/(?:^|\n)\s*(?:properties|methods|events|enumeration)\s*(?:\([^)]*\))?\s*(?:\n|$)/.test(sample)) matlabSignals += 1
  if (/(?:^|\n)\s*%\s?\S/.test(sample)) matlabSignals += 1
  if (/(?:^|\n)\s*end\s*(?:;)?\s*(?:\n|$)/.test(sample)) matlabSignals += 1
  return matlabSignals === 0 && /\bNS[A-Z]\w*\s*\*/.test(sample)
}

/** 按扩展名识别语言；无扩展名时识别 Dockerfile/Makefile 等常见入口文件。 */
export function detectLanguage(filePath, text) {
  const name = String(filePath || '').split(/[\\/]/).pop() || ''
  const lower = name.toLowerCase()
  if (lower === 'dockerfile' || lower.startsWith('dockerfile.')) return 'dockerfile'
  if (lower === 'makefile' || lower === 'gnumakefile') return 'makefile'
  if (lower === 'cmakelists.txt') return 'cmake'
  const dot = lower.lastIndexOf('.')
  if (dot <= 0) return 'text'
  const ext = lower.slice(dot)
  if (ext === '.m') return looksLikeObjectiveC(text) ? 'objectivec' : 'matlab'
  return LANG_BY_EXT.get(ext) || 'text'
}

/** 是否值得作为代码阅读的文本文件。 */
export function isAnalyzableFile(filePath) {
  const name = String(filePath || '').split(/[\\/]/).pop() || ''
  const lower = name.toLowerCase()
  const dot = lower.lastIndexOf('.')
  if (dot <= 0) return !lower.startsWith('.')
  return !BINARY_EXTS.has(lower.slice(dot))
}

/** 模块归属：取相对路径的第一段；根目录下的文件归入「(root)」。 */
export function moduleOf(relPath) {
  const segments = String(relPath || '').split('/').filter(Boolean)
  return segments.length > 1 ? segments[0] : '(root)'
}

// ---------------------------------------------------------------- 文档注释

const HASH_COMMENT_LANGS = new Set(['python', 'shell', 'powershell', 'ruby', 'perl', 'r', 'yaml', 'toml', 'ini', 'text', 'dockerfile', 'makefile', 'cmake'])

/** 行注释的文档前缀：只在认得的语言里取，避免把别的语法当成文档注释。 */
function lineDocPrefix(lang, firstLine) {
  if (firstLine.startsWith('//')) return '//'
  if (lang === 'matlab') return '%'
  if (HASH_COMMENT_LANGS.has(lang)) return '#'
  return ''
}

function cleanDocText(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map(line => line
      .replace(/^\s*\/\*\*?/, '')
      .replace(/\*\/\s*$/, '')
      .replace(/^\s*\*+\s?/, '')
      .replace(/^\s*"""\s?/, '')
      .replace(/^\s*'''\s?/, '')
      .replace(/^\s*#+\s?/, '')
      .replace(/^\s*%+\s?/, '')
      .replace(/^\s*\/\/+\s?/, '')
      .replace(/^\s*--\s?/, ''))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** 读取文件头部的文档注释（块注释 / Python docstring / 行注释块）。 */
export function extractDocComment(text, lang) {
  const source = String(text || '').slice(0, 12000)
  const lines = source.split(/\r?\n/)
  let index = 0
  if (lines[0] && lines[0].startsWith('#!')) index = 1
  while (index < lines.length && lines[index].trim() === '') index += 1
  if (index >= lines.length) return ''

  const first = lines[index].trim()
  // MATLAB 块注释：%{ ... %}
  if (lang === 'matlab' && first.startsWith('%{')) {
    const block = []
    for (let i = index + 1; i < Math.min(lines.length, index + 40); i += 1) {
      if (lines[i].trim().startsWith('%}')) break
      block.push(lines[i])
    }
    return cleanDocText(block.join('\n')).slice(0, 800)
  }
  if (first.startsWith('/**') || first.startsWith('/*')) {
    const block = []
    for (let i = index; i < Math.min(lines.length, index + 40); i += 1) {
      block.push(lines[i])
      if (lines[i].includes('*/')) break
    }
    return cleanDocText(block.join('\n')).slice(0, 800)
  }
  const triple = first.startsWith('"""') || first.startsWith("'''")
  if (triple) {
    const quote = first.slice(0, 3)
    if (first.length > 3 && first.endsWith(quote)) return cleanDocText(first.slice(3, -3)).slice(0, 800)
    const block = [first.slice(3)]
    for (let i = index + 1; i < Math.min(lines.length, index + 40); i += 1) {
      if (lines[i].includes(quote)) {
        block.push(lines[i].slice(0, lines[i].indexOf(quote)))
        break
      }
      block.push(lines[i])
    }
    return cleanDocText(block.join('\n')).slice(0, 800)
  }
  const prefix = lineDocPrefix(lang, first)
  if (prefix) {
    if (!first.startsWith(prefix)) return ''
    const block = []
    for (let i = index; i < Math.min(lines.length, index + 30); i += 1) {
      const trimmed = lines[i].trim()
      if (trimmed === '') {
        if (block.length === 0) return ''
        break
      }
      if (!trimmed.startsWith(prefix)) break
      block.push(lines[i])
    }
    return cleanDocText(block.join('\n')).slice(0, 800)
  }
  return ''
}

// ---------------------------------------------------------------- 导入与符号

const IMPORT_PATTERNS = [
  /^\s*import\s+(?:[^'"]*?\s+from\s+)?['"]([^'"]+)['"]/,
  /^\s*import\s+([\w.$]+)\s*;?\s*$/,
  /^\s*from\s+([\w.$]+)\s+import\s+/,
  /require\(\s*['"]([^'"]+)['"]\s*\)/,
  /^\s*use\s+([\w:]+(?:::[\w{}*,\s]+)?)\s*;/,
  /^\s*#\s*include\s*[<"]([^>"]+)[>"]/,
  /^\s*(?:\/\/\/\s*)?import\s+['"]([^'"]+)['"]/,
  /^\s*(?:const|let|var)\s+\w+\s*=\s*require\(/,
  /^\s*@import\s+(?:url\()?['"]?([^'")\s]+)/,
]

const SYMBOL_RULES = {
  javascript: [
    { kind: 'function', re: /^\s*(?:export\s+)?(?:default\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][\w$]*)/ },
    { kind: 'class', re: /^\s*(?:export\s+)?(?:default\s+)?class\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'function', re: /^\s*(?:export\s+)?(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s*)?(?:function|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/ },
    { kind: 'type', re: /^\s*(?:export\s+)?(?:interface|type|enum)\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'export', re: /^\s*export\s*\{\s*([^}]+)\}/ },
    { kind: 'route', re: /^\s*(?:app|router|server)\.(get|post|put|patch|delete|use)\(\s*['"]([^'"]+)['"]/ },
  ],
  python: [
    { kind: 'class', re: /^\s*class\s+([A-Za-z_]\w*)/ },
    { kind: 'function', re: /^\s*(?:async\s+)?def\s+([A-Za-z_]\w*)/ },
    { kind: 'constant', re: /^([A-Z][A-Z0-9_]{2,})\s*=/ },
  ],
  go: [
    { kind: 'function', re: /^func\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/ },
    { kind: 'type', re: /^type\s+([A-Za-z_]\w*)\s+(?:struct|interface)/ },
  ],
  rust: [
    { kind: 'function', re: /^\s*(?:pub\s+)?(?:async\s+)?fn\s+([A-Za-z_]\w*)/ },
    { kind: 'type', re: /^\s*(?:pub\s+)?(?:struct|enum|trait|union)\s+([A-Za-z_]\w*)/ },
    { kind: 'impl', re: /^\s*impl(?:<[^>]*>)?\s+(?:[\w:<>]+\s+for\s+)?([A-Za-z_]\w*)/ },
    { kind: 'macro', re: /^\s*(?:pub\s+)?macro_rules!\s*([A-Za-z_]\w*)/ },
  ],
  matlab: [
    // function [a, b] = name(...) / function name(...) / function name
    { kind: 'function', re: /^\s*function\s+(?:\[[^\]]*\]\s*=\s*|[A-Za-z_]\w*\s*=\s*)?([A-Za-z_]\w*)\s*(?:\(|$)/ },
    { kind: 'class', re: /^\s*classdef\s+(?:\([^)]*\)\s*)?([A-Za-z_]\w*)/ },
    { kind: 'block', re: /^\s*(properties|methods|events|enumeration)\s*(?:\([^)]*\))?\s*$/ },
    { kind: 'section', re: /^\s*%%\s*(\S.{0,60})$/ },
    { kind: 'import', re: /^\s*import\s+([\w.]+(?:\.\*)?)/ },
  ],
  java: [
    { kind: 'class', re: /^\s*(?:public|private|protected|abstract|final|static|sealed|non-sealed|\s)*\s*(?:class|interface|enum|record)\s+([A-Za-z_]\w*)/ },
    { kind: 'method', re: /^\s*(?:public|private|protected|static|final|synchronized|abstract|native|\s)+[\w<>\[\],.?\s]+\s+([A-Za-z_]\w*)\s*\([^;]*\)\s*(?:throws[^{]+)?\{/ },
  ],
  csharp: [
    { kind: 'class', re: /^\s*(?:public|private|protected|internal|abstract|sealed|static|partial|\s)*\s*(?:class|interface|enum|record|struct)\s+([A-Za-z_]\w*)/ },
    { kind: 'method', re: /^\s*(?:public|private|protected|internal|static|async|virtual|override|sealed|\s)+[\w<>\[\],.?\s]+\s+([A-Za-z_]\w*)\s*\([^;]*\)\s*$/ },
  ],
  c: [
    { kind: 'struct', re: /^\s*(?:typedef\s+)?(?:struct|union|enum)\s+([A-Za-z_]\w*)/ },
    { kind: 'function', re: /^(?:[A-Za-z_][\w:*&<>]*\s+)+([A-Za-z_]\w*)\s*\([^;]*$/ },
  ],
  cpp: [
    { kind: 'class', re: /^\s*(?:template\s*<[^>]*>\s*)?(?:class|struct|enum)\s+([A-Za-z_]\w*)/ },
    { kind: 'function', re: /^(?:[A-Za-z_~][\w:*&<>]*\s+)+([A-Za-z_]\w*)\s*\([^;]*$/ },
    { kind: 'namespace', re: /^\s*namespace\s+([A-Za-z_]\w*)/ },
  ],
  ruby: [
    { kind: 'class', re: /^\s*(?:class|module)\s+([A-Z]\w*)/ },
    { kind: 'function', re: /^\s*def\s+(?:self\.)?([A-Za-z_]\w*[?!=]?)/ },
  ],
  php: [
    { kind: 'class', re: /^\s*(?:abstract\s+|final\s+)?(?:class|interface|trait|enum)\s+([A-Za-z_]\w*)/ },
    { kind: 'function', re: /^\s*(?:public|private|protected|static|\s)*function\s+([A-Za-z_]\w*)/ },
  ],
  shell: [
    { kind: 'function', re: /^\s*(?:function\s+)?([A-Za-z_][\w-]*)\s*\(\)\s*\{/ },
  ],
  powershell: [
    { kind: 'function', re: /^\s*function\s+([A-Za-z_][\w-]*)/ },
    { kind: 'param', re: /^\s*param\s*\(/ },
  ],
  sql: [
    { kind: 'table', re: /^\s*create\s+(?:or\s+replace\s+)?(?:table|view)\s+(?:if\s+not\s+exists\s+)?([\w."[\]]+)/i },
    { kind: 'function', re: /^\s*create\s+(?:or\s+replace\s+)?(?:function|procedure)\s+([\w."[\]]+)/i },
  ],
  vue: [
    { kind: 'component', re: /^\s*<script[^>]*>/ },
    { kind: 'function', re: /^\s*const\s+([A-Za-z_$][\w$]*)\s*=/ },
  ],
  svelte: [
    { kind: 'function', re: /^\s*function\s+([A-Za-z_$][\w$]*)/ },
    { kind: 'state', re: /^\s*(?:let|const)\s+([A-Za-z_$][\w$]*)\s*=/ },
  ],
}

const SYMBOL_FALLBACK = {
  function: /^\s*(?:async\s+)?(?:function|def|func|fn|sub|proc|procedure)\s+([A-Za-z_$][\w$]*)/,
  class: /^\s*(?:class|struct|interface|trait|enum|record|module|object)\s+([A-Za-z_$][\w$]*)/,
}

function ruleSetFor(lang) {
  if (SYMBOL_RULES[lang]) return SYMBOL_RULES[lang]
  if (lang === 'typescript' || lang === 'javascript' || lang === 'vue' || lang === 'svelte') return SYMBOL_RULES.javascript
  if (lang === 'kotlin' || lang === 'scala' || lang === 'groovy') return SYMBOL_RULES.java
  if (lang === 'swift' || lang === 'objectivec') return SYMBOL_RULES.csharp
  return null
}

/** 提取导入/依赖语句（去重、按出现顺序）。 */
export function extractImports(text, lang, limit = 20) {
  const out = []
  const seen = new Set()
  const lines = String(text || '').split(/\r?\n/)
  const scanLines = Math.min(lines.length, 4000)
  for (let i = 0; i < scanLines && out.length < limit; i += 1) {
    const line = lines[i]
    if (line.length > 400) continue
    for (const pattern of IMPORT_PATTERNS) {
      const match = pattern.exec(line)
      if (!match) continue
      const raw = String(match[1] || '').trim()
      // 捕获为空只代表这个模式不适用，继续试同一行的其它模式；重复项才结束本行。
      if (!raw) continue
      if (seen.has(raw)) break
      seen.add(raw)
      out.push(raw)
      break
    }
  }
  if (out.length === 0 && (lang === 'html' || lang === 'vue' || lang === 'svelte')) {
    for (const match of String(text).matchAll(/(?:src|href)=["']([^"']+)["']/g)) {
      if (out.length >= limit) break
      if (seen.has(match[1])) continue
      seen.add(match[1])
      out.push(match[1])
    }
  }
  return out
}

/** 提取符号表（函数 / 类 / 类型 / 路由等），带行号。 */
export function extractSymbols(text, lang, limit = 80) {
  const rules = ruleSetFor(lang)
  const lines = String(text || '').split(/\r?\n/)
  const out = []
  const seen = new Set()
  const push = (kind, name, lineNo) => {
    const clean = String(name || '').trim()
    if (!clean || clean.length > 80) return
    const key = kind + ':' + clean
    if (seen.has(key)) return
    seen.add(key)
    out.push({ kind, name: clean, line: lineNo })
  }
  const scanLines = Math.min(lines.length, 6000)
  for (let i = 0; i < scanLines && out.length < limit; i += 1) {
    const line = lines[i]
    if (line.length > 500) continue
    if (rules) {
      let matched = false
      for (const rule of rules) {
        const match = rule.re.exec(line)
        if (!match) continue
        matched = true
        if (rule.kind === 'route') push('route', (match[1] || '').toUpperCase() + ' ' + (match[2] || ''), i + 1)
        else if (rule.kind === 'export') {
          for (const part of String(match[1] || '').split(',')) {
            const name = part.trim().split(/\s+as\s+/).pop()
            if (name) push('export', name, i + 1)
          }
        } else push(rule.kind, match[1], i + 1)
        break
      }
      if (matched) continue
    }
    for (const kind of ['class', 'function']) {
      const match = SYMBOL_FALLBACK[kind].exec(line)
      if (match) {
        push(kind, match[1], i + 1)
        break
      }
    }
  }
  return out
}

/** 统计行数：总行数与非空行数。 */
export function countLines(text) {
  const lines = String(text || '').split(/\r?\n/)
  let code = 0
  for (const line of lines) if (line.trim() !== '') code += 1
  return { lines: lines.length, codeLines: code }
}

/**
 * 单文件静态摘要：语言、行数、文档注释、导入、符号、以及按符号聚类出的「模块职责」提示。
 * @param {{ path: string, text: string }} input
 */
export function analyzeText({ path, text }) {
  const source = String(text || '')
  const lang = detectLanguage(path, source)
  const { lines, codeLines } = countLines(source)
  const doc = extractDocComment(source, lang)
  const imports = extractImports(source, lang)
  const symbols = extractSymbols(source, lang)
  // MATLAB 脚本（没有 function/classdef）也给出一个"脚本"条目，界面里不会读成"什么都没识别到"。
  if (lang === 'matlab' && !symbols.some(item => item.kind === 'function' || item.kind === 'class')) {
    const base = String(path || '').split(/[\\/]/).pop() || ''
    symbols.unshift({ kind: 'script', name: base.replace(/\.[^.]+$/, ''), line: 1 })
  }
  const counts = {}
  for (const symbol of symbols) counts[symbol.kind] = (counts[symbol.kind] || 0) + 1
  return {
    path,
    lang,
    langLabel: LANGUAGE_LABELS[lang] || lang,
    lines,
    codeLines,
    bytes: Buffer.byteLength(source, 'utf8'),
    doc,
    imports,
    symbols,
    counts,
  }
}

/** 把一个模块的文件摘要压缩成结构地图里的一个段落（控制字符预算）。 */
export function describeModuleDigest(moduleName, files, limit = 10) {
  const entries = files.slice(0, limit).map(file => {
    const counts = file.counts || {}
    const kinds = Object.entries(counts).map(([kind, value]) => kind + '×' + value).join(' ')
    const doc = file.doc ? ' — ' + file.doc.split('\n')[0].slice(0, 90) : ''
    return '  · ' + file.path + '（' + file.langLabel + '，' + file.codeLines + ' 行' + (kinds ? '，' + kinds : '') + '）' + doc
  })
  return ['- 模块 ' + moduleName + '（' + files.length + ' 个文件）', ...entries].join('\n')
}
