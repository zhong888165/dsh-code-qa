/**
 * 浏览器半渲染冒烟：不启动浏览器，用一个极小的 React 钩子垫片执行 lib/client.js，
 * 捕获它注册到 sidebar.panellist / main 的组件，然后做一次首屏渲染并检查关键节点。
 *
 * 目的：在没有浏览器控制的环境里，至少证明「模块能加载、组件能注册、首屏渲染不抛异常」。
 * 不覆盖：真实 DOM 布局、事件后的二次渲染、流式响应、主题实际配色。
 *
 *   node scripts/render-smoke.mjs
 */
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')
const source = await readFile(join(root, 'lib', 'client.js'), 'utf8')

const results = []
function check(name, passed, detail) {
  results.push({ name, passed })
  if (passed) console.log('ok   ' + name)
  else console.error('FAIL ' + name + (detail ? ' — ' + detail : ''))
}

// ---------------------------------------------------------------- React 垫片

const hookState = { index: 0, slots: [] }
const React = {
  createElement(type, props, ...children) {
    const flat = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
    return { type, props: { ...(props || {}), children: flat } }
  },
  useState(initial) {
    const index = hookState.index
    hookState.index += 1
    if (!(index in hookState.slots)) hookState.slots[index] = typeof initial === 'function' ? initial() : initial
    return [hookState.slots[index], () => {}]
  },
  useMemo(factory) {
    return factory()
  },
  useRef(initial) {
    return { current: initial }
  },
  useEffect() {},
  useCallback(callback) {
    return callback
  },
  Component: class Component {
    constructor(props) {
      this.props = props
      this.state = {}
    }

    setState() {}
  },
}
React.Component.prototype.isReactComponent = {}

// ---------------------------------------------------------------- 组件树渲染

const seen = { text: [], tags: new Set(), handlers: 0, components: [] }

function renderValue(value, depth) {
  if (depth > 120) throw new Error('渲染深度异常，可能存在自引用')
  if (value === null || value === undefined || typeof value === 'boolean') return
  if (typeof value === 'string' || typeof value === 'number') {
    seen.text.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) renderValue(item, depth + 1)
    return
  }
  if (typeof value !== 'object') return
  const type = value.type
  const props = value.props || {}
  if (typeof props.onClick === 'function' || typeof props.onChange === 'function' || typeof props.onKeyDown === 'function' || typeof props.onScroll === 'function' || typeof props.onMouseUp === 'function') {
    seen.handlers += 1
  }
  if (typeof type === 'function') {
    seen.components.push(type.name || 'anonymous')
    if (type.prototype && type.prototype.isReactComponent) {
      const instance = new type(props)
      renderValue(instance.render(), depth + 1)
      return
    }
    const previous = { index: hookState.index, slots: hookState.slots }
    hookState.index = 0
    hookState.slots = []
    let output
    try {
      output = type(props)
    } finally {
      previousSlotsRestore(previous)
    }
    renderValue(output, depth + 1)
    return
  }
  if (typeof type === 'string') {
    seen.tags.add(type)
    if (type === 'textarea' && typeof props.placeholder === 'string') seen.text.push(props.placeholder)
    if (type === 'input' && typeof props.placeholder === 'string') seen.text.push(props.placeholder)
    if (type === 'select' && typeof props['aria-label'] === 'string') seen.text.push(props['aria-label'])
    renderValue(props.children, depth + 1)
  }
}

function previousSlotsRestore() {
  /* 单次渲染：钩子槽用完即弃 */
}

// ---------------------------------------------------------------- 装载模块

const localStorageData = new Map()
const registrations = []
let captured = null

const fakeWindow = {
  localStorage: {
    getItem: (key) => (localStorageData.has(key) ? localStorageData.get(key) : null),
    setItem: (key, value) => localStorageData.set(key, String(value)),
    removeItem: (key) => localStorageData.delete(key),
  },
  setTimeout: (fn) => setTimeout(fn, 0),
  clearTimeout: (id) => clearTimeout(id),
  addEventListener() {},
  removeEventListener() {},
  getSelection: () => null,
  __ModuleLoader__: {
    load(definition) {
      captured = definition
    },
  },
}

const sandbox = {
  window: fakeWindow,
  navigator: { language: 'zh-CN', clipboard: undefined },
  console,
  setTimeout,
  clearTimeout,
  localStorage: fakeWindow.localStorage,
}
const context = vm.createContext(sandbox)
vm.runInContext(source, context, { filename: 'client.js' })

check('模块调用了 __ModuleLoader__.load', captured !== null)
check('工厂 id 正确', captured && captured.id === 'dsh-code-qa', captured && captured.id)
check('工厂是函数', captured && typeof captured.factory === 'function')

const hostCtx = {
  get() {
    return undefined
  },
  effect(fn) {
    fn()
    return () => {}
  },
  plugin(definition) {
    definition.apply(slotCtx)
  },
}

const slotCtx = {
  slots: {
    inject(_key, callback) {
      callback()
      return () => {}
    },
    register(options, component) {
      registrations.push({ options, component })
      return () => {}
    },
  },
  effect(fn) {
    fn()
    return () => {}
  },
}

const moduleExports = captured.factory((id) => {
  if (id === 'react') return React
  throw new Error('未知模块：' + id)
})
check('工厂返回 apply', moduleExports && typeof moduleExports.apply === 'function')
moduleExports.apply(hostCtx)

const sidebarRegistration = registrations.find(item => item.options && item.options.name === 'sidebar.panellist')
const mainRegistration = registrations.find(item => item.options && item.options.name === 'main')
check('注册了 sidebar.panellist 图标', Boolean(sidebarRegistration), JSON.stringify(registrations.map(item => item.options && item.options.name)))
check('注册了 main 面板', Boolean(mainRegistration))
check('main 面板 key 为 code-workbench', mainRegistration && mainRegistration.options.key === 'code-workbench', mainRegistration && mainRegistration.options.key)
check('侧栏图标 id 与 order', sidebarRegistration && sidebarRegistration.options.id === 'code-workbench' && typeof sidebarRegistration.options.order === 'number')

const label = sidebarRegistration && typeof sidebarRegistration.options.label === 'function'
  ? sidebarRegistration.options.label()
  : ''
check('侧栏标签为本地化中文', label === '代码问答', label)

// 图标：两种状态各渲染一次
try {
  for (const props of [{ size: 16, active: true }, { size: 12, active: false }]) {
    const icon = sidebarRegistration.component(props)
    if (!icon || icon.type !== 'svg') throw new Error('图标不是 svg 元素')
    if (icon.props.width !== Math.max(12, props.size) && icon.props.width !== props.size) throw new Error('图标尺寸未跟随 size')
  }
  check('侧栏图标可按 active/size 渲染', true)
} catch (error) {
  check('侧栏图标可按 active/size 渲染', false, String(error.message || error))
}

// 首屏渲染
try {
  seen.text.length = 0
  seen.tags.clear()
  seen.components.length = 0
  renderValue({ type: mainRegistration.component, props: {} }, 0)
  const text = seen.text.join('|')
  check('首屏渲染未抛异常', true)
  check('渲染出分屏容器', seen.tags.has('div') && text.includes('打开') && text.includes('浏览…'), text.slice(0, 200))
  check('渲染出左右分栏分隔条', text.includes('cw-divider') || seen.tags.has('style'), 'handlers=' + seen.handlers)
  check('渲染出问答输入框', text.includes('就这份代码提问'), '')
  check('渲染出空状态引导', text.includes('还没有选择代码目录'), '')
  check('渲染出代码地图入口', text.includes('代码地图'), '')
  check('渲染出建议问题', text.includes('这份代码的整体架构和数据流是怎样的？'), '')
  check('渲染组件包含面板错误边界与主组件', seen.components.some(name => name === 'PanelBoundary') && seen.components.some(name => name === 'CodeWorkbench'), seen.components.join(','))
} catch (error) {
  check('首屏渲染未抛异常', false, String(error && error.stack ? error.stack.split('\n').slice(0, 4).join(' / ') : error))
}

// 递归目录树：多层子文件夹都要成为独立节点，并且可以按关键字过滤
try {
  const files = [
    { path: 'a.m', lang: 'matlab' },
    { path: 'sub/b.m', lang: 'matlab' },
    { path: 'sub/deep/c.m', lang: 'matlab' },
    { path: 'sub/deep/c.py', lang: 'python' },
    { path: 'x/y/z.m', lang: 'matlab' },
  ]
  const tree = moduleExports.buildTree(files, '')
  const rootNode = tree.find(node => node.name === '(root)')
  const sub = tree.find(node => node.name === 'sub')
  const x = tree.find(node => node.name === 'x')
  const deep = sub && sub.children.find(child => child.kind === 'dir' && child.name === 'deep')
  const y = x && x.children.find(child => child.kind === 'dir' && child.name === 'y')
  check('顶层文件归入 (root) 节点', Boolean(rootNode) && rootNode.children.length === 1 && rootNode.children[0].name === 'a.m')
  check('子文件夹是独立节点且递归计数', Boolean(sub) && sub.count === 3 && sub.children.some(child => child.name === 'b.m'))
  check('二级子文件夹保留完整路径', Boolean(deep) && deep.path === 'sub/deep' && deep.count === 2)
  check('三级文件保留完整相对路径', Boolean(y) && y.children[0].path === 'x/y/z.m')
  const filtered = moduleExports.buildTree(files, 'deep/c')
  const filteredSub = filtered.find(node => node.name === 'sub')
  const filteredDeep = filteredSub && filteredSub.children.find(child => child.kind === 'dir')
  check('过滤后仍保留目录结构', Boolean(filteredDeep) && filteredDeep.children.length === 2, JSON.stringify(filtered))
  const best = moduleExports.chooseEntryFile(files)
  check('默认打开能挑出一个代码文件', Boolean(best) && typeof best.path === 'string', best && best.path)
  const matlabPicks = moduleExports.chooseEntryFile([
    { path: 'run_sea_batch.m', size: 6000, lang: 'matlab' },
    { path: 'code_snapshot/MonostaticClutterGeneratorApp.m', size: 120000, lang: 'matlab' },
    { path: 'code_snapshot/simple_rd_process.m', size: 30000, lang: 'matlab' },
  ])
  check('MATLAB 工程默认打开生成器 App', matlabPicks && matlabPicks.path.includes('MonostaticClutterGeneratorApp'), matlabPicks && matlabPicks.path)
} catch (error) {
  check('递归目录树构建', false, String(error && error.message ? error.message : error))
}

const failed = results.filter(item => !item.passed)
console.log('\n共 ' + results.length + ' 项，失败 ' + failed.length + ' 项')
if (failed.length > 0) process.exit(1)
console.log('渲染冒烟通过')
