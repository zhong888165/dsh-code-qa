/**
 * 带数据的前端渲染测试：用最小但带状态的 React 垫片执行 lib/client.js，
 * 桩掉 /defaults、/scan、/file 三个接口，驱动一次「打开目录 → 渲染目录树 → 点文件夹 → 点文件」的完整流程。
 *
 * 目的：在没有浏览器控制的环境里，验证左侧目录树确实渲染出子文件夹与文件，
 * 而不是只有空状态或只有一级节点。
 *
 *   node scripts/tree-render-test.mjs
 */
import { readFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

const here = dirname(fileURLToPath(import.meta.url))
const source = await readFile(join(resolve(here, '..'), 'lib', 'client.js'), 'utf8')

const results = []
function check(name, passed, detail) {
  results.push({ name, passed })
  if (passed) console.log('ok   ' + name)
  else console.error('FAIL ' + name + (detail ? ' — ' + detail : ''))
}

// ---------------------------------------------------------------- React 垫片（带状态与 effect）

const instances = new Map()
let current = null
let globalDirty = false
let effectQueue = []

function getInstance(type) {
  if (!instances.has(type)) {
    instances.set(type, { state: [], refs: [], effects: [], memos: [], callbacks: [], index: 0, type })
  }
  return instances.get(type)
}

function depsChanged(previous, next) {
  if (!previous || !next) return true
  if (previous.length !== next.length) return true
  return next.some((value, index) => !Object.is(value, previous[index]))
}

function useState(initial) {
  const instance = current
  const index = instance.index++
  if (!(index in instance.state)) instance.state[index] = typeof initial === 'function' ? initial() : initial
  const set = (next) => {
    const value = typeof next === 'function' ? next(instance.state[index]) : next
    if (Object.is(value, instance.state[index])) return
    instance.state[index] = value
    globalDirty = true
  }
  return [instance.state[index], set]
}

function useRef(initial) {
  const instance = current
  const index = instance.index++
  if (!(index in instance.refs)) instance.refs[index] = { current: initial }
  return instance.refs[index]
}

function useMemo(factory, deps) {
  const instance = current
  const index = instance.index++
  if (!(index in instance.memos) || depsChanged(instance.memos[index].deps, deps)) {
    instance.memos[index] = { deps, value: factory() }
  }
  return instance.memos[index].value
}

function useCallback(callback, deps) {
  const instance = current
  const index = instance.index++
  if (!(index in instance.callbacks) || depsChanged(instance.callbacks[index].deps, deps)) {
    instance.callbacks[index] = { deps, value: callback }
  }
  return instance.callbacks[index].value
}

function useEffect(fn, deps) {
  const instance = current
  const index = instance.index++
  const previous = instance.effects[index]
  if (!previous || depsChanged(previous.deps, deps)) {
    instance.effects[index] = { deps, cleanup: previous ? previous.cleanup : null, fn }
    effectQueue.push({ instance, index })
  }
}

const React = {
  createElement(type, props, ...children) {
    if (type === undefined) return null
    const flat = children.length === 0 ? undefined : children.length === 1 ? children[0] : children
    return { type, props: { ...(props || {}), children: flat } }
  },
  useState,
  useRef,
  useMemo,
  useCallback,
  useEffect,
  Component: class Component {
    constructor(props) {
      this.props = props
      this.state = {}
    }

    setState() {}
  },
}
React.Component.prototype.isReactComponent = {}

// ---------------------------------------------------------------- 渲染遍历

const seen = { text: [], handlers: [], elements: [] }

function walk(value, depth) {
  if (depth > 200 || value === null || value === undefined || typeof value === 'boolean') return
  if (typeof value === 'string' || typeof value === 'number') {
    seen.text.push(String(value))
    return
  }
  if (Array.isArray(value)) {
    for (const item of value) walk(item, depth + 1)
    return
  }
  if (typeof value !== 'object') return
  const type = value.type
  const props = value.props || {}
  seen.elements.push({ type, props })
  if (typeof props.onClick === 'function') seen.handlers.push({ type, props })
  if (typeof type === 'function') {
    if (type.prototype && type.prototype.isReactComponent) {
      const instance = new type(props)
      walk(instance.render(), depth + 1)
      return
    }
    const previous = current
    current = getInstance(type)
    current.index = 0
    let output
    try {
      output = type(props)
    } finally {
      current = previous
    }
    walk(output, depth + 1)
    return
  }
  if (typeof type === 'string') {
    if (type === 'textarea' || type === 'input') {
      if (props.value !== undefined && typeof props.value === 'string') seen.text.push(props.value)
      if (typeof props.placeholder === 'string') seen.text.push(props.placeholder)
    }
    walk(props.children, depth + 1)
  }
}

function runEffects() {
  const queue = effectQueue
  effectQueue = []
  for (const { instance, index } of queue) {
    const effect = instance.effects[index]
    if (!effect) continue
    if (typeof effect.cleanup === 'function') {
      try { effect.cleanup() } catch { /* 忽略 */ }
    }
    const cleanup = effect.fn()
    effect.cleanup = typeof cleanup === 'function' ? cleanup : null
  }
}

const flushTick = () => new Promise((resolveTick) => setImmediate(resolveTick))

async function renderApp(type) {
  for (let i = 0; i < 30; i += 1) {
    globalDirty = false
    seen.text.length = 0
    seen.handlers.length = 0
    seen.elements.length = 0
    walk({ type, props: {} }, 0)
    await flushTick()
    runEffects()
    await flushTick()
    if (!globalDirty && effectQueue.length === 0) return i + 1
  }
  throw new Error('渲染没有收敛（可能存在无限 setState 循环）')
}

function textOf() {
  return seen.text.join('\n')
}

function findByText(label) {
  // 在含目标文本的元素里找最近的一个带 onClick 的，模拟用户点击
  const clickable = seen.handlers.filter(entry => {
    const props = entry.props
    const flat = JSON.stringify(props.children || '')
    if (flat.includes(label)) return true
    return false
  })
  return clickable[clickable.length - 1] || null
}

// ---------------------------------------------------------------- 接口桩

const FILES = [
  { path: 'run_sea_batch.m', size: 6000, mtimeMs: 1, lang: 'matlab' },
  { path: 'sea_config.m', size: 900, mtimeMs: 1, lang: 'matlab' },
  { path: 'code_snapshot/MonostaticClutterGeneratorApp.m', size: 120000, mtimeMs: 1, lang: 'matlab' },
  { path: 'code_snapshot/MonostaticSceneDesignerApp.m', size: 40000, mtimeMs: 1, lang: 'matlab' },
  { path: 'code_snapshot/deep/inner/helper.m', size: 2000, mtimeMs: 1, lang: 'matlab' },
  { path: 'logs/run.txt', size: 100, mtimeMs: 1, lang: 'text' },
]
const SCAN = {
  root: 'D:/demo/sea_surface_batch',
  name: 'sea_surface_batch',
  files: FILES,
  modules: [
    { name: '(root)', files: 2, bytes: 6900 },
    { name: 'code_snapshot', files: 3, bytes: 162000 },
  ],
  truncated: false,
  count: FILES.length,
  signature: 'fixture-1',
}

function jsonResponse(payload) {
  return {
    ok: true,
    status: 200,
    headers: { get: () => 'application/json' },
    json: async () => payload,
  }
}

const calls = []
async function fakeFetch(url, init) {
  const target = String(url)
  let body = {}
  try { body = init && init.body ? JSON.parse(init.body) : {} } catch { body = {} }
  calls.push({ target, body })
  if (target.endsWith('/defaults')) {
    return jsonResponse({
      ok: true,
      value: {
        defaultDirectory: SCAN.root,
        workspaces: [{ id: 'w1', path: SCAN.root, title: 'sea_surface_batch' }],
        defaultModel: { provider: 'p', model: 'm' },
        models: [{ provider: 'p', id: 'm', name: 'M' }],
        llm: true,
        version: '1.2.1',
      },
    })
  }
  if (target.endsWith('/scan')) return jsonResponse({ ok: true, value: SCAN })
  if (target.endsWith('/file')) {
    const path = String(body.path || '')
    return jsonResponse({
      ok: true,
      value: {
        path,
        text: '% 示例\nfunction y = f(x)\ny = x + 1;\nend\n',
        mtimeMs: 1,
        digest: { path, lang: 'matlab', langLabel: 'MATLAB', lines: 4, codeLines: 4, bytes: 48, doc: '示例', imports: [], symbols: [{ kind: 'function', name: 'f', line: 2 }], counts: { function: 1 } },
      },
    })
  }
  if (target.endsWith('/diag')) return jsonResponse({ ok: true, value: { version: '1.2.1' } })
  return jsonResponse({ ok: false, error: 'unexpected ' + target })
}

// ---------------------------------------------------------------- 装载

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
  __ModuleLoader__: { load(definition) { captured = definition } },
}
const sandbox = {
  window: fakeWindow,
  navigator: { language: 'zh-CN', clipboard: undefined },
  console,
  fetch: fakeFetch,
  AbortController,
  TextDecoder,
  setTimeout,
  clearTimeout,
  setImmediate,
  localStorage: fakeWindow.localStorage,
}
vm.runInContext(source, vm.createContext(sandbox), { filename: 'client.js' })

const moduleExports = captured.factory((id) => {
  if (id === 'react') return React
  throw new Error('未知模块：' + id)
})
const hostCtx = {
  get: () => undefined,
  effect: (fn) => { fn(); return () => {} },
  plugin: (definition) => {
    definition.apply({
      slots: {
        inject: (_key, callback) => { callback(); return () => {} },
        register: (options, component) => { registrations.push({ options, component }); return () => {} },
      },
      effect: (fn) => { fn(); return () => {} },
    })
  },
}
moduleExports.apply(hostCtx)
const mainRegistration = registrations.find(item => item.options && item.options.name === 'main')

// ---------------------------------------------------------------- 断言

check('拿到了 main 面板组件', Boolean(mainRegistration && mainRegistration.component))
const loops = await renderApp(mainRegistration.component)
check('首轮渲染收敛', loops > 0 && loops < 30, 'loops=' + loops)
const firstText = textOf()
check('自动扫描了默认目录', calls.some(call => call.target.endsWith('/scan')), JSON.stringify(calls.map(call => call.target)))
check('树里出现根文件夹名与文件数', firstText.includes('sea_surface_batch') && firstText.includes('6'), firstText.slice(0, 240))
check('树里出现一级子文件夹', firstText.includes('code_snapshot'), firstText.slice(0, 240))
check('树里出现二级子文件夹', firstText.includes('deep'), firstText.slice(0, 240))
check('树里出现三层文件', firstText.includes('helper.m'), firstText.slice(0, 240))
check('树里出现根目录文件', firstText.includes('run_sea_batch.m'), firstText.slice(0, 240))
check('默认隐藏纯文本', !firstText.includes('run.txt'), firstText.slice(0, 240))
check('显示了隐藏数量提示', firstText.includes('隐藏纯文本'), firstText.slice(0, 240))

// 点文件夹行 → 看递归概览
const folderClick = findByText('code_snapshot')
if (folderClick) folderClick.props.onClick({ preventDefault() {}, stopPropagation() {} })
await renderApp(mainRegistration.component)
const folderText = textOf()
check('点击文件夹后显示递归概览', folderText.includes('当前文件夹') && folderText.includes('The') === false && folderText.includes('个文件'), folderText.slice(0, 300))
check('概览列出子目录里的文件', folderText.includes('MonostaticClutterGeneratorApp.m'), folderText.slice(0, 400))

// 点文件 → 打开源码
const fileClick = findByText('MonostaticClutterGeneratorApp.m')
if (fileClick) fileClick.props.onClick({ preventDefault() {}, stopPropagation() {} })
await renderApp(mainRegistration.component)
const fileText = textOf()
check('点击文件后请求 /file 并显示源码', calls.some(call => call.target.endsWith('/file'))
  && fileText.includes('示例')
  && fileText.includes('function')
  && fileText.includes('end'), fileText.slice(0, 300))

const failed = results.filter(item => !item.passed)
console.log('\n共 ' + results.length + ' 项，失败 ' + failed.length + ' 项')
if (failed.length > 0) process.exit(1)
console.log('带数据渲染测试通过')
