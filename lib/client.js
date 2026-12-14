/**
 * 代码问答台的浏览器半：
 *   左侧栏入口（sidebar.panellist）+ 主面板（main），主面板由左右两半组成：
 *   左半：工作区文件树、带行号的源码、模块静态解析（导入/符号/文档）与 AI 模块讲解；
 *   右半：针对整份代码的流式问答，支持 @ 附带文件、选中代码片段、停止与重答。
 *
 * 只在浏览器里做展示与交互；读文件、静态分析、调用模型全部由宿主路由完成。
 */
window.__ModuleLoader__.load({
  id: 'dsh-code-qa',
  factory: function (require) {
    'use strict'
    const React = require('react')
    const h = React.createElement

    const PANEL_ID = 'code-workbench'
    const API = '/code-workbench/api/'
    const MIN_LEFT = 360
    const MIN_RIGHT = 340
    const MAX_ATTACH = 4
    const MAX_RENDER_LINES = 2600
    const STORE = 'dsh-code-workbench'

    let hostCtx = null

    // ------------------------------------------------------------ 语言与文案

    const DICT = {
      zh: {
        sidebarLabel: '代码问答',
        title: '代码问答台',
        subtitle: '左半屏读代码与模块解析，右半屏对整份代码提问',
        choose: '选择代码目录',
        rescan: '重新扫描',
        scanning: '正在扫描…',
        scanEmpty: '还没有选择代码目录',
        scanHint: '把代码目录的完整路径粘贴到上方输入框后点「打开」，或点「浏览…」选择文件夹。',
        defaultDir: '默认目录',
        useDefault: '使用当前工作目录',
        filter: '过滤文件…',
        files: '个文件',
        modules: '个模块',
        truncated: '文件过多，已截断显示',
        code: '源码',
        explain: '模块解析',
        map: '代码地图',
        pickFile: '在左侧选择一个文件',
        pickFileHint: '选中文件后这里显示源码与静态解析；也可以直接点模块上的「解析」。',
        explainFile: '讲解此文件',
        explainModule: '讲解此文件夹',
        explainFolder: '讲解此文件夹',
        subfolders: '个子文件夹',
        explainRepo: '生成代码地图',
        regenerate: '重新生成',
        stop: '停止',
        generating: '生成中…',
        copy: '复制',
        copied: '已复制',
        doc: '文档注释',
        imports: '导入 / 依赖',
        symbols: '关键符号',
        outline: '结构',
        lines: '行',
        noDoc: '这个文件没有头部文档注释',
        noSymbols: '没有识别到明显符号',
        noImports: '没有识别到导入语句',
        staticNote: '以上为本地静态解析，不需要模型；AI 讲解会结合上下文进一步说明。',
        selectionTitle: '已选中',
        askSelection: '用选中内容提问',
        explainSelection: '讲解选中内容',
        clearSelection: '清除选中',
        askTitle: '代码问答',
        askSubtitle: '基于当前目录及所有子目录的代码回答',
        askPlaceholder: '就这份代码提问，Enter 发送，Shift+Enter 换行；输入 @ 附带文件',
        send: '发送',
        clear: '清空对话',
        context: '上下文',
        ctxRepo: '整个文件夹',
        ctxFile: '当前文件',
        ctxSelection: '选中片段',
        attach: '附带文件',
        remove: '移除',
        emptyChat: '还没有对话',
        emptyChatHint: '先从左半屏挑一个文件或模块，然后在下面提问。',
        suggestions: [
          '这份代码的整体架构和数据流是怎样的？',
          '入口在哪？从入口到核心逻辑会经过哪些文件？',
          '哪些模块最容易出错或最值得先读？',
          '如果要新增一个功能，应该改哪几个文件？',
        ],
        thinking: '思考中…',
        usage: 'tokens',
        modelLabel: '模型',
        noModel: '宿主未提供可用模型',
        errorPrefix: '出错了：',
        needRoot: '请先选择代码目录',
        needFile: '请先在左侧选择文件',
        needQuestion: '请输入问题',
        mentionTitle: '附带文件',
        mentionEmpty: '没有匹配的文件',
        tabHint: 'Enter 发送 · Shift+Enter 换行',
        cancel: '取消',
        retry: '重试',
        attachChip: '已附带',
        noExplain: '还没有讲解',
        explainHint: '点击「讲解此文件」或「讲解此模块」，AI 会结合结构与上下文给出说明。',
        explainHintNoFile: '先在左侧选一个文件或模块，再生成讲解；也可以直接生成整份代码的代码地图。',
        mapHint: '生成一份上手用的代码地图：项目定位、模块职责、关键调用链与阅读顺序。',
        mapTitle: '代码地图',
        module: '模块',
        fileCount: '文件',
        currentModule: '当前文件夹',
        explainScopeFile: '文件讲解',
        explainScopeModule: '文件夹讲解',
        explainScopeRepo: '代码地图',
        emptyFile: '（空文件）',
        binaryHint: '该文件无法作为文本阅读',
        defaultFlip: '已切换到默认工作目录',
        resizeSplit: '调整左右分屏宽度',
        unavailable: '当前不可用',
        statusStopped: '已停止生成',
        statusError: '生成失败',
        cachedBadge: '来自缓存',
        followDefault: '跟随默认模型',
        askSelectionHint: '请解释这段选中代码的作用、输入输出，以及可能的问题。',
        scanTruncated: '文件太多，扫描结果已截断；用过滤框缩小范围。',
        staticDigest: '本地静态解析',
        expand: '展开',
        collapse: '收起',
        truncatedLines: '文件较大，仅显示前',
        treeLimited: '文件较多，只列出前一部分；用上方过滤框可缩小范围。',
        emptyScan: '没有扫描到可读文件',
        emptyScanHint: '依赖目录、二进制与大文件已被跳过；确认路径是否指向源码目录。',
        noCodeFiles: '没有可显示的代码文件',
        noCodeFilesHint: '当前筛选把这些文件都隐藏了，下面可以直接放开显示。',
        showTextFiles: '显示纯文本',
        clearFilters: '清除筛选',
        expandAll: '全部展开',
        collapseAll: '全部折叠',
        fallbackToWorkspace: '上次打开的目录里没有可读代码，已自动切换到工作区',
        noPicker: '当前宿主没有提供目录选择器，请把代码目录的完整路径粘贴到上方输入框后点「打开」。',
        pathPlaceholder: '粘贴或输入代码目录的完整路径，回车打开',
        open: '打开',
        browse: '浏览…',
        hideText: '隐藏纯文本',
        hideTextHint: '隐藏 .txt、日志和不带扩展名的纯文本，只留代码文件',
        codeFiles: '代码文件',
        folders: '文件夹',
        noFilesHint: '没有可读文件：确认路径，或关闭「隐藏纯文本」',
        attempted: '尝试的路径',
        pickerFailed: '目录选择器不可用，请把路径粘贴到上方输入框后点「打开」',
        allLangs: '全部',
        recent: '最近',
        workspaces: '工作区',
        diag: '自检',
        diagHint: '检查模型服务，并用一次最小调用验证「讲解」为什么失败',
        diagRunning: '正在自检模型调用…',
        close: '关闭',
        emptyReply: '模型没有返回内容',
      },
      en: {
        sidebarLabel: 'Code Q&A',
        title: 'Code Q&A workbench',
        subtitle: 'Read code and module digests on the left, ask about the whole codebase on the right',
        choose: 'Choose folder',
        rescan: 'Rescan',
        scanning: 'Scanning…',
        scanEmpty: 'No folder selected yet',
        scanHint: 'Paste the full path of the code folder above and press Open, or press Browse to pick it.',
        defaultDir: 'Default directory',
        useDefault: 'Use current working directory',
        filter: 'Filter files…',
        files: 'files',
        modules: 'modules',
        truncated: 'Too many files; the list is truncated',
        code: 'Source',
        explain: 'Module digest',
        map: 'Code map',
        pickFile: 'Select a file on the left',
        pickFileHint: 'Source and static digest appear here. You can also press Explain on a module.',
        explainFile: 'Explain file',
        explainModule: 'Explain folder',
        explainFolder: 'Explain folder',
        subfolders: 'subfolders',
        explainRepo: 'Generate code map',
        regenerate: 'Regenerate',
        stop: 'Stop',
        generating: 'Generating…',
        copy: 'Copy',
        copied: 'Copied',
        doc: 'Doc comment',
        imports: 'Imports / dependencies',
        symbols: 'Key symbols',
        outline: 'Structure',
        lines: 'lines',
        noDoc: 'No leading doc comment in this file',
        noSymbols: 'No obvious symbols found',
        noImports: 'No imports found',
        staticNote: 'The digest above is computed locally without a model; the AI explanation adds context.',
        selectionTitle: 'Selected',
        askSelection: 'Ask about selection',
        explainSelection: 'Explain selection',
        clearSelection: 'Clear selection',
        askTitle: 'Code Q&A',
        askSubtitle: 'Answers from this folder and every subfolder',
        askPlaceholder: 'Ask about this code. Enter sends, Shift+Enter adds a line; type @ to attach a file',
        send: 'Send',
        clear: 'Clear chat',
        context: 'Context',
        ctxRepo: 'Whole folder',
        ctxFile: 'Current file',
        ctxSelection: 'Selection',
        attach: 'Attached',
        remove: 'Remove',
        emptyChat: 'No conversation yet',
        emptyChatHint: 'Pick a file or module on the left, then ask below.',
        suggestions: [
          'What is the architecture and data flow of this code?',
          'Where is the entry point, and which files does it reach?',
          'Which modules are riskiest or most worth reading first?',
          'Which files would I change to add a new feature?',
        ],
        thinking: 'Thinking…',
        usage: 'tokens',
        modelLabel: 'Model',
        noModel: 'No model available from the host',
        errorPrefix: 'Error: ',
        needRoot: 'Choose a folder first',
        needFile: 'Select a file on the left first',
        needQuestion: 'Type a question',
        mentionTitle: 'Attach file',
        mentionEmpty: 'No matching file',
        tabHint: 'Enter sends · Shift+Enter for a new line',
        cancel: 'Cancel',
        retry: 'Retry',
        attachChip: 'Attached',
        noExplain: 'No explanation yet',
        explainHint: 'Press Explain file or Explain module; the AI reads the structure and context.',
        explainHintNoFile: 'Pick a file or module on the left first, or generate the code map for the whole folder.',
        mapHint: 'Generate an onboarding code map: purpose, module roles, key flows, reading order.',
        mapTitle: 'Code map',
        module: 'Module',
        fileCount: 'files',
        currentModule: 'Current folder',
        explainScopeFile: 'File explanation',
        explainScopeModule: 'Folder explanation',
        explainScopeRepo: 'Code map',
        emptyFile: '(empty file)',
        binaryHint: 'This file cannot be read as text',
        defaultFlip: 'Switched to the default working directory',
        resizeSplit: 'Resize the split between code and chat',
        unavailable: 'unavailable now',
        statusStopped: 'Stopped',
        statusError: 'Generation failed',
        cachedBadge: 'Cached',
        followDefault: 'Follow default model',
        askSelectionHint: 'Explain what this selected code does, its inputs and outputs, and any problems.',
        scanTruncated: 'Too many files: the scan is truncated; narrow it with the filter.',
        staticDigest: 'Local digest',
        expand: 'Expand',
        collapse: 'Collapse',
        truncatedLines: 'Large file: showing only the first',
        treeLimited: 'Many files: only the first part is listed; narrow it with the filter.',
        emptyScan: 'No readable files found',
        emptyScanHint: 'Dependency folders, binaries and huge files are skipped; check that the path points at source code.',
        noCodeFiles: 'No code files to show',
        noCodeFilesHint: 'The current filters hide every file; show them below.',
        showTextFiles: 'Show plain text',
        clearFilters: 'Clear filters',
        expandAll: 'Expand all',
        collapseAll: 'Collapse all',
        fallbackToWorkspace: 'The previous folder had no readable code; switched to the workspace',
        noPicker: 'This host provides no directory picker. Paste the folder path above and press Open.',
        pathPlaceholder: 'Paste the full path of a code folder; Enter opens it',
        open: 'Open',
        browse: 'Browse…',
        hideText: 'Hide plain text',
        hideTextHint: 'Hide .txt files, logs and extensionless text so only code remains',
        codeFiles: 'code files',
        folders: 'folders',
        noFilesHint: 'no readable files: check the path, or turn off “Hide plain text”',
        attempted: 'Attempted path',
        pickerFailed: 'The directory picker failed. Paste the path above and press Open.',
        allLangs: 'All',
        recent: 'Recent',
        workspaces: 'Workspaces',
        diag: 'Self-check',
        diagHint: 'Check the model service and probe it with one minimal call',
        diagRunning: 'Probing the model…',
        close: 'Close',
        emptyReply: 'The model returned no content',
      },
    }

    /** 语言筛选芯片用的短名：宿主给的是完整 label，这里只要够短。 */
    const LANG_NAMES = {
      javascript: 'JavaScript', typescript: 'TypeScript', python: 'Python', matlab: 'MATLAB',
      java: 'Java', kotlin: 'Kotlin', csharp: 'C#', cpp: 'C++', c: 'C', go: 'Go', rust: 'Rust',
      swift: 'Swift', objectivec: 'Objective-C', ruby: 'Ruby', php: 'PHP', shell: 'Shell',
      powershell: 'PowerShell', batch: 'Batch', sql: 'SQL', html: 'HTML', css: 'CSS',
      json: 'JSON', yaml: 'YAML', toml: 'TOML', markdown: 'Markdown', vue: 'Vue',
    }

    function languageName(lang) {
      return LANG_NAMES[lang] || String(lang || '')
    }

    function readLocaleId() {
      try {
        const service = hostCtx && hostCtx.get ? hostCtx.get('locale') : null
        const snapshot = service && typeof service.getLocale === 'function' ? service.getLocale() : null
        // LocaleSnapshot 的真实形状是 { active, locales, revision }：只读 active，不要再猜别的字段名。
        const raw = snapshot ? snapshot.active : null
        if (typeof raw === 'string' && raw) return raw.toLowerCase().startsWith('zh') ? 'zh' : 'en'
      } catch {
        /* 没有 locale 服务时按英文兜底 */
      }
      const nav = typeof navigator !== 'undefined' ? String(navigator.language || '') : ''
      return nav.toLowerCase().startsWith('zh') ? 'zh' : 'en'
    }

    function localeNow() {
      return readLocaleId()
    }

    function makeT(locale) {
      const dict = DICT[locale] || DICT.en
      return function t(key) {
        const value = dict[key]
        return value === undefined ? String(key) : value
      }
    }

    function useLocale() {
      const [locale, setLocale] = React.useState(localeNow())
      React.useEffect(() => {
        let dispose = null
        try {
          const service = hostCtx && hostCtx.get ? hostCtx.get('locale') : null
          if (service && typeof service.subscribe === 'function') {
            dispose = service.subscribe(() => setLocale(localeNow()))
          }
        } catch {
          dispose = null
        }
        return () => {
          if (typeof dispose === 'function') {
            try {
              dispose()
            } catch {
              /* 已卸载 */
            }
          }
        }
      }, [])
      const t = React.useMemo(() => makeT(locale), [locale])
      return [locale, t]
    }

    // ------------------------------------------------------------ 本地存储

    function readStore(key, fallback) {
      try {
        const raw = window.localStorage.getItem(STORE + '.' + key)
        if (!raw) return fallback
        return JSON.parse(raw)
      } catch {
        return fallback
      }
    }

    function writeStore(key, value) {
      try {
        window.localStorage.setItem(STORE + '.' + key, JSON.stringify(value))
      } catch {
        /* 配额或隐私模式：忽略 */
      }
    }

    function removeStore(key) {
      try {
        window.localStorage.removeItem(STORE + '.' + key)
      } catch {
        /* 忽略 */
      }
    }

    /**
     * 讲解 / 代码地图的缓存写入：按最近使用维护一份键索引，超出上限时删掉最旧的键。
     * 只在本地缓存，不参与任何网络请求；写失败（配额满、隐私模式）时静默降级。
     */
    function writeCache(key, value) {
      writeStore(key, value)
      const index = readStore('cacheIndex', [])
      const list = Array.isArray(index) ? index.filter(item => typeof item === 'string') : []
      const next = [key, ...list.filter(item => item !== key)]
      const dropped = next.slice(40)
      writeStore('cacheIndex', next.slice(0, 40))
      for (const stale of dropped) removeStore(stale)
    }

    // ------------------------------------------------------------ 网络

    function parseSseChunk(raw, onEvent) {
      const lines = String(raw || '').split(/\r?\n/)
      let event = 'message'
      const dataLines = []
      for (const line of lines) {
        if (line.startsWith('event:')) event = line.slice(6).trim()
        else if (line.startsWith('data:')) dataLines.push(line.slice(5).trim())
      }
      if (dataLines.length === 0) return
      let data = {}
      try {
        data = JSON.parse(dataLines.join('\n'))
      } catch {
        data = { text: dataLines.join('\n') }
      }
      onEvent(event, data)
    }

    async function callJson(method, body) {
      const response = await fetch(API + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
      })
      let payload = null
      try {
        payload = await response.json()
      } catch {
        payload = null
      }
      if (!response.ok) {
        const message = payload && payload.error ? payload.error : '请求失败：HTTP ' + response.status
        throw new Error(message)
      }
      if (!payload || payload.ok !== true) throw new Error((payload && payload.error) || '请求失败：' + method)
      return payload.value
    }

    async function streamPost(method, body, options) {
      const response = await fetch(API + method, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(body || {}),
        signal: options && options.signal,
      })
      const contentType = response.headers.get('content-type') || ''
      if (!contentType.includes('text/event-stream')) {
        let payload = null
        try {
          payload = await response.json()
        } catch {
          payload = null
        }
        throw new Error((payload && payload.error) || '请求失败：HTTP ' + response.status)
      }
      if (!response.body) throw new Error('浏览器不支持流式响应')
      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let streamError = null
      let sawTerminal = false
      const onEvent = (event, data) => {
        if (event === 'error') streamError = new Error((data && data.message) || '生成失败')
        if (event === 'done' || event === 'end') sawTerminal = true
        if (options && typeof options.onEvent === 'function') options.onEvent(event, data)
      }
      try {
        for (;;) {
          const { done, value } = await reader.read()
          if (done) break
          buffer += decoder.decode(value, { stream: true })
          let index = buffer.indexOf('\n\n')
          while (index >= 0) {
            parseSseChunk(buffer.slice(0, index), onEvent)
            buffer = buffer.slice(index + 2)
            index = buffer.indexOf('\n\n')
          }
        }
        if (buffer.trim()) parseSseChunk(buffer, onEvent)
      } finally {
        try {
          reader.releaseLock()
        } catch {
          /* 忽略 */
        }
      }
      if (streamError) throw streamError
      if (!sawTerminal) throw new Error('连接中断：没有收到完整的生成结果')
    }

    // ------------------------------------------------------------ Markdown

    function renderInline(text, key) {
      const nodes = []
      const source = String(text || '')
      const pattern = /(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\((https?:\/\/[^)\s]+)\)|\*[^*\n]+\*)/g
      let last = 0
      let match
      let index = 0
      while ((match = pattern.exec(source)) !== null) {
        if (match.index > last) nodes.push(source.slice(last, match.index))
        const token = match[0]
        if (token.startsWith('`')) {
          nodes.push(h('code', { key: key + '-i' + index, className: 'cw-inline-code' }, token.slice(1, -1)))
        } else if (token.startsWith('**')) {
          nodes.push(h('strong', { key: key + '-i' + index }, token.slice(2, -2)))
        } else if (token.startsWith('[')) {
          const label = token.slice(1, token.indexOf(']'))
          nodes.push(h('a', { key: key + '-i' + index, href: match[2], target: '_blank', rel: 'noreferrer noopener' }, label))
        } else {
          nodes.push(h('em', { key: key + '-i' + index }, token.slice(1, -1)))
        }
        index += 1
        last = match.index + token.length
      }
      if (last < source.length) nodes.push(source.slice(last))
      return nodes
    }

    function CopyButton({ text, label, copiedLabel, className }) {
      const [done, setDone] = React.useState(false)
      return h('button', {
        type: 'button',
        className: className || 'cw-mini',
        onClick: () => {
          const write = navigator.clipboard && navigator.clipboard.writeText
            ? navigator.clipboard.writeText(text)
            : Promise.reject(new Error('clipboard unavailable'))
          write.then(() => {
            setDone(true)
            window.setTimeout(() => setDone(false), 1400)
          }).catch(() => {})
        },
      }, done ? copiedLabel : label)
    }

    function renderMarkdown(source, t, keyPrefix) {
      const lines = String(source || '').replace(/\r\n/g, '\n').split('\n')
      const blocks = []
      let index = 0
      let listItems = []
      let listOrdered = false
      let paragraph = []
      const flushParagraph = () => {
        if (paragraph.length === 0) return
        const text = paragraph.join(' ')
        blocks.push(h('p', { key: keyPrefix + '-p' + blocks.length }, renderInline(text, keyPrefix + '-p' + blocks.length)))
        paragraph = []
      }
      const flushList = () => {
        if (listItems.length === 0) return
        const tag = listOrdered ? 'ol' : 'ul'
        blocks.push(h(tag, { key: keyPrefix + '-l' + blocks.length, className: 'cw-md-list' },
          listItems.map((item, itemIndex) => h('li', { key: keyPrefix + '-li' + itemIndex }, renderInline(item, keyPrefix + '-li' + itemIndex)))))
        listItems = []
      }
      while (index < lines.length) {
        const line = lines[index]
        const fence = /^\s*```([\w+-]*)\s*$/.exec(line)
        if (fence) {
          flushParagraph()
          flushList()
          const lang = fence[1] || ''
          const code = []
          index += 1
          while (index < lines.length && !/^\s*```\s*$/.test(lines[index])) {
            code.push(lines[index])
            index += 1
          }
          index += 1
          const text = code.join('\n')
          blocks.push(h('div', { key: keyPrefix + '-c' + blocks.length, className: 'cw-md-code' },
            h('div', { className: 'cw-md-code-head' },
              h('span', { className: 'cw-md-code-lang' }, lang || 'code'),
              h(CopyButton, { text, label: t('copy'), copiedLabel: t('copied') })),
            h('pre', { className: 'cw-md-pre' }, h('code', null, highlight(code, lang).map((lineTokens, lineIndex) => h('div', { key: lineIndex, className: 'cw-md-code-line' },
              lineTokens.map((token, tokenIndex) => h('span', { key: tokenIndex, className: token.cls }, token.text))))))))
          continue
        }
        const heading = /^\s*(#{1,4})\s+(.*)$/.exec(line)
        if (heading) {
          flushParagraph()
          flushList()
          const level = heading[1].length
          blocks.push(h('h' + Math.min(5, level + 1), { key: keyPrefix + '-h' + blocks.length, className: 'cw-md-h' },
            renderInline(heading[2], keyPrefix + '-h' + blocks.length)))
          index += 1
          continue
        }
        if (/^\s*([-*_])\s*\1\s*\1[\s-*_]*$/.test(line)) {
          flushParagraph()
          flushList()
          blocks.push(h('hr', { key: keyPrefix + '-hr' + blocks.length, className: 'cw-md-hr' }))
          index += 1
          continue
        }
        const bullet = /^\s*[-*+]\s+(.*)$/.exec(line)
        const ordered = /^\s*\d+[.)]\s+(.*)$/.exec(line)
        if (bullet || ordered) {
          flushParagraph()
          const isOrdered = Boolean(ordered)
          if (listItems.length > 0 && listOrdered !== isOrdered) flushList()
          listOrdered = isOrdered
          listItems.push((bullet ? bullet[1] : ordered[1]).trim())
          index += 1
          continue
        }
        const quote = /^\s*>\s?(.*)$/.exec(line)
        if (quote) {
          flushParagraph()
          flushList()
          blocks.push(h('blockquote', { key: keyPrefix + '-q' + blocks.length, className: 'cw-md-quote' }, renderInline(quote[1], keyPrefix + '-q' + blocks.length)))
          index += 1
          continue
        }
        if (line.trim() === '') {
          flushParagraph()
          flushList()
          index += 1
          continue
        }
        paragraph.push(line.trim())
        index += 1
      }
      flushParagraph()
      flushList()
      return blocks
    }

    /** Markdown 渲染的 memo 外壳：整段文本不变时跳过重新解析（流式回答只解析正在增长的那一条）。 */
    function Markdown({ text, t: translate, prefix }) {
      const nodes = React.useMemo(() => renderMarkdown(text, translate, prefix), [text, translate, prefix])
      return h('div', { className: 'cw-md' }, nodes)
    }

    // ------------------------------------------------------------ 语法高亮

    const KEYWORDS = {
      javascript: 'import export from default const let var function class extends new async await return if else for while switch case break continue try catch finally throw typeof instanceof this super yield static get set of in delete void null undefined true false',
      typescript: 'import export from default const let var function class extends implements interface type enum namespace declare abstract public private protected readonly new async await return if else for while switch case break continue try catch finally throw typeof instanceof this super yield static get set of in as satisfies keyof infer null undefined true false',
      python: 'import from as def class return if elif else for while break continue try except finally raise with lambda pass global nonlocal yield assert async await del in is not and or None True False',
      java: 'import package public private protected class interface enum extends implements static final void int long double float boolean char byte short new return if else for while switch case break continue try catch finally throw throws this super abstract synchronized volatile transient native instanceof null true false',
      kotlin: 'import package fun class interface object val var override private public protected internal open abstract sealed data enum when if else for while return try catch finally throw null true false',
      csharp: 'using namespace public private protected internal class interface enum struct record static readonly void int long double float bool string var new return if else for foreach while switch case break continue try catch finally throw this base abstract sealed virtual override async await null true false',
      c: 'include define if endif void int long double float char unsigned signed struct union enum typedef static const return if else for while switch case break continue goto sizeof null',
      cpp: 'include define void int long double float char unsigned signed struct class union enum typedef namespace template typename public private protected virtual override static const constexpr auto return if else for while switch case break continue new delete using nullptr true false',
      go: 'package import func var const type struct interface map chan go defer return if else for range switch case break continue select nil true false string int int64 float64 bool error',
      rust: 'use mod pub fn let mut struct enum trait impl match if else for while loop return self Self crate super async await const static ref move where unsafe dyn box true false Some None Ok Err String Vec',
      shell: 'if then else elif fi for while do done case esac function return export local echo cd set unset source readonly',
      powershell: 'function param if else elseif foreach for while switch return try catch finally throw begin process end filter in do until',
      sql: 'select from where insert into values update set delete create table view index alter drop join left right inner outer on group by order having limit offset distinct as and or not null primary key foreign references default',
      matlab: 'function end if else elseif for while switch case otherwise try catch classdef properties methods events enumeration return break continue global persistent parfor spmd arguments import disp fprintf sprintf error warning zeros ones nan inf pi true false size length numel numel num2str str2num plot figure hold xlabel ylabel title legend axis grid on off',
      json: 'true false null',
      yaml: 'true false null yes no on off',
    }

    function keywordsOf(lang) {
      const key = String(lang || '').toLowerCase()
      const family = key === 'typescript' || key === 'tsx' || key === 'ts' ? 'typescript'
        : key === 'jsx' || key === 'js' ? 'javascript'
          : key === 'c++' || key === 'cpp' || key === 'cxx' || key === 'hpp' ? 'cpp'
            : key === 'cs' || key === 'c#' ? 'csharp'
              : key === 'bash' || key === 'sh' || key === 'zsh' ? 'shell'
                : key === 'ps1' || key === 'powershell' ? 'powershell'
                  : key === 'kt' ? 'kotlin' : key
      const words = KEYWORDS[family] || KEYWORDS[key] || ''
      return new Set(words.split(/\s+/).filter(Boolean))
    }

    const COMMENT_PREFIX = {
      javascript: '//', typescript: '//', java: '//', csharp: '//', c: '//', cpp: '//', go: '//',
      rust: '//', swift: '//', kotlin: '//', scala: '//', groovy: '//', php: '//', vue: '//', svelte: '//',
      json: '//', scss: '//', less: '//', objectivec: '//',
      python: '#', shell: '#', powershell: '#', ruby: '#', perl: '#', r: '#', yaml: '#', toml: '#',
      ini: ';', config: '#', dockerfile: '#', makefile: '#', cmake: '#', sql: '--', lua: '--',
      matlab: '%',
    }

    /**
     * 极简按行分词器：块注释状态跨行保持，字符串/数字/关键字/调用名各自着色。
     * 返回 [[{ text, cls }], ...]，一行一组，供渲染与 Markdown 代码块共用。
     */
    function highlight(lines, lang) {
      const keywords = keywordsOf(lang)
      const lineComment = COMMENT_PREFIX[String(lang || '').toLowerCase()] || ''
      const blockStart = (lang === 'c' || lang === 'cpp' || lang === 'java' || lang === 'csharp' || lang === 'javascript' || lang === 'typescript' || lang === 'go' || lang === 'rust' || lang === 'css' || lang === 'scss' || lang === 'less') ? '/*' : ''
      const docStart = blockStart ? '/**' : ''
      let inBlock = false
      const out = []
      for (const rawLine of lines) {
        const line = String(rawLine == null ? '' : rawLine)
        const tokens = []
        let index = 0
        const push = (text, cls) => {
          if (!text) return
          if (cls) tokens.push({ text, cls })
          else tokens.push({ text })
        }
        while (index < line.length) {
          if (inBlock) {
            const end = line.indexOf('*/', index)
            if (end < 0) {
              push(line.slice(index), 'cw-tok-comment')
              index = line.length
              break
            }
            push(line.slice(index, end + 2), 'cw-tok-comment')
            index = end + 2
            inBlock = false
            continue
          }
          if (docStart && line.startsWith(docStart, index)) {
            inBlock = true
            continue
          }
          if (blockStart && line.startsWith(blockStart, index)) {
            inBlock = true
            continue
          }
          if (lineComment && line.startsWith(lineComment, index)) {
            push(line.slice(index), 'cw-tok-comment')
            index = line.length
            break
          }
          const char = line[index]
          // MATLAB 的单引号既是字符串也是转置运算符：紧跟标识符/右括号时按转置处理，别吞掉后半行。
          if (char === "'" && String(lang || '').toLowerCase() === 'matlab' && index > 0 && /[\w)\]}.'"]/.test(line[index - 1])) {
            push(char, 'cw-tok-punct')
            index += 1
            continue
          }
          if (char === '"' || char === "'" || char === '`') {
            let end = index + 1
            while (end < line.length) {
              if (line[end] === '\\') {
                end += 2
                continue
              }
              if (line[end] === char) {
                end += 1
                break
              }
              end += 1
            }
            push(line.slice(index, end), 'cw-tok-string')
            index = end
            continue
          }
          if (/[0-9]/.test(char) && (index === 0 || !/[\w$]/.test(line[index - 1]))) {
            const match = /^(0[xX][0-9a-fA-F]+|\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/.exec(line.slice(index))
            if (match) {
              push(match[0], 'cw-tok-number')
              index += match[0].length
              continue
            }
          }
          if (/[A-Za-z_$]/.test(char)) {
            const match = /^[A-Za-z_$][\w$]*/.exec(line.slice(index))
            const word = match ? match[0] : char
            const rest = line.slice(index + word.length)
            let cls = ''
            if (keywords.has(word)) cls = 'cw-tok-keyword'
            else if (/^\s*\(/.test(rest)) cls = 'cw-tok-call'
            else if (line.startsWith('@', index - 1)) cls = 'cw-tok-keyword'
            push(word, cls)
            index += word.length
            continue
          }
          if (/[{}()[\].,;:<>+\-*/%=&|!?^~]/.test(char)) {
            push(char, 'cw-tok-punct')
            index += 1
            continue
          }
          push(char)
          index += 1
        }
        out.push(tokens)
      }
      return out
    }

    // ------------------------------------------------------------ 小组件

    function Spinner({ small }) {
      return h('span', { className: 'cw-spinner' + (small ? ' cw-spinner-sm' : ''), 'aria-hidden': true })
    }

    function Btn({ children, onClick, kind, disabled, title, className }) {
      return h('button', {
        type: 'button',
        className: 'cw-btn' + (kind ? ' cw-btn-' + kind : '') + (className ? ' ' + className : ''),
        onClick,
        disabled: Boolean(disabled),
        title: title || undefined,
      }, children)
    }

    function SidebarIcon(props) {
      const size = Math.max(12, Number(props && props.size) || 16)
      const active = Boolean(props && props.active)
      return h('svg', {
        width: size,
        height: size,
        viewBox: '0 0 36 36',
        fill: 'none',
        'aria-hidden': true,
        'data-dsh-panel-entry': PANEL_ID,
        style: { display: 'block' },
      },
      h('path', {
        d: 'M7.5 6.5h21a4 4 0 0 1 4 4v11a4 4 0 0 1-4 4H15.5l-6.2 5.1a1 1 0 0 1-1.8-.8v-4.3a4 4 0 0 1-4-4v-11a4 4 0 0 1 4-4z',
        stroke: 'currentColor',
        strokeWidth: active ? 2.6 : 2.2,
        strokeLinejoin: 'round',
        fill: active ? 'currentColor' : 'none',
        fillOpacity: active ? 0.14 : 0,
      }),
      h('path', {
        d: 'M13.2 12.6 9.6 16.5l3.6 3.9M22.8 12.6l3.6 3.9-3.6 3.9M19.6 11.4l-3.2 10.2',
        stroke: 'currentColor',
        strokeWidth: 2.2,
        strokeLinecap: 'round',
        strokeLinejoin: 'round',
      }))
    }

    /** 面板级错误边界：任何渲染异常都落在一张可重试的卡片上，而不是让整块主区域空白。 */
    class PanelBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { error: null }
      }

      static getDerivedStateFromError(error) {
        return { error }
      }

      componentDidCatch(error, info) {
        console.error('[dsh-code-workbench] 面板渲染失败', error, info)
      }

      render() {
        if (this.state.error) {
          return h('div', { className: 'cw-root-panel cw-crash' },
            h('div', { className: 'cw-crash-card' },
              h('div', { className: 'cw-empty-title' }, '代码问答台渲染失败 · Code Q&A failed to render'),
              h('div', { className: 'cw-crash-msg' }, String((this.state.error && this.state.error.message) || this.state.error)),
              h('button', {
                type: 'button',
                className: 'cw-btn',
                onClick: () => this.setState({ error: null }),
              }, '重试 · Retry')))
        }
        return this.props.children
      }
    }

    function CodeWorkbenchRoot() {
      return h(PanelBoundary, null, h(CodeWorkbench))
    }

    // ------------------------------------------------------------ 面板

    function CodeWorkbench() {
      const [locale, t] = useLocale()
      const localeRef = React.useRef(locale)
      localeRef.current = locale

      const [root, setRoot] = React.useState(() => readStore('root', '') || '')
      const [scan, setScan] = React.useState(null)
      const [scanning, setScanning] = React.useState(false)
      const [scanError, setScanError] = React.useState('')
      const [defaults, setDefaults] = React.useState(null)
      const [model, setModel] = React.useState(() => readStore('model', '') || '')
      const [toast, setToast] = React.useState('')

      const [activePath, setActivePath] = React.useState('')
      const [activeModule, setActiveModule] = React.useState('')
      const [file, setFile] = React.useState(null)
      const [fileLoading, setFileLoading] = React.useState(false)
      const [fileError, setFileError] = React.useState('')
      const [tab, setTab] = React.useState(() => readStore('tab', 'code') || 'code')
      const [filter, setFilter] = React.useState('')
      const [collapsed, setCollapsed] = React.useState(() => new Set())
      const [digestOpen, setDigestOpen] = React.useState(false)
      const [pathInput, setPathInput] = React.useState(() => readStore('root', '') || '')
      const [codeOnly, setCodeOnly] = React.useState(() => readStore('codeOnly', true) !== false)
      const [langFilter, setLangFilter] = React.useState('')
      const [rootCollapsed, setRootCollapsed] = React.useState(false)
      const [recentRoots, setRecentRoots] = React.useState(() => {
        const stored = readStore('recentRoots', [])
        return Array.isArray(stored) ? stored.filter(item => typeof item === 'string').slice(0, 6) : []
      })
      const [diag, setDiag] = React.useState(null)

      const [explain, setExplain] = React.useState(null)
      const [mapState, setMapState] = React.useState(null)
      const [selection, setSelection] = React.useState(null)

      const [messages, setMessages] = React.useState([])
      const [draft, setDraft] = React.useState('')
      const [chatBusy, setChatBusy] = React.useState(false)
      const [attached, setAttached] = React.useState([])
      const [mention, setMention] = React.useState(null)
      const [split, setSplit] = React.useState(() => {
        const stored = Number(readStore('split', 0))
        return Number.isFinite(stored) && stored >= 320 && stored <= 1400 ? stored : 0
      })

      const panelRef = React.useRef(null)
      const chatScrollRef = React.useRef(null)
      const streamAbort = React.useRef(null)
      const explanationAbort = React.useRef(null)
      const mapAbort = React.useRef(null)
      const draftRef = React.useRef(null)
      const messagesRef = React.useRef([])
      messagesRef.current = messages
      const messagesOwner = React.useRef('')
      const skipPersist = React.useRef(false)
      const fileGen = React.useRef(0)
      const autoReveal = React.useRef('')
      const autoOpened = React.useRef(false)
      const scanRootRef = React.useRef(null)
      const fallbackOnce = React.useRef(false)
      const stickToBottom = React.useRef(true)
      const chatKey = root ? 'chat.' + root : ''

      const toastTimer = React.useRef(0)
      const showToast = React.useCallback((text) => {
        setToast(text)
        window.clearTimeout(toastTimer.current)
        toastTimer.current = window.setTimeout(() => setToast(''), 3200)
      }, [])
      React.useEffect(() => () => window.clearTimeout(toastTimer.current), [])

      // 首次装载：读默认值、恢复上次目录
      React.useEffect(() => {
        let alive = true
        callJson('defaults', {}).then((value) => {
          if (!alive) return
          setDefaults(value)
        }).catch(() => {})
        return () => {
          alive = false
        }
      }, [])

      const scanRoot = React.useCallback(async (target, options) => {
        const value = String(target || '').trim()
        if (!value) return
        const previousRoot = root
        setScanning(true)
        setScanError('')
        try {
          const result = await callJson('scan', { root: value })
          setScan(result)
          setRoot(result.root)
          setPathInput(result.root)
          writeStore('root', result.root)
          // 恢复上次目录时如果它已经没代码了（例如过去误选了 profile 目录），自动切到第一个工作区。
          if (options && options.fromRestore && result.count === 0
            && defaults && defaults.defaultDirectory
            && result.root !== defaults.defaultDirectory
            && !fallbackOnce.current) {
            fallbackOnce.current = true
            showToast(t('fallbackToWorkspace'))
            void scanRootRef.current?.(defaults.defaultDirectory, { keepSelection: true, noFallback: true })
          }
          setRecentRoots((previous) => {
            const next = [result.root, ...previous.filter(item => item !== result.root)].slice(0, 6)
            writeStore('recentRoots', next)
            return next
          })
          if (result.root !== previousRoot) {
            // 切目录：先停掉所有在途生成，避免旧回答/旧讲解写到新目录的状态里继续烧 token。
            for (const ref of [streamAbort, explanationAbort, mapAbort]) {
              if (ref.current) {
                try {
                  ref.current.abort()
                } catch {
                  /* 忽略 */
                }
                ref.current = null
              }
            }
            setExplain(null)
            setMapState(null)
            setSelection(null)
            setAttached([])
          }
          if (!options || options.keepSelection !== true) {
            setActivePath('')
            setFile(null)
            setActiveModule('')
            setSelection(null)
            setExplain(null)
            // 第一次打开目录时直接给出一个最像入口的文件，避免用户面对空面板不知道点哪。
            const best = chooseEntryFile(result.files.filter(item => item.lang !== 'text'))
            if (best) {
              const generation = ++fileGen.current
              setActivePath(best.path)
              setFileLoading(true)
              setFileError('')
              callJson('file', { root: result.root, path: best.path })
                .then((value) => {
                  if (fileGen.current !== generation) return
                  setFile(value)
                })
                .catch((error) => {
                  if (fileGen.current !== generation) return
                  setFileError(String((error && error.message) || error))
                })
                .finally(() => {
                  if (fileGen.current === generation) setFileLoading(false)
                })
            }
          }
        } catch (error) {
          setScan(null)
          setScanError(String(error.message || error))
        } finally {
          setScanning(false)
        }
      }, [root, defaults, showToast, t])

      scanRootRef.current = scanRoot

      // 上次目录自动恢复
      React.useEffect(() => {
        // profile 目录里没有代码：不要每次打开面板都扫它，留给「自动打开第一个工作区」处理。
        const looksLikeProfile = /[\\/]profiles[\\/][^\\/]+[\\/]?$/.test(String(root || ''))
        if (root && !looksLikeProfile) scanRoot(root, { keepSelection: true, fromRestore: true })
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [])

      // 第一次使用时没有历史目录：直接打开宿主的第一个工作区，打开面板就能看到文件夹内容。
      React.useEffect(() => {
        if (!defaults || !defaults.defaultDirectory) return
        if (root || readStore('root', '')) return
        if (autoOpened.current) return
        autoOpened.current = true
        setPathInput(defaults.defaultDirectory)
        void scanRoot(defaults.defaultDirectory)
      }, [defaults, root, scanRoot])

      // 目录变化时同步输入框；没有目录但有宿主默认目录时先填进去，用户点一下就能打开。
      React.useEffect(() => {
        if (root) setPathInput(root)
      }, [root])

      React.useEffect(() => {
        if (defaults && defaults.defaultDirectory && !readStore('root', '')) {
          setPathInput(previous => (previous ? previous : defaults.defaultDirectory))
        }
      }, [defaults])

      React.useEffect(() => {
        writeStore('codeOnly', codeOnly)
      }, [codeOnly])

      // 目录里一个代码文件都没有时自动取消「隐藏纯文本」，避免树看起来是空的（每个扫描结果只自动一次）。
      React.useEffect(() => {
        if (!scan) return
        const signature = scan.signature || String(scan.count)
        if (autoReveal.current === signature) return
        autoReveal.current = signature
        const codeFiles = scan.files.filter(item => item.lang !== 'text').length
        if (codeFiles === 0 && scan.files.length > 0 && codeOnly) setCodeOnly(false)
      }, [scan, codeOnly])

      // 目录变化：恢复该目录的对话
      React.useEffect(() => {
        const stored = chatKey ? readStore(chatKey, null) : null
        messagesOwner.current = chatKey
        // 刚换目录时这一次持久化拿到的还是旧目录的 messages：跳过一轮，避免把 A 的对话写进 B 的键。
        skipPersist.current = true
        setMessages(Array.isArray(stored) ? stored.filter(item => item && item.role && !item.streaming) : [])
        // eslint-disable-next-line react-hooks/exhaustive-deps
      }, [chatKey])

      // 对话持久化（流式结束后写盘，避免高频写）
      React.useEffect(() => {
        if (!chatKey || chatBusy) return
        if (skipPersist.current) {
          skipPersist.current = false
          return
        }
        if (messagesOwner.current !== chatKey) return
        if (messages.length === 0) return
        writeStore(chatKey, messages.slice(-40).map(item => ({
          id: item.id,
          role: item.role,
          text: item.text,
          model: item.model,
          error: item.error || undefined,
          stopped: item.stopped || undefined,
        })))
      }, [messages, chatKey, chatBusy])

      React.useEffect(() => {
        const node = chatScrollRef.current
        if (node && stickToBottom.current) node.scrollTop = node.scrollHeight
      }, [messages])

      React.useEffect(() => {
        if (split > 0) writeStore('split', split)
      }, [split])

      React.useEffect(() => {
        writeStore('tab', tab)
      }, [tab])

      const pickDirectory = React.useCallback(async () => {
        try {
          const service = hostCtx && hostCtx.get ? hostCtx.get('uiWorkspace') : null
          if (!service || typeof service.pickDirectory !== 'function') {
            showToast(t('noPicker'))
            return
          }
          const picked = await service.pickDirectory()
          if (picked) {
            setPathInput(picked)
            await scanRoot(picked)
          }
        } catch (error) {
          // 目录选择器不可用时不要把用户堵死：提示改用上方路径输入框。
          showToast(t('pickerFailed') + '：' + String((error && error.message) || error))
        }
      }, [scanRoot, showToast, t])

      const openPath = React.useCallback(() => {
        const value = String(pathInput || '').trim()
        if (!value) {
          showToast(t('needRoot'))
          return
        }
        void scanRoot(value)
      }, [pathInput, scanRoot, showToast, t])

      const runDiag = React.useCallback(async () => {
        setDiag({ loading: true })
        try {
          const value = await callJson('diag', {})
          setDiag({ report: value })
        } catch (error) {
          setDiag({ error: String((error && error.message) || error) })
        }
      }, [])

      const openFile = React.useCallback(async (relPath) => {
        if (!root || !relPath) return
        // 请求令牌：快速连点两个文件时，先返回的旧响应不能盖到新文件名下。
        const generation = ++fileGen.current
        // 切文件时不再让上一个文件的讲解/地图继续写状态与缓存。
        for (const ref of [explanationAbort, mapAbort]) {
          if (ref.current) {
            try {
              ref.current.abort()
            } catch {
              /* 忽略 */
            }
            ref.current = null
          }
        }
        setExplain(null)
        setActivePath(relPath)
        setActiveModule('')
        setFileLoading(true)
        setFileError('')
        setSelection(null)
        try {
          const value = await callJson('file', { root, path: relPath })
          if (fileGen.current !== generation) return
          setFile(value)
          setTab('code')
        } catch (error) {
          if (fileGen.current !== generation) return
          setFile(null)
          setFileError(String(error.message || error))
        } finally {
          if (fileGen.current === generation) setFileLoading(false)
        }
      }, [root])

      const modelPayload = React.useCallback(() => {
        const value = String(model || '')
        if (!value) return null
        const slash = value.indexOf('/')
        if (slash <= 0) return null
        return { provider: value.slice(0, slash), model: value.slice(slash + 1) }
      }, [model])

      const explainGen = React.useRef(0)
      const mapGen = React.useRef(0)

      const explainFile = React.useCallback(async (relPath, options) => {
        const settings = options || {}
        if (!root || !relPath) {
          showToast(t('needFile'))
          return
        }
        // 缓存键带上内容版本：已加载的文件用 mtime，未加载时退回整次扫描的签名。
        const mtime = file && file.path === relPath
          ? String(Math.round(file.mtimeMs || 0))
          : (scan ? String(scan.signature) : '0')
        const cacheKey = 'explain.' + root + ':' + relPath + ':' + mtime + ':' + (model || 'default')
        const cached = settings.force ? null : readStore(cacheKey, null)
        if (cached && cached.text) {
          setExplain({ scope: 'file', path: relPath, text: cached.text, status: 'done', cached: true })
          setTab('explain')
          return
        }
        if (explanationAbort.current) explanationAbort.current.abort()
        const controller = new AbortController()
        explanationAbort.current = controller
        const generation = ++explainGen.current
        const update = (producer) => {
          if (explainGen.current !== generation) return
          setExplain(producer)
        }
        setExplain({ scope: 'file', path: relPath, text: '', status: 'streaming', cached: false })
        setTab('explain')
        let text = ''
        let stoppedByModel = false
        try {
          await streamPost('explain', {
            root,
            path: relPath,
            scope: 'file',
            model: modelPayload(),
            lang: localeRef.current,
            focus: settings.focus || '',
          }, {
            signal: controller.signal,
            onEvent: (event, data) => {
              if (event === 'delta' && data.text) {
                text += data.text
                update(previous => (previous ? { ...previous, text } : previous))
              } else if (event === 'notice') {
                update(previous => (previous ? { ...previous, notice: String(data.text || '') } : previous))
              } else if (event === 'end' && data && data.stopped) {
                stoppedByModel = true
              } else if (event === 'done') {
                update(previous => (previous ? { ...previous, text: data.text || text, status: 'done' } : previous))
                if ((data.text || text).trim()) writeCache(cacheKey, { text: data.text || text, model, at: Date.now() })
              }
            },
          })
          update(previous => (previous && previous.status === 'streaming' ? { ...previous, status: stoppedByModel ? 'stopped' : 'done' } : previous))
        } catch (error) {
          if (controller.signal.aborted) update(previous => (previous ? { ...previous, status: 'stopped' } : previous))
          else update(previous => (previous ? { ...previous, status: 'error', error: String((error && error.message) || error) } : previous))
        } finally {
          if (explanationAbort.current === controller) explanationAbort.current = null
        }
      }, [root, model, modelPayload, file, showToast, t])

      const explainModule = React.useCallback(async (moduleName) => {
        if (!root) {
          showToast(t('needRoot'))
          return
        }
        const name = moduleName || activeModule
        if (!name) return
        setActiveModule(name)
        setActivePath('')
        setFile(null)
        if (explanationAbort.current) explanationAbort.current.abort()
        const controller = new AbortController()
        explanationAbort.current = controller
        const generation = ++explainGen.current
        const update = (producer) => {
          if (explainGen.current !== generation) return
          setExplain(producer)
        }
        setExplain({ scope: 'module', module: name, text: '', status: 'streaming', cached: false })
        setTab('explain')
        let text = ''
        let stoppedByModel = false
        try {
          await streamPost('explain', {
            root,
            scope: 'module',
            folder: name,
            model: modelPayload(),
            lang: localeRef.current,
          }, {
            signal: controller.signal,
            onEvent: (event, data) => {
              if (event === 'delta' && data.text) {
                text += data.text
                update(previous => (previous ? { ...previous, text } : previous))
              } else if (event === 'notice') {
                update(previous => (previous ? { ...previous, notice: String(data.text || '') } : previous))
              } else if (event === 'end' && data && data.stopped) {
                stoppedByModel = true
              } else if (event === 'done') {
                update(previous => (previous ? { ...previous, text: data.text || text, status: 'done' } : previous))
              }
            },
          })
          update(previous => (previous && previous.status === 'streaming' ? { ...previous, status: stoppedByModel ? 'stopped' : 'done' } : previous))
        } catch (error) {
          if (controller.signal.aborted) update(previous => (previous ? { ...previous, status: 'stopped' } : previous))
          else update(previous => (previous ? { ...previous, status: 'error', error: String((error && error.message) || error) } : previous))
        } finally {
          if (explanationAbort.current === controller) explanationAbort.current = null
        }
      }, [root, activeModule, model, modelPayload, showToast, t])

      const explainRepo = React.useCallback(async (force) => {
        if (!root) {
          showToast(t('needRoot'))
          return
        }
        const signature = scan ? scan.signature : '0'
        const cacheKey = 'map.' + root + ':' + signature + ':' + (model || 'default')
        const cached = force ? null : readStore(cacheKey, null)
        if (cached && cached.text) {
          setMapState({ text: cached.text, status: 'done', cached: true })
          setTab('map')
          return
        }
        if (mapAbort.current) mapAbort.current.abort()
        const controller = new AbortController()
        mapAbort.current = controller
        const generation = ++mapGen.current
        const update = (producer) => {
          if (mapGen.current !== generation) return
          setMapState(producer)
        }
        setMapState({ text: '', status: 'streaming', cached: false })
        setTab('map')
        let text = ''
        let stoppedByModel = false
        try {
          await streamPost('map', { root, model: modelPayload(), lang: localeRef.current }, {
            signal: controller.signal,
            onEvent: (event, data) => {
              if (event === 'delta' && data.text) {
                text += data.text
                update(previous => (previous ? { ...previous, text } : previous))
              } else if (event === 'notice') {
                update(previous => (previous ? { ...previous, notice: String(data.text || '') } : previous))
              } else if (event === 'end' && data && data.stopped) {
                stoppedByModel = true
              } else if (event === 'done') {
                update(previous => (previous ? { ...previous, text: data.text || text, status: 'done' } : previous))
                if ((data.text || text).trim()) writeCache(cacheKey, { text: data.text || text, model, at: Date.now() })
              }
            },
          })
          update(previous => (previous && previous.status === 'streaming' ? { ...previous, status: stoppedByModel ? 'stopped' : 'done' } : previous))
        } catch (error) {
          if (controller.signal.aborted) update(previous => (previous ? { ...previous, status: 'stopped' } : previous))
          else update(previous => (previous ? { ...previous, status: 'error', error: String((error && error.message) || error) } : previous))
        } finally {
          if (mapAbort.current === controller) mapAbort.current = null
        }
      }, [root, scan, model, modelPayload, showToast, t])

      const stopAll = React.useCallback(() => {
        for (const ref of [streamAbort, explanationAbort, mapAbort]) {
          if (ref.current) {
            try {
              ref.current.abort()
            } catch {
              /* 忽略 */
            }
            ref.current = null
          }
        }
      }, [])

      React.useEffect(() => () => stopAll(), [stopAll])

      const sendQuestion = React.useCallback(async (override) => {
        const question = String(override === undefined ? draft : override || '').trim()
        if (!question || chatBusy) return
        if (!root) {
          showToast(t('needRoot'))
          return
        }
        const userMessage = {
          id: 'u' + Date.now(),
          role: 'user',
          text: question,
          files: attached.slice(),
          at: new Date().toISOString(),
        }
        const assistantId = 'a' + Date.now()
        const history = messagesRef.current
          .filter(item => item && !item.error && item.text)
          .slice(-8)
          .map(item => ({ role: item.role, text: item.text }))
        setMessages(previous => [...previous, userMessage, { id: assistantId, role: 'assistant', text: '', streaming: true }])
        stickToBottom.current = true
        setDraft('')
        setMention(null)
        setChatBusy(true)
        const controller = new AbortController()
        streamAbort.current = controller
        let finalText = ''
        let usedModel = model || ''
        let stoppedByModel = false
        try {
          await streamPost('chat', {
            root,
            question,
            history,
            files: attached,
            activePath: activePath || '',
            selection: selection && selection.text ? selection.text : '',
            model: modelPayload(),
            lang: localeRef.current,
          }, {
            signal: controller.signal,
            onEvent: (event, data) => {
              if (event === 'start' && data.model) {
                usedModel = String(data.model)
              } else if (event === 'notice' && data.text) {
                setMessages(previous => previous.map(item => (item.id === assistantId ? { ...item, notice: String(data.text) } : item)))
              } else if (event === 'end' && data && data.stopped) {
                stoppedByModel = true
              } else if (event === 'delta' && data.text) {
                finalText += data.text
                setMessages(previous => previous.map(item => (item.id === assistantId ? { ...item, text: item.text + data.text } : item)))
              } else if (event === 'done') {
                setMessages(previous => previous.map(item => (item.id === assistantId
                  ? { ...item, text: data.text || item.text, streaming: false, model: data.model || usedModel, usage: data.usage }
                  : item)))
              }
            },
          })
          setMessages(previous => previous.map(item => (item.id === assistantId
            ? { ...item, streaming: false, model: item.model || usedModel, stopped: stoppedByModel || undefined }
            : item)))
          if (!finalText.trim() && !stoppedByModel) {
            setMessages(previous => previous.map(item => (item.id === assistantId
              ? { ...item, streaming: false, error: t('errorPrefix') + t('emptyReply') }
              : item)))
          }
        } catch (error) {
          if (controller.signal.aborted) {
            setMessages(previous => previous.map(item => (item.id === assistantId ? { ...item, streaming: false, stopped: true, model: item.model || usedModel } : item)))
          } else {
            setMessages(previous => previous.map(item => (item.id === assistantId
              ? { ...item, streaming: false, model: item.model || usedModel, error: t('errorPrefix') + String((error && error.message) || error) }
              : item)))
          }
        } finally {
          setChatBusy(false)
          streamAbort.current = null
        }
      }, [draft, chatBusy, root, attached, activePath, selection, modelPayload, showToast, t])

      const stopChat = React.useCallback(() => {
        if (streamAbort.current) {
          try {
            streamAbort.current.abort()
          } catch {
            /* 忽略 */
          }
        }
      }, [])

      const handleSelection = React.useCallback(() => {
        const sel = window.getSelection()
        const text = sel ? String(sel.toString() || '') : ''
        if (!panelRef.current) return
        if (!text.trim()) {
          // 在代码区点一下空处（或折叠选择）就撤销「已选中」，避免旧片段被下一次提问悄悄带上。
          setSelection(null)
          return
        }
        const range = sel.rangeCount > 0 ? sel.getRangeAt(0) : null
        const findLine = (node) => {
          let element = node && node.nodeType === 3 ? node.parentElement : node
          while (element && element !== panelRef.current) {
            if (element.getAttribute && element.getAttribute('data-line')) return Number(element.getAttribute('data-line'))
            element = element.parentElement
          }
          return 0
        }
        const startLine = range ? findLine(range.startContainer) : 0
        const endLine = range ? findLine(range.endContainer) : 0
        if (!startLine && !endLine) return
        const low = startLine && endLine ? Math.min(startLine, endLine) : (startLine || endLine)
        const high = startLine && endLine ? Math.max(startLine, endLine) : (startLine || endLine)
        setSelection({ text, startLine: low, endLine: high, path: activePath })
      }, [activePath])

      // ---------------------------------------------------------- 视图零件

      const modelOptions = React.useMemo(() => {
        const models = defaults && Array.isArray(defaults.models) ? defaults.models : []
        return models.map(item => ({ value: item.provider + '/' + item.id, label: item.provider + ' · ' + item.name }))
      }, [defaults])

      const workspacePicks = React.useMemo(() => {
        const rows = defaults && Array.isArray(defaults.workspaces) ? defaults.workspaces : []
        return rows.filter(row => row && typeof row.path === 'string' && row.path).slice(0, 6)
      }, [defaults])

      const treeLimit = 900
      const codeFileCount = React.useMemo(
        () => (scan ? scan.files.filter(item => item.lang !== 'text').length : 0),
        [scan],
      )
      const hiddenTextCount = scan ? scan.files.length - codeFileCount : 0
      const folderCount = React.useMemo(() => {
        if (!scan) return 0
        const folders = new Set()
        for (const file of scan.files) {
          const segments = String(file.path).split('/')
          for (let i = 1; i < segments.length; i += 1) folders.add(segments.slice(0, i).join('/'))
        }
        return folders.size
      }, [scan])
      const langCounts = React.useMemo(() => {
        const counts = new Map()
        for (const item of (scan ? scan.files : [])) {
          if (item.lang === 'text') continue
          counts.set(item.lang, (counts.get(item.lang) || 0) + 1)
        }
        return Array.from(counts.entries()).sort((left, right) => right[1] - left[1]).slice(0, 8)
      }, [scan])
      const tree = React.useMemo(() => {
        const files = scan ? scan.files : []
        const visible = files.filter(item => (!codeOnly || item.lang !== 'text') && (!langFilter || item.lang === langFilter))
        const limited = filter ? visible.slice(0, 2000) : visible.slice(0, treeLimit)
        return buildTree(limited, filter)
      }, [scan, filter, codeOnly, langFilter])

      const treeTruncated = Boolean(scan && !filter && (codeOnly ? codeFileCount : scan.files.length) > treeLimit)

      const allFolderKeys = React.useMemo(() => {
        if (!scan) return []
        const keys = new Set()
        for (const file of scan.files) {
          const segments = String(file.path).split('/')
          for (let i = 1; i < segments.length; i += 1) {
            const path = segments.slice(0, i).join('/')
            keys.add((i === 1 ? 'module:' : 'dir:') + path)
          }
        }
        return Array.from(keys)
      }, [scan])

      // 源码分词只跟文件内容走：拖分隔条、流式回答都不会重新高亮整份文件。
      const codeView = React.useMemo(() => {
        if (!file || typeof file.text !== 'string') return null
        const lines = file.text.split(/\r?\n/)
        const shown = lines.slice(0, MAX_RENDER_LINES)
        return { lines, shown, tokens: highlight(shown, file.digest.lang) }
      }, [file])

      const toggleNode = (key) => {
        setCollapsed((previous) => {
          const next = new Set(previous)
          if (next.has(key)) next.delete(key)
          else next.add(key)
          return next
        })
      }

      const fileDigest = file && file.digest ? file.digest : null

      const renderToolbar = () => h('div', { className: 'cw-toolbar-wrap' },
        h('div', { className: 'cw-toolbar' },
          h('div', { className: 'cw-toolbar-left' },
            h('input', {
              className: 'cw-input cw-path',
              value: pathInput,
              placeholder: t('pathPlaceholder'),
              spellCheck: false,
              'aria-label': t('pathPlaceholder'),
              onChange: (event) => setPathInput(event.target.value),
              onKeyDown: (event) => {
                if (event.key === 'Enter') {
                  event.preventDefault()
                  openPath()
                }
              },
            }),
            h(Btn, { kind: 'primary', onClick: openPath, disabled: scanning }, t('open')),
            h(Btn, { onClick: pickDirectory, disabled: scanning, title: t('browse') }, t('browse'))),
          h('div', { className: 'cw-toolbar-right' },
            scanning ? h('span', { className: 'cw-inline-status' }, h(Spinner, { small: true }), t('scanning')) : null,
            scan
              ? h('label', {
                className: 'cw-check',
                title: t('hideTextHint'),
              },
              h('input', {
                type: 'checkbox',
                checked: codeOnly,
                onChange: (event) => setCodeOnly(event.target.checked),
              }),
              h('span', null, t('hideText') + (hiddenTextCount > 0 ? ' (' + hiddenTextCount + ')' : '')))
              : null,
            root ? h(Btn, { onClick: () => scanRoot(root, { keepSelection: true }), disabled: scanning, title: t('rescan') }, t('rescan')) : null,
            defaults && defaults.defaultDirectory && root !== defaults.defaultDirectory
              ? h(Btn, {
                onClick: () => {
                  setPathInput(defaults.defaultDirectory)
                  scanRoot(defaults.defaultDirectory).then(() => showToast(t('defaultFlip')))
                },
                title: defaults.defaultDirectory,
              }, t('useDefault'))
              : null,
            h(Btn, { onClick: runDiag, title: t('diagHint') }, t('diag')))),
        h('div', { className: 'cw-toolbar-meta' },
          scan
            ? t('files') + ' ' + scan.count + ' · ' + t('codeFiles') + ' ' + codeFileCount
              + ' · ' + t('folders') + ' ' + folderCount
            : t('scanEmpty'),
          scan && scan.count === 0 ? h('span', { className: 'cw-warn' }, ' · ' + t('noFilesHint')) : null,
          scan && langCounts.length > 0
            ? h('span', { className: 'cw-langchips' },
              h('button', {
                type: 'button',
                className: 'cw-langchip' + (langFilter ? '' : ' is-active'),
                onClick: () => setLangFilter(''),
              }, t('allLangs')),
              langCounts.map(([lang, count]) => h('button', {
                key: lang,
                type: 'button',
                className: 'cw-langchip' + (langFilter === lang ? ' is-active' : ''),
                title: lang,
                onClick: () => setLangFilter(previous => (previous === lang ? '' : lang)),
              }, languageName(lang) + ' ' + count)))
            : null,
          workspacePicks.length > 0
            ? h('span', { className: 'cw-langchips cw-recent' },
              h('span', { className: 'cw-recent-label' }, t('workspaces')),
              workspacePicks.map(row => h('button', {
                key: row.id || row.path,
                type: 'button',
                className: 'cw-langchip' + (row.path === root ? ' is-active' : ''),
                title: row.path,
                onClick: () => {
                  setPathInput(row.path)
                  void scanRoot(row.path)
                },
              }, row.title || shortPath(row.path))))
            : null,
          recentRoots.length > 0
            ? h('span', { className: 'cw-langchips cw-recent' },
              h('span', { className: 'cw-recent-label' }, t('recent')),
              recentRoots.map(recent => h('button', {
                key: recent,
                type: 'button',
                className: 'cw-langchip' + (recent === root ? ' is-active' : ''),
                title: recent,
                onClick: () => {
                  setPathInput(recent)
                  void scanRoot(recent)
                },
              }, shortPath(recent))))
            : null,
          defaults && defaults.version
            ? h('span', { className: 'cw-version', title: 'dsh-code-workbench ' + defaults.version }, 'v' + defaults.version)
            : null))

      const renderTree = () => h('div', { className: 'cw-tree' },
        h('div', { className: 'cw-tree-head' },
          h('div', { className: 'cw-tree-head-row' },
            h('input', {
              className: 'cw-input cw-filter',
              value: filter,
              placeholder: t('filter'),
              onChange: (event) => setFilter(event.target.value),
              'aria-label': t('filter'),
            }),
            scan && allFolderKeys.length > 0
              ? h('button', {
                type: 'button',
                className: 'cw-mini',
                title: t('expandAll'),
                onClick: () => setCollapsed(new Set()),
              }, '⊞')
              : null,
            scan && allFolderKeys.length > 0
              ? h('button', {
                type: 'button',
                className: 'cw-mini',
                title: t('collapseAll'),
                onClick: () => setCollapsed(new Set(allFolderKeys)),
              }, '⊟')
              : null)),
        h('div', { className: 'cw-tree-body' },
          scanError
            ? h('div', { className: 'cw-error-box' },
              scanError,
              h('div', { className: 'cw-help' }, t('attempted') + '：' + (pathInput || '—')))
            : null,
          !scan && !scanning && !scanError
            ? h('div', { className: 'cw-tree-empty' },
              h('div', { className: 'cw-empty-title' }, t('scanEmpty')),
              h('div', { className: 'cw-empty-hint' }, t('scanHint')),
              h(Btn, { kind: 'primary', onClick: openPath }, t('open')),
              h(Btn, { onClick: pickDirectory }, t('browse')),
              defaults && defaults.defaultDirectory
                ? h(Btn, {
                  onClick: () => scanRoot(defaults.defaultDirectory).then(() => showToast(t('defaultFlip'))),
                  title: defaults.defaultDirectory,
                }, t('useDefault'))
                : null,
              defaults && defaults.defaultDirectory
                ? h('div', { className: 'cw-help', title: defaults.defaultDirectory },
                  t('defaultDir') + '：' + defaults.defaultDirectory)
                : null)
            : null,
          treeTruncated
            ? h('div', { className: 'cw-help cw-tree-hint', title: String(treeLimit) }, t('treeLimited'))
            : null,
          scan && scan.truncated
            ? h('div', { className: 'cw-help cw-tree-hint' }, t('scanTruncated'))
            : null,
          scan && tree.length === 0
            ? h('div', { className: 'cw-tree-empty' },
              h('div', { className: 'cw-empty-title' }, scan.count === 0 ? t('emptyScan') : t('noCodeFiles')),
              h('div', { className: 'cw-empty-hint' }, scan.count === 0 ? t('emptyScanHint') : t('noCodeFilesHint')),
              scan.count > 0 && codeOnly && hiddenTextCount > 0
                ? h(Btn, { kind: 'primary', onClick: () => setCodeOnly(false) }, t('showTextFiles') + ' (' + hiddenTextCount + ')')
                : null,
              langFilter ? h(Btn, { onClick: () => setLangFilter('') }, t('clearFilters')) : null,
              root ? h(Btn, { onClick: () => scanRoot(root, { keepSelection: true }) }, t('rescan')) : null)
            : null,
          scan && tree.length > 0
            ? h('div', { className: 'cw-tree-root' },
              h('div', { className: 'cw-node-row cw-tree-root-row', title: root },
                h('button', {
                  type: 'button',
                  className: 'cw-caret cw-caret-btn',
                  'aria-expanded': !rootCollapsed,
                  'aria-label': (rootCollapsed ? t('expand') : t('collapse')) + ' ' + (scan.name || root),
                  onClick: () => setRootCollapsed(value => !value),
                }, rootCollapsed ? '▸' : '▾'),
                h('span', { className: 'cw-tree-root-name' }, scan.name || root),
                h('span', { className: 'cw-node-count' }, scan.count + ' ' + t('files')),
                h('button', {
                  type: 'button',
                  className: 'cw-module-explain',
                  onClick: () => explainRepo(false),
                }, t('explainRepo'))),
              rootCollapsed ? null : h('div', { className: 'cw-tree-children' }, tree.map(node => renderTreeNode(node, 1))))
            : null))

      const renderTreeNode = (node, depth) => {
        const level = depth || 0
        if (node.kind === 'module' || node.kind === 'dir') {
          const isModule = node.kind === 'module'
          const folderPath = node.path || ''
          const key = (isModule ? 'module:' : 'dir:') + (folderPath || node.name)
          const isCollapsed = collapsed.has(key)
          const label = isModule && node.name === '(root)' ? t('module') + ' (root)' : node.name
          const selectFolder = () => {
            setActiveModule(folderPath || '(root)')
            setActivePath('')
            setFile(null)
            setSelection(null)
            setExplain(null)
            setTab('explain')
          }
          return h('div', { key, className: 'cw-node ' + (isModule ? 'cw-node-module' : 'cw-node-dir') },
            h('div', {
              className: 'cw-node-row ' + (isModule ? 'cw-module-row' : 'cw-node-row-toggle'),
              style: { paddingLeft: 8 + level * 12 + 'px' },
              title: folderPath || label,
            },
            h('button', {
              type: 'button',
              className: 'cw-caret cw-caret-btn',
              'aria-expanded': !isCollapsed,
              'aria-label': (isCollapsed ? t('expand') : t('collapse')) + ' ' + label,
              onClick: () => toggleNode(key),
            }, isCollapsed ? '▸' : '▾'),
            h('button', {
              type: 'button',
              className: 'cw-node-name cw-node-name-btn',
              onClick: selectFolder,
            }, label),
            h('span', { className: 'cw-node-count' }, node.count + ' ' + t('fileCount')),
            h('button', {
              type: 'button',
              className: 'cw-module-explain',
              onClick: () => explainModule(folderPath || '(root)'),
            }, t('explainFolder'))),
            isCollapsed ? null : node.children.map(child => renderTreeNode(child, level + 1)))
        }
        const active = node.path === activePath
        return h('div', {
          key: 'f:' + node.path,
          className: 'cw-node cw-node-file' + (active ? ' is-active' : ''),
          'data-path': node.path,
          style: { paddingLeft: 8 + level * 12 + 'px' },
          title: node.path,
          onClick: () => openFile(node.path),
          role: 'button',
          tabIndex: 0,
          onKeyDown: (event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              openFile(node.path)
            }
          },
        },
        h('span', { className: 'cw-file-lang' }, node.lang),
        h('span', { className: 'cw-node-name' }, node.name))
      }

      const renderSelectionBar = () => {
        if (!selection || !selection.text) return null
        const range = selection.endLine && selection.endLine !== selection.startLine
          ? selection.startLine + '–' + selection.endLine
          : String(selection.startLine)
        return h('div', { className: 'cw-selection-bar' },
          h('span', { className: 'cw-selection-text' },
            t('selectionTitle') + ' ' + range + ' ' + t('lines') + ' · ' + selection.text.length),
          h(Btn, {
            onClick: () => {
              setSelection(null)
              const current = window.getSelection()
              if (current) current.removeAllRanges()
            },
          }, t('clearSelection')),
          h(Btn, {
            kind: 'primary',
            onClick: () => {
              // 只把选中片段挂成上下文并预填一个可编辑的问题，不替用户发问、也不清空已有草稿。
              setDraft(previous => (previous.trim() ? previous : t('askSelectionHint')))
              window.setTimeout(() => {
                if (draftRef.current) {
                  draftRef.current.focus()
                  const end = draftRef.current.value.length
                  try {
                    draftRef.current.setSelectionRange(end, end)
                  } catch {
                    /* 旧浏览器忽略 */
                  }
                }
              }, 0)
            },
          }, t('askSelection')))
      }

      const renderCode = () => {
        if (fileLoading) {
          return h('div', { className: 'cw-center' }, h(Spinner, null), h('div', { className: 'cw-muted' }, t('generating')))
        }
        if (fileError) return h('div', { className: 'cw-error-box' }, fileError)
        if (!file) {
          return h('div', { className: 'cw-center cw-empty-state' },
            h('div', { className: 'cw-empty-title' }, t('pickFile')),
            h('div', { className: 'cw-empty-hint' }, t('pickFileHint')))
        }
        const lines = codeView ? codeView.lines : []
        const shown = codeView ? codeView.shown : []
        const tokens = codeView ? codeView.tokens : []
        const rows = shown.map((line, lineIndex) => {
          const lineTokens = tokens[lineIndex] || []
          const content = lineTokens.length > 0
            ? lineTokens.map((token, tokenIndex) => h('span', { key: tokenIndex, className: token.cls }, token.text))
            : '\u00a0'
          return h('div', { key: lineIndex, className: 'cw-line', 'data-line': lineIndex + 1 },
            h('span', { className: 'cw-ln' }, String(lineIndex + 1)),
            h('code', { className: 'cw-line-code' }, content))
        })
        const truncatedNotice = lines.length > MAX_RENDER_LINES
          ? h('div', { className: 'cw-notice' }, t('truncatedLines') + ' ' + MAX_RENDER_LINES + ' / ' + lines.length + ' ' + t('lines'))
          : null
        return h('div', { className: 'cw-code-wrap' },
          renderSelectionBar(),
          h('div', { className: 'cw-code-body' },
            h('div', { className: 'cw-code-scroll', onMouseUp: handleSelection, onKeyUp: handleSelection },
              h('div', { className: 'cw-code' }, rows))),
          truncatedNotice)
      }

      const renderDigest = () => {
        if (!fileDigest) return null
        return h('div', { className: 'cw-digest' + (digestOpen ? ' is-open' : '') },
          h('button', {
            type: 'button',
            className: 'cw-digest-head',
            'aria-expanded': digestOpen,
            onClick: () => setDigestOpen(value => !value),
          },
          h('span', { className: 'cw-caret' }, digestOpen ? '▾' : '▸'),
          h('span', { className: 'cw-digest-title' }, t('staticDigest')),
          h('span', { className: 'cw-chip' }, fileDigest.langLabel),
          h('span', { className: 'cw-chip' }, fileDigest.lines + ' ' + t('lines')),
          h('span', { className: 'cw-chip' }, t('outline') + ' ' + fileDigest.symbols.length)),
          digestOpen ? h('div', { className: 'cw-digest-body' },
          h('div', { className: 'cw-digest-block' },
            h('div', { className: 'cw-digest-label' }, t('doc')),
            h('div', { className: 'cw-digest-text' }, fileDigest.doc || t('noDoc'))),
          h('div', { className: 'cw-digest-block' },
            h('div', { className: 'cw-digest-label' }, t('imports')),
            fileDigest.imports.length > 0
              ? h('div', { className: 'cw-chip-wrap' }, fileDigest.imports.map((item, index) => h('span', { key: index, className: 'cw-chip cw-chip-mono' }, item)))
              : h('div', { className: 'cw-digest-text cw-muted' }, t('noImports'))),
          h('div', { className: 'cw-digest-block' },
            h('div', { className: 'cw-digest-label' }, t('symbols')),
            fileDigest.symbols.length > 0
              ? h('div', { className: 'cw-symbols' }, fileDigest.symbols.slice(0, 40).map((symbol, index) => h('div', { key: index, className: 'cw-symbol-row' },
                h('span', { className: 'cw-symbol-kind' }, symbol.kind),
                h('span', { className: 'cw-symbol-name' }, symbol.name),
                h('span', { className: 'cw-symbol-line' }, ':' + symbol.line))))
              : h('div', { className: 'cw-digest-text cw-muted' }, t('noSymbols'))),
          h('div', { className: 'cw-help' }, t('staticNote'))) : null)
      }

      const renderModuleOverview = () => {
        if (!activeModule || !scan) return null
        const folder = activeModule === '(root)' ? '' : String(activeModule).replace(/\/+$/, '')
        // 递归口径：这个文件夹以及它所有子文件夹里的文件都算在内。
        const files = scan.files.filter(item => (folder === ''
          ? !item.path.includes('/')
          : item.path === folder || item.path.startsWith(folder + '/')))
        const subfolders = new Set()
        for (const item of files) {
          const segments = item.path.split('/')
          for (let i = 1; i < segments.length - 1; i += 1) subfolders.add(segments.slice(0, i + 1).join('/'))
        }
        const totalBytes = files.reduce((sum, item) => sum + item.size, 0)
        return h('div', { className: 'cw-explain cw-module-view' },
          h('div', { className: 'cw-explain-head' },
            h('span', { className: 'cw-explain-state' },
              t('currentModule') + '：' + (activeModule === '(root)' ? '(root)' : activeModule) + ' · '
              + files.length + ' ' + t('fileCount') + ' · ' + subfolders.size + ' ' + t('subfolders') + ' · ' + formatBytes(totalBytes)),
            h(Btn, { kind: 'primary', onClick: () => explainModule(activeModule) }, t('explainFolder'))),
          h('div', { className: 'cw-module-files' },
            files.slice(0, 120).map(item => h('button', {
              key: item.path,
              type: 'button',
              className: 'cw-module-file',
              title: item.path,
              onClick: () => openFile(item.path),
            },
            h('span', { className: 'cw-module-file-lang' }, item.lang),
            h('span', { className: 'cw-module-file-path' }, item.path),
            h('span', { className: 'cw-module-file-size' }, formatBytes(item.size))))),
          h('div', { className: 'cw-help' }, t('staticNote')))
      }

      const streamPanel = (state, onRetry) => {
        const status = state ? state.status : ''
        const text = state ? state.text : ''
        const scopeLabel = !state
          ? ''
          : state.scope === 'module'
            ? t('explainScopeModule') + ' · ' + (state.module || '')
            : state.scope === 'file'
              ? t('explainScopeFile') + ' · ' + (state.path || '')
              : t('explainScopeRepo')
        const statusLabel = status === 'streaming'
          ? t('generating')
          : status === 'error'
            ? t('statusError')
            : status === 'stopped'
              ? t('statusStopped')
              : ''
        return h('div', { className: 'cw-explain' },
          h('div', { className: 'cw-explain-head' },
            h('span', { className: 'cw-explain-state' },
              status === 'streaming' ? h(Spinner, { small: true }) : null,
              scopeLabel ? h('span', { className: 'cw-explain-scope', title: scopeLabel }, scopeLabel) : null,
              state && state.cached ? h('span', { className: 'cw-chip' }, t('cachedBadge')) : null,
              statusLabel ? h('span', { className: 'cw-explain-statuslabel' }, statusLabel) : null),
            status === 'streaming'
              ? h(Btn, { onClick: onRetry.stop }, t('stop'))
              : h('span', { className: 'cw-explain-actions' },
                onRetry.diag ? h(Btn, { onClick: onRetry.diag, title: t('diagHint') }, t('diag')) : null,
                h(Btn, { onClick: onRetry.retry }, status === 'done' ? t('regenerate') : t('retry')))),
          state && state.notice ? h('div', { className: 'cw-notice-inline' }, state.notice) : null,
          status === 'error' ? h('div', { className: 'cw-error-box' }, state.error) : null,
          text
            ? h(Markdown, { text, t, prefix: 'explain' })
            : (status === 'streaming' ? null : h('div', { className: 'cw-muted cw-explain-empty' }, t('explainHint'))))
      }

      const renderDetail = () => {
        const showFileTabs = Boolean(activePath)
        // 没有选中文件时「源码」没有内容可显示：把激活态归到「模块解析」，避免三个 tab 都没有选中态。
        const activeTab = tab === 'code' && !activePath ? 'explain' : tab
        return h('div', { className: 'cw-detail' },
          h('div', { className: 'cw-detail-head' },
            h('div', { className: 'cw-tabs', role: 'tablist' },
              showFileTabs
                ? h('button', {
                  type: 'button',
                  role: 'tab',
                  'aria-selected': activeTab === 'code',
                  className: 'cw-tab' + (activeTab === 'code' ? ' is-active' : ''),
                  onClick: () => setTab('code'),
                }, t('code'))
                : null,
              h('button', {
                type: 'button',
                role: 'tab',
                'aria-selected': activeTab === 'explain',
                className: 'cw-tab' + (activeTab === 'explain' ? ' is-active' : ''),
                onClick: () => setTab('explain'),
              }, t('explain')),
              h('button', {
                type: 'button',
                role: 'tab',
                'aria-selected': activeTab === 'map',
                className: 'cw-tab' + (activeTab === 'map' ? ' is-active' : ''),
                onClick: () => setTab('map'),
              }, t('map'))),
            h('div', { className: 'cw-detail-actions' },
              activePath
                ? h(Btn, { onClick: () => explainFile(activePath), title: t('explainFile') }, t('explainFile'))
                : null,
              activeModule
                ? h(Btn, { onClick: () => explainModule(activeModule), title: t('explainModule') }, t('explainModule'))
                : null,
              h(Btn, { onClick: () => explainRepo(false), title: t('explainRepo') }, t('explainRepo')))),
          h('div', { className: 'cw-detail-body' },
            activeTab === 'code' ? renderCode()
              : activeTab === 'explain'
                ? (explain ? streamPanel(explain, {
                  stop: () => {
                    if (explanationAbort.current) explanationAbort.current.abort()
                  },
                  retry: () => {
                    if (explain.scope === 'module') explainModule(explain.module)
                    else explainFile(explain.path, { force: true })
                  },
                  diag: runDiag,
                }) : activeModule ? renderModuleOverview()
                  : h('div', { className: 'cw-center cw-empty-state' },
                    h('div', { className: 'cw-empty-hint' }, activePath ? t('explainHint') : t('explainHintNoFile')),
                    activePath
                      ? h(Btn, { kind: 'primary', onClick: () => explainFile(activePath) }, t('explainFile'))
                      : null,
                    h(Btn, { onClick: () => explainRepo(false) }, t('explainRepo'))))
                : activeTab === 'map'
                  ? (mapState
                    ? streamPanel(mapState, { stop: () => { if (mapAbort.current) mapAbort.current.abort() }, retry: () => explainRepo(true), diag: runDiag })
                    : h('div', { className: 'cw-center cw-empty-state' },
                      h('div', { className: 'cw-empty-title' }, t('mapTitle')),
                      h('div', { className: 'cw-empty-hint' }, t('mapHint')),
                      h(Btn, { kind: 'primary', onClick: () => explainRepo(false) }, t('explainRepo'))))
                  : null,
            activeTab === 'code' && fileDigest ? renderDigest() : null))
      }

      const mentionCandidates = React.useMemo(() => {
        if (!mention || !scan) return []
        const query = String(mention.query || '').toLowerCase()
        const files = scan.files.filter(item => !query || item.path.toLowerCase().includes(query))
        return files.slice(0, 8)
      }, [mention, scan])

      const onDraftChange = (event) => {
        const value = event.target.value
        setDraft(value)
        const caret = event.target.selectionStart || value.length
        const before = value.slice(0, caret)
        const match = /@([^\s@]*)$/.exec(before)
        if (match) setMention({ query: match[1], start: caret - match[0].length, end: caret })
        else setMention(null)
      }

      const pickMention = (item) => {
        if (!mention) return
        const next = draft.slice(0, mention.start) + draft.slice(mention.end)
        setDraft(next)
        setMention(null)
        setAttached(previous => (previous.includes(item.path) || previous.length >= MAX_ATTACH ? previous : [...previous, item.path]))
        if (draftRef.current) draftRef.current.focus()
      }

      const renderChat = () => h('div', { className: 'cw-chat' },
        h('div', { className: 'cw-chat-head' },
          h('div', { className: 'cw-chat-title' },
            h('span', { className: 'cw-chat-name' }, t('askTitle')),
            h('span', { className: 'cw-chat-sub' }, t('askSubtitle'))),
          h('div', { className: 'cw-chat-head-actions' },
            (defaults ? defaults.llm !== false : true)
              ? h('select', {
                className: 'cw-select',
                value: model,
                title: t('modelLabel'),
                'aria-label': t('modelLabel'),
                onChange: (event) => {
                  setModel(event.target.value)
                  writeStore('model', event.target.value)
                },
              }, [
                h('option', { key: '__follow', value: '' }, t('followDefault')
                  + (defaults && defaults.defaultModel ? '：' + defaults.defaultModel.provider + '/' + defaults.defaultModel.model : '')),
                modelOptions.some(option => option.value === model)
                  ? null
                  : (model ? h('option', { key: '__stale', value: model }, model + '（' + t('unavailable') + '）') : null),
                ...modelOptions.map(option => h('option', { key: option.value, value: option.value }, option.label)),
              ])
              : h('span', { className: 'cw-muted cw-small' }, defaults && defaults.llm === false ? t('noModel') : ''),
            messages.length > 0
              ? h(Btn, {
                onClick: () => {
                  setMessages([])
                  if (chatKey) removeStore(chatKey)
                },
              }, t('clear'))
              : null)),
        h('div', {
          className: 'cw-chat-list',
          ref: chatScrollRef,
          onScroll: () => {
            const node = chatScrollRef.current
            if (!node) return
            stickToBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 80
          },
        },
          messages.length === 0
            ? h('div', { className: 'cw-chat-empty' },
              h('div', { className: 'cw-empty-title' }, t('emptyChat')),
              h('div', { className: 'cw-empty-hint' }, t('emptyChatHint')),
              h('div', { className: 'cw-suggestions' },
                (DICT[locale] || DICT.en).suggestions.map((text, index) => h('button', {
                  key: index,
                  type: 'button',
                  className: 'cw-suggestion',
                  disabled: !root,
                  title: !root ? t('needRoot') : undefined,
                  onClick: () => sendQuestion(text),
                }, text))))
            : messages.map((message, index) => h('div', {
              key: message.id || index,
              className: 'cw-msg cw-msg-' + (message.role === 'assistant' ? 'assistant' : 'user'),
            },
            h('div', { className: 'cw-msg-meta' },
              h('span', { className: 'cw-msg-role' }, message.role === 'assistant' ? 'AI' : (locale === 'zh' ? '我' : 'You')),
              message.files && message.files.length > 0
                ? h('span', { className: 'cw-msg-files' }, message.files.join(' · '))
                : null,
              message.error ? h('span', { className: 'cw-msg-error' }, message.error) : null,
              message.stopped ? h('span', { className: 'cw-msg-muted' }, t('stop')) : null,
              message.error
                ? h('button', {
                  type: 'button',
                  className: 'cw-mini',
                  onClick: () => {
                    const previous = messages.slice(0, index).reverse().find(item => item.role === 'user')
                    if (!previous || !previous.text) return
                    // 重试同一问：移除失败的这一问一答，再重新发送，避免对话里堆重复的提问。
                    setMessages(current => current.filter(item => item.id !== previous.id && item.id !== message.id))
                    sendQuestion(previous.text)
                  },
                }, t('retry'))
                : null),
            message.notice ? h('div', { className: 'cw-notice-inline' }, message.notice) : null,
            h('div', { className: 'cw-msg-body' },
              message.role === 'assistant'
                ? (message.text
                  ? h(Markdown, { text: message.text, t, prefix: 'msg' + index })
                  : (message.streaming ? h('div', { className: 'cw-typing' }, h(Spinner, { small: true }), t('thinking')) : null))
                : h('div', { className: 'cw-user-text' }, message.text))))),
        h('div', { className: 'cw-composer' },
          h('div', { className: 'cw-context-row' },
            h('span', { className: 'cw-context-label' }, t('context')),
            h('span', { className: 'cw-chip cw-chip-active' }, t('ctxRepo')),
            activePath ? h('span', { className: 'cw-chip' }, t('ctxFile') + '：' + shortPath(activePath)) : null,
            selection && selection.text ? h('span', { className: 'cw-chip' }, t('ctxSelection') + ' ' + selection.startLine + '-' + selection.endLine) : null,
            attached.map(path => h('span', { key: path, className: 'cw-chip cw-chip-attach', title: path },
              path,
              h('button', {
                type: 'button',
                className: 'cw-chip-x',
                'aria-label': t('remove'),
                onClick: () => setAttached(previous => previous.filter(item => item !== path)),
              }, '×')))),
          mention && mentionCandidates.length > 0
            ? h('div', { className: 'cw-mention', role: 'listbox', id: 'cw-mention-list' },
              h('div', { className: 'cw-mention-title' }, t('mentionTitle')),
              mentionCandidates.map(item => h('button', {
                key: item.path,
                type: 'button',
                role: 'option',
                'aria-selected': false,
                className: 'cw-mention-item',
                onClick: () => pickMention(item),
              }, item.path)))
            : (mention ? h('div', { className: 'cw-mention', role: 'listbox', id: 'cw-mention-list' }, h('div', { className: 'cw-mention-title' }, t('mentionEmpty'))) : null),
          h('div', { className: 'cw-input-wrap' },
            h('textarea', {
              ref: draftRef,
              className: 'cw-textarea',
              value: draft,
              rows: 3,
              placeholder: t('askPlaceholder'),
              'aria-label': t('askTitle'),
              'aria-autocomplete': 'list',
              'aria-controls': 'cw-mention-list',
              'aria-expanded': Boolean(mention),
              onChange: onDraftChange,
              onKeyDown: (event) => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault()
                  if (!chatBusy) sendQuestion()
                }
              },
            }),
            h('div', { className: 'cw-composer-actions' },
              h('span', { className: 'cw-hint' }, t('tabHint')),
              chatBusy
                ? h(Btn, { kind: 'danger', onClick: stopChat }, t('stop'))
                : h(Btn, { kind: 'primary', onClick: () => sendQuestion(), disabled: !draft.trim() }, t('send'))))))

      // ---------------------------------------------------------- 布局

      const diagOverlay = diag
        ? h('div', { className: 'cw-diag', role: 'dialog', 'aria-label': t('diag') },
          h('div', { className: 'cw-diag-head' },
            h('span', { className: 'cw-diag-title' }, t('diag')),
            h(Btn, { onClick: () => setDiag(null) }, t('close'))),
          diag.loading
            ? h('div', { className: 'cw-center' }, h(Spinner, null), h('div', { className: 'cw-muted' }, t('diagRunning')))
            : diag.error
              ? h('div', { className: 'cw-error-box' }, diag.error)
              : h('pre', { className: 'cw-diag-pre' }, JSON.stringify(diag.report, null, 2)))
        : null

      return h('div', { className: 'cw-root-panel', ref: panelRef },
        h('style', null, PANEL_CSS),
        toast ? h('div', { className: 'cw-toast', role: 'status' }, toast) : null,
        h('div', { className: 'cw-frame' },
          h('div', {
            className: 'cw-pane cw-pane-left',
            style: split > 0 ? { flex: '0 0 ' + split + 'px' } : undefined,
          },
          renderToolbar(),
          h('div', { className: 'cw-left-body' },
            renderTree(),
            renderDetail())),
          h('div', {
            className: 'cw-divider',
            role: 'separator',
            'aria-orientation': 'vertical',
            'aria-label': t('resizeSplit'),
            'aria-valuemin': MIN_LEFT,
            'aria-valuemax': 2000,
            'aria-valuenow': split > 0 ? split : undefined,
            tabIndex: 0,
            onPointerDown: (event) => {
              event.preventDefault()
              const frame = panelRef.current
              if (!frame) return
              const rect = frame.getBoundingClientRect()
              const handle = event.currentTarget
              const move = (moveEvent) => {
                const next = Math.min(Math.max(moveEvent.clientX - rect.left, MIN_LEFT), Math.max(MIN_LEFT, rect.width - MIN_RIGHT))
                setSplit(Math.round(next))
              }
              // 指针被系统取消、拖到窗口外松手、拖动中失焦都要收尾，否则监听会一直留着。
              const finish = () => {
                window.removeEventListener('pointermove', move)
                window.removeEventListener('pointerup', finish)
                window.removeEventListener('pointercancel', finish)
                window.removeEventListener('blur', finish)
                try {
                  handle.releasePointerCapture(event.pointerId)
                } catch {
                  /* 没有捕获时忽略 */
                }
              }
              try {
                handle.setPointerCapture(event.pointerId)
              } catch {
                /* 旧浏览器忽略 */
              }
              window.addEventListener('pointermove', move)
              window.addEventListener('pointerup', finish)
              window.addEventListener('pointercancel', finish)
              window.addEventListener('blur', finish)
            },
            onKeyDown: (event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              const frame = panelRef.current
              const width = frame ? frame.getBoundingClientRect().width : 1000
              const current = split > 0 ? split : Math.round(width * 0.52)
              const delta = event.key === 'ArrowLeft' ? -40 : 40
              setSplit(Math.min(Math.max(current + delta, MIN_LEFT), Math.max(MIN_LEFT, width - MIN_RIGHT)))
            },
          },
          h('div', { className: 'cw-divider-grip' })),
          h('div', { className: 'cw-pane cw-pane-right' }, renderChat()),
          diagOverlay))
    }

    function shortPath(path) {
      const text = String(path || '')
      const parts = text.split(/[\\/]/).filter(Boolean)
      return parts.length > 2 ? '…/' + parts.slice(-2).join('/') : text
    }

    function moduleOfPath(path) {
      const segments = String(path || '').split('/').filter(Boolean)
      return segments.length > 1 ? segments[0] : '(root)'
    }

    function formatBytes(bytes) {
      const value = Number(bytes) || 0
      if (value < 1024) return value + ' B'
      if (value < 1024 * 1024) return (value / 1024).toFixed(1) + ' KB'
      return (value / 1024 / 1024).toFixed(1) + ' MB'
    }

    /** 目录打开后默认展示哪个文件：优先入口式命名（app/main/run/gui…），其次较大且非快照副本的代码文件。 */
    function chooseEntryFile(files) {
      if (!Array.isArray(files) || files.length === 0) return null
      const score = (file) => {
        const base = String(file.path || '').split('/').pop().toLowerCase()
        let value = 0
        if (/(app|gui|designer|window)/.test(base)) value += 80
        else if (/(main|index|start|run|cli|server|config|plan|demo)/.test(base)) value += 50
        if (/\.(m|py|js|ts|java|cpp|c)$/i.test(base)) value += 20
        if (/(code_snapshot|snapshot|backup|old)/i.test(file.path)) value -= 20
        value += Math.min(50, Math.round((Number(file.size) || 0) / 4096))
        return value
      }
      return files.slice().sort((left, right) => score(right) - score(left))[0]
    }

    /** 把扁平文件表折成「模块 → 目录/文件」的树。 */
    function buildTree(files, filter) {
      const query = String(filter || '').trim().toLowerCase()
      const filtered = query
        ? files.filter(item => item.path.toLowerCase().includes(query))
        : files
      // 真正的递归目录树：每一层子文件夹都是独立节点，选中一个根目录就能一直往下展开、讲解。
      const root = { name: '', path: '', dirs: new Map(), files: [] }
      for (const file of filtered) {
        const segments = String(file.path).split('/')
        let node = root
        for (let i = 0; i < segments.length - 1; i += 1) {
          const name = segments[i]
          if (!node.dirs.has(name)) {
            node.dirs.set(name, { name, path: segments.slice(0, i + 1).join('/'), dirs: new Map(), files: [] })
          }
          node = node.dirs.get(name)
        }
        node.files.push({ kind: 'file', path: file.path, name: segments[segments.length - 1], lang: file.lang })
      }
      const convert = (node) => {
        const dirs = Array.from(node.dirs.values())
          .sort((left, right) => left.name.localeCompare(right.name))
          .map(convert)
        const files = node.files.slice().sort((left, right) => left.name.localeCompare(right.name))
        const count = files.length + dirs.reduce((sum, dir) => sum + dir.count, 0)
        return { kind: 'dir', name: node.name, path: node.path, count, children: [...dirs, ...files] }
      }
      const top = convert(root)
      const out = []
      const rootFiles = top.children.filter(child => child.kind === 'file')
      if (rootFiles.length > 0) {
        out.push({ kind: 'module', name: '(root)', path: '', count: rootFiles.length, children: rootFiles })
      }
      for (const dir of top.children.filter(child => child.kind === 'dir')) {
        out.push({ kind: 'module', name: dir.name, path: dir.path, count: dir.count, children: dir.children })
      }
      return out
    }

    function buildCss() {
      return `
.cw-root-panel{display:flex;position:relative;width:100%;height:100%;min-width:0;min-height:0;background:var(--dsw-alias-bg-base,#101214);color:var(--dsw-alias-label-primary,#e6e8eb);font-size:13px;line-height:1.55}
.cw-frame{display:flex;flex:1;min-width:0;min-height:0;height:100%}
.cw-pane{display:flex;flex-direction:column;min-width:0;min-height:0;height:100%}
.cw-pane-left{flex:1 1 52%;border-right:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))}
.cw-pane-right{flex:1 1 48%}
.cw-divider{flex:0 0 7px;cursor:col-resize;display:flex;align-items:center;justify-content:center;background:transparent;position:relative;z-index:2}
.cw-divider:hover .cw-divider-grip,.cw-divider:focus-visible .cw-divider-grip{background:var(--dsw-alias-brand-primary,#3d6fb4);opacity:.7;width:3px}
.cw-divider-grip{width:1px;height:44px;border-radius:2px;background:var(--dsw-alias-border-l2,rgba(128,128,128,.35));transition:background .12s,width .12s,opacity .12s}
.cw-divider:focus-visible{outline:none}
.cw-toolbar-wrap{display:flex;flex-direction:column;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05))}
.cw-toolbar{display:flex;align-items:center;gap:6px;padding:6px 8px 2px;flex-wrap:wrap;min-height:36px;background:transparent}
.cw-toolbar-left{display:flex;align-items:center;gap:8px;min-width:0;flex:1}
.cw-toolbar-right{display:flex;align-items:center;gap:6px;flex:none}
.cw-path{flex:1;min-width:200px}
.cw-toolbar-meta{display:flex;align-items:center;gap:4px;padding:0 10px 6px;font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);flex-wrap:wrap}
.cw-check{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:pointer;white-space:nowrap;user-select:none}
.cw-check input{accent-color:var(--dsw-alias-brand-primary,#3d6fb4);margin:0}
.cw-warn{color:var(--dsw-alias-state-warn-primary,#c08a2e)}
.cw-langchips{display:inline-flex;align-items:center;gap:4px;flex-wrap:wrap;margin-left:6px}
.cw-langchip{font:inherit;font-size:10.5px;padding:1px 7px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:pointer;white-space:nowrap}
.cw-langchip:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-langchip.is-active{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 14%,transparent);color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-langchip:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-recent-label{font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);opacity:.85}
.cw-recent{margin-left:0}
.cw-version{margin-left:auto;font-size:10px;color:var(--dsw-alias-label-secondary,#9aa0a6);opacity:.7;font-variant-numeric:tabular-nums}
.cw-diag{position:absolute;z-index:60;left:24px;right:24px;top:56px;bottom:24px;display:flex;flex-direction:column;gap:6px;padding:12px 14px;border-radius:12px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.36));background:var(--dsw-alias-bg-overlay,#1c1f24);box-shadow:0 16px 48px rgba(0,0,0,.35);min-height:0}
.cw-diag-head{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cw-diag-title{font-size:13px;font-weight:600}
.cw-diag-pre{flex:1;min-height:0;overflow:auto;margin:0;padding:8px 10px;border-radius:8px;background:var(--dsw-alias-bg-base,#0f1113);border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.2));font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px;line-height:1.5;white-space:pre-wrap;word-break:break-word;color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-root{font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:46ch}
.cw-stat{font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);white-space:nowrap}
.cw-inline-status{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-btn{font:inherit;font-size:12.5px;line-height:1.3;padding:4px 9px;border-radius:7px;cursor:pointer;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:inherit;white-space:nowrap;transition:background .12s,border-color .12s}
.cw-btn:hover:not(:disabled){background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14))}
.cw-btn:disabled{opacity:.5;cursor:not-allowed}
.cw-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-btn-primary{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 14%,transparent);font-weight:500}
.cw-btn-danger{border-color:color-mix(in srgb,var(--dsw-alias-state-error-primary,#c0392b) 50%,transparent);color:var(--dsw-alias-state-error-primary,#c0392b)}
.cw-left-body{display:flex;flex:1;min-height:0;min-width:0}
.cw-tree{display:flex;flex-direction:column;flex:0 0 246px;min-width:0;border-right:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.03))}
.cw-tree-head{padding:7px 8px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.cw-tree-head-row{display:flex;align-items:center;gap:4px}
.cw-tree-head-row .cw-filter{flex:1;min-width:0}
.cw-input{width:100%;box-sizing:border-box;font:inherit;font-size:12px;padding:4px 8px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.26));background:var(--dsw-alias-bg-base,transparent);color:inherit}
.cw-input:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:0}
.cw-tree-body{flex:1;overflow:auto;padding:4px 0 10px;min-height:0}
.cw-tree-empty{padding:14px 12px;display:flex;flex-direction:column;gap:6px}
.cw-node-row{display:flex;align-items:center;gap:6px;padding:3px 10px 3px 8px;min-height:24px;box-sizing:border-box}
.cw-node-row-toggle{cursor:pointer;border-radius:4px;margin:0 4px}
.cw-tree-root-row{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.10));border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));margin:0 0 2px;padding-right:6px}
.cw-tree-root-name{font-weight:600;font-size:12.5px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.cw-node-row:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.1))}
.cw-node-module>.cw-module-row{border-radius:4px;margin:2px 4px;padding-right:6px}
.cw-node-name{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12.5px}
.cw-node-module>.cw-module-row .cw-node-name{font-weight:600;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);text-transform:none;letter-spacing:.02em}
.cw-caret{font-size:9px;opacity:.55;width:8px;flex:none}
.cw-caret-btn{font:inherit;font-size:9px;line-height:1;border:none;background:transparent;color:inherit;cursor:pointer;padding:1px 2px;border-radius:3px;width:12px;flex:none;text-align:center}
.cw-node-name-btn{font:inherit;border:none;background:transparent;color:inherit;padding:0;cursor:pointer;text-align:left;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cw-node-name-btn:hover{color:var(--dsw-alias-brand-primary,#4b8bf5)}
.cw-node-name-btn:focus-visible,.cw-module-explain:focus-visible,.cw-chip-x:focus-visible,.cw-mini:focus-visible,.cw-mention-item:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-caret-btn:hover{opacity:1;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.18))}
.cw-caret-btn:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:0}
.cw-tree-hint{padding:4px 12px 8px;font-size:11px}
.cw-node-count{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);margin-left:auto;padding-left:6px;flex:none}
.cw-module-explain{margin-left:4px;flex:none;font:inherit;font-size:11px;padding:1px 6px;border-radius:5px;border:1px solid transparent;background:transparent;color:var(--dsw-alias-brand-primary,#3d6fb4);cursor:pointer}
.cw-module-explain:hover{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 40%,transparent);background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 10%,transparent)}
.cw-node-file{cursor:pointer;display:flex;align-items:center;gap:6px;padding:3px 10px 3px 8px;min-height:23px;box-sizing:border-box;border-radius:4px;margin:0 4px;font-size:12.5px}
.cw-node-file:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}
.cw-node-file.is-active{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 16%,transparent);color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-node-file:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:-2px}
.cw-file-lang{font-size:9.5px;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#9aa0a6);flex:none;width:22px;opacity:.8}
.cw-detail{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0}
.cw-detail-head{display:flex;align-items:center;gap:8px;padding:6px 10px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));min-height:38px}
.cw-tabs{display:flex;gap:2px;flex:1;min-width:0}
.cw-tab{font:inherit;font-size:12.5px;padding:4px 10px;border-radius:6px;cursor:pointer;border:1px solid transparent;background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-tab:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.12))}
.cw-tab.is-active{color:var(--dsw-alias-label-primary,#e6e8eb);background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.16));border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.24))}
.cw-tab:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-detail-actions{display:flex;gap:6px;flex:none}
.cw-detail-actions{flex-wrap:wrap;justify-content:flex-end}
.cw-detail-body{flex:1;min-height:0;overflow:hidden;display:flex;flex-direction:column}
.cw-code-wrap{display:flex;flex-direction:column;min-height:0;flex:1}
.cw-selection-bar{display:flex;align-items:center;gap:8px;padding:5px 10px;background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 10%,transparent);border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));flex-wrap:wrap}
.cw-selection-text{font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);flex:1;min-width:0}
.cw-code-body{flex:1;min-height:0;display:flex}
.cw-code-scroll{flex:1;overflow:auto;min-height:0;background:var(--dsw-alias-bg-base,#0f1113)}
.cw-code{display:table;min-width:100%;padding:8px 0 24px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;line-height:1.55;tab-size:2}
.cw-line{display:table-row}
.cw-line:hover{background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.07))}
.cw-ln{display:table-cell;text-align:right;padding:0 10px 0 12px;color:var(--dsw-alias-label-secondary,#8b9096);opacity:.65;user-select:none;white-space:nowrap;font-variant-numeric:tabular-nums;border-right:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.12))}
.cw-line-code{display:table-cell;padding:0 12px;white-space:pre;color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-tok-keyword{color:var(--dsw-alias-brand-primary,#4b8bf5)}
.cw-tok-string{color:var(--dsw-alias-state-success-primary,#57a66b)}
.cw-tok-comment{color:var(--dsw-alias-label-secondary,#8b9096);font-style:italic}
.cw-tok-number{color:var(--dsw-alias-state-warn-primary,#c08a2e)}
.cw-tok-call{color:var(--dsw-alias-label-primary,#e6e8eb);font-weight:600}
.cw-tok-punct{color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-notice{padding:6px 12px;font-size:11.5px;color:var(--dsw-alias-state-warn-primary,#c08a2e);border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.16))}
.cw-digest{border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18));padding:4px 10px 6px;display:flex;flex-direction:column;gap:6px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.03));flex:none;overflow:auto}
.cw-digest.is-open{max-height:42%;padding-bottom:14px}
.cw-digest-head{display:flex;align-items:center;gap:6px;width:100%;box-sizing:border-box;text-align:left;font:inherit;font-size:12px;padding:4px 2px;border:none;background:transparent;color:inherit;cursor:pointer;min-width:0}
.cw-digest-head:hover{color:var(--dsw-alias-brand-primary,#4b8bf5)}
.cw-digest-head:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-digest-title{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:var(--dsw-alias-label-secondary,#9aa0a6);flex:none}
.cw-digest-body{display:flex;flex-direction:column;gap:10px}
.cw-digest-row{display:flex;gap:6px;flex-wrap:wrap}
.cw-chip{display:inline-flex;align-items:center;gap:4px;font-size:11.5px;padding:2px 8px;border-radius:999px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.26));background:var(--dsw-alias-bg-base,transparent);color:var(--dsw-alias-label-secondary,#9aa0a6);max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cw-chip-active{border-color:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 45%,transparent);color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-chip-mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11px}
.cw-chip-wrap{display:flex;gap:6px;flex-wrap:wrap}
.cw-chip-attach{padding-right:4px}
.cw-chip-x{border:none;background:transparent;color:inherit;cursor:pointer;font-size:13px;line-height:1;padding:0 4px}
.cw-digest-label{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#9aa0a6);margin-bottom:3px}
.cw-digest-text{font-size:12.5px;white-space:pre-wrap;word-break:break-word}
.cw-symbols{display:flex;flex-direction:column;gap:1px}
.cw-symbol-row{display:flex;align-items:baseline;gap:8px;font-size:12px;padding:1px 0}
.cw-symbol-kind{font-size:10px;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#9aa0a6);width:66px;flex:none;opacity:.85}
.cw-symbol-name{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.cw-symbol-line{color:var(--dsw-alias-label-secondary,#9aa0a6);font-size:11px}
.cw-help{font-size:11.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);opacity:.9}
.cw-explain{padding:12px 14px;display:flex;flex-direction:column;gap:8px;flex:1;min-height:0;overflow:auto}
.cw-explain-head{display:flex;align-items:center;gap:8px}
.cw-explain-state{display:inline-flex;align-items:center;gap:6px;font-size:12px;color:var(--dsw-alias-label-secondary,#9aa0a6);flex:1;min-width:0}
.cw-explain-actions{display:inline-flex;align-items:center;gap:6px;flex:none}
.cw-explain-scope{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:11.5px}
.cw-explain-statuslabel{flex:none;font-size:11.5px}
.cw-notice-inline{font-size:11.5px;color:var(--dsw-alias-state-warn-primary,#c08a2e);padding:2px 0}
.cw-explain-empty{padding:6px 0}
.cw-module-files{display:flex;flex-direction:column;gap:1px;margin-top:2px}
.cw-module-file{display:flex;align-items:center;gap:8px;width:100%;box-sizing:border-box;text-align:left;font:inherit;font-size:12.5px;padding:4px 8px;border-radius:6px;border:1px solid transparent;background:transparent;color:inherit;cursor:pointer;min-width:0}
.cw-module-file:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.2))}
.cw-module-file:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-module-file-lang{font-size:9.5px;text-transform:uppercase;color:var(--dsw-alias-label-secondary,#9aa0a6);width:56px;flex:none;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cw-module-file-path{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px}
.cw-module-file-size{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);flex:none}
.cw-center{flex:1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;padding:28px 20px;text-align:center}
.cw-empty-state{gap:6px}
.cw-empty-title{font-size:13.5px;font-weight:600}
.cw-empty-hint{font-size:12.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);max-width:44ch;line-height:1.6}
.cw-muted{color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-small{font-size:11.5px}
.cw-error-box{margin:10px;padding:8px 10px;border-radius:8px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#c0392b) 45%,transparent);background:color-mix(in srgb,var(--dsw-alias-state-error-primary,#c0392b) 10%,transparent);color:var(--dsw-alias-label-primary,#e6e8eb);font-size:12.5px;white-space:pre-wrap;word-break:break-word}
.cw-chat{display:flex;flex-direction:column;height:100%;min-height:0}
.cw-chat-head{display:flex;align-items:center;gap:10px;padding:8px 12px;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));min-height:44px}
.cw-chat-head{flex-wrap:wrap}
.cw-chat-title{display:flex;flex-direction:column;min-width:0;flex:1}
.cw-chat-name{font-size:13px;font-weight:600}
.cw-chat-sub{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cw-chat-head-actions{display:flex;align-items:center;gap:6px;flex:none;max-width:46%}
.cw-select{font:inherit;font-size:11.5px;max-width:24ch;padding:3px 6px;border-radius:6px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.28));background:var(--dsw-alias-bg-base,transparent);color:inherit}
.cw-chat-list{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:12px;min-height:0}
.cw-chat-empty{display:flex;flex-direction:column;gap:8px;padding:8px 2px}
.cw-suggestions{display:flex;flex-direction:column;gap:6px;margin-top:4px}
.cw-suggestion{font:inherit;font-size:12.5px;text-align:left;padding:8px 10px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.24));background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));color:inherit;cursor:pointer;line-height:1.5}
.cw-suggestion:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.14));border-color:var(--dsw-alias-border-l2,rgba(128,128,128,.34))}
.cw-suggestion:disabled{opacity:.55;cursor:not-allowed}
.cw-suggestion:disabled:hover{background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.05));border-color:var(--dsw-alias-border-l1,rgba(128,128,128,.24))}
.cw-suggestion:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:1px}
.cw-msg{display:flex;flex-direction:column;gap:4px}
.cw-msg-user{align-items:flex-end}
.cw-msg-meta{display:flex;align-items:center;gap:6px;font-size:10.5px;color:var(--dsw-alias-label-secondary,#9aa0a6);text-transform:uppercase;letter-spacing:.05em}
.cw-msg-files{text-transform:none;letter-spacing:0;font-size:10.5px;opacity:.85;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:30ch}
.cw-msg-error{text-transform:none;letter-spacing:0;color:var(--dsw-alias-state-error-primary,#c0392b)}
.cw-msg-muted{text-transform:none;letter-spacing:0}
.cw-msg-body{max-width:100%;min-width:0}
.cw-msg-user .cw-msg-body{background:color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 14%,transparent);border:1px solid color-mix(in srgb,var(--dsw-alias-brand-primary,#3d6fb4) 26%,transparent);border-radius:10px;padding:8px 10px;max-width:88%}
.cw-user-text{white-space:pre-wrap;word-break:break-word;font-size:13px}
.cw-md{font-size:13px;line-height:1.68;word-break:break-word;display:flex;flex-direction:column;gap:6px}
.cw-md-h{margin:2px 0;font-size:13.5px;font-weight:600}
.cw-md-list{margin:0;padding-left:20px;display:flex;flex-direction:column;gap:3px}
.cw-md-quote{margin:0;padding:2px 0 2px 10px;border-left:2px solid var(--dsw-alias-border-l2,rgba(128,128,128,.4));color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-md-hr{border:none;border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.24));margin:4px 0}
.cw-md p{margin:0}
.cw-md-code{border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.24));border-radius:8px;overflow:hidden;background:var(--dsw-alias-bg-base,#0f1113)}
.cw-md-code-head{display:flex;align-items:center;justify-content:space-between;gap:8px;padding:4px 8px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.08));border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.18))}
.cw-md-code-lang{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-md-pre{margin:0;padding:8px 10px;overflow:auto;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;line-height:1.55}
.cw-md-code-line{white-space:pre;min-height:1.55em}
.cw-inline-code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;padding:1px 4px;border-radius:4px;background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.16))}
.cw-md a{color:var(--dsw-alias-brand-primary,#4b8bf5);text-decoration:none}
.cw-md a:hover{text-decoration:underline}
.cw-mini{font:inherit;font-size:10.5px;padding:1px 6px;border-radius:5px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.3));background:transparent;color:var(--dsw-alias-label-secondary,#9aa0a6);cursor:pointer}
.cw-mini:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.16));color:var(--dsw-alias-label-primary,#e6e8eb)}
.cw-typing{display:inline-flex;align-items:center;gap:6px;font-size:12.5px;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-composer{border-top:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22));padding:8px 10px 10px;display:flex;flex-direction:column;gap:6px;background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.04));position:relative}
.cw-context-row{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-height:22px}
.cw-context-label{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#9aa0a6)}
.cw-input-wrap{position:relative;display:flex;flex-direction:column;gap:6px}
.cw-textarea{width:100%;box-sizing:border-box;resize:vertical;min-height:66px;max-height:220px;font:inherit;font-size:13px;line-height:1.6;padding:8px 10px;border-radius:9px;border:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.3));background:var(--dsw-alias-bg-base,#0f1113);color:inherit}
.cw-textarea:focus-visible{outline:2px solid var(--dsw-alias-brand-primary,#3d6fb4);outline-offset:0}
.cw-composer-actions{display:flex;align-items:center;justify-content:space-between;gap:8px}
.cw-hint{font-size:11px;color:var(--dsw-alias-label-secondary,#9aa0a6);opacity:.9}
.cw-mention{position:absolute;bottom:calc(100% + 4px);left:0;right:0;max-height:220px;overflow:auto;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.34));border-radius:8px;background:var(--dsw-alias-bg-overlay,#1c1f24);box-shadow:0 8px 24px rgba(0,0,0,.28);z-index:20;padding:4px}
.cw-mention-title{font-size:10.5px;text-transform:uppercase;letter-spacing:.06em;color:var(--dsw-alias-label-secondary,#9aa0a6);padding:4px 6px}
.cw-mention-item{display:block;width:100%;text-align:left;font:inherit;font-size:12px;padding:5px 8px;border:none;border-radius:6px;background:transparent;color:inherit;cursor:pointer;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.cw-mention-item:hover{background:var(--dsw-alias-bg-layer-2,rgba(128,128,128,.18))}
.cw-toast{position:absolute;z-index:40;bottom:16px;left:50%;transform:translateX(-50%);max-width:calc(100% - 40px);padding:8px 14px;border-radius:9px;border:1px solid var(--dsw-alias-border-l2,rgba(128,128,128,.34));background:var(--dsw-alias-bg-overlay,#1c1f24);color:var(--dsw-alias-label-primary,#f0f2f5);font-size:12.5px;box-shadow:0 8px 26px rgba(0,0,0,.3)}
.cw-crash{align-items:center;justify-content:center;display:flex}
.cw-crash-card{max-width:520px;display:flex;flex-direction:column;gap:10px;padding:20px 22px;border-radius:12px;border:1px solid color-mix(in srgb,var(--dsw-alias-state-error-primary,#c0392b) 40%,transparent);background:var(--dsw-alias-bg-layer-1,rgba(128,128,128,.06))}
.cw-crash-msg{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12px;color:var(--dsw-alias-state-error-primary,#c0392b);word-break:break-word;white-space:pre-wrap}
.cw-spinner{display:inline-block;width:14px;height:14px;border-radius:50%;border:2px solid color-mix(in srgb,var(--dsw-alias-label-secondary,#9aa0a6) 40%,transparent);border-top-color:var(--dsw-alias-brand-primary,#3d6fb4);animation:cw-spin .9s linear infinite;flex:none}
.cw-spinner-sm{width:11px;height:11px;border-width:1.5px}
@keyframes cw-spin{to{transform:rotate(360deg)}}
@media (max-width: 980px){.cw-pane-left{flex:1 1 50%}.cw-tree{flex-basis:200px}}
@media (max-width: 880px){
  .cw-frame{flex-direction:column}
  .cw-pane-left{flex:1 1 55%!important;border-right:none;border-bottom:1px solid var(--dsw-alias-border-l1,rgba(128,128,128,.22))}
  .cw-pane-right{flex:1 1 45%}
  .cw-divider{display:none}
  .cw-tree{flex-basis:38%}
  .cw-chat-head-actions{max-width:100%}
}
@media (prefers-reduced-motion: reduce){.cw-spinner{animation-duration:2.4s}}
`
    }

    // 样式表在模块加载时只生成一次：拖分隔条与流式渲染不再重建 14KB 字符串。
    const PANEL_CSS = buildCss()

    // ------------------------------------------------------------ 注册

    function apply(ctx) {
      hostCtx = ctx
      ctx.plugin({
        inject: ['slots'],
        apply(slotCtx) {
          slotCtx.effect(() => slotCtx.slots.inject('sidebar.panellist', () => slotCtx.slots.register({
            name: 'sidebar.panellist',
            id: PANEL_ID,
            order: 26,
            label: () => {
              const locale = localeNow()
              return (DICT[locale] || DICT.en).sidebarLabel
            },
          }, SidebarIcon)))
          slotCtx.effect(() => slotCtx.slots.inject('main', () => slotCtx.slots.register({
            name: 'main',
            key: PANEL_ID,
          }, CodeWorkbenchRoot)))
        },
      })
    }

    // buildTree / chooseEntryFile 一并导出，供离线冒烟测试直接验证目录树与默认选中逻辑。
    return { apply, buildTree, chooseEntryFile }
  },
})
