#!/usr/bin/env node
/**
 * 发布前一键改名 / 补元数据 / 生成目录条目。
 *
 * 用法：
 *   node scripts/prepare-publish.mjs --owner <github用户名> --repo <仓库名> --npm-name <包名> [--dry-run]
 *
 * 它做四件事（--dry-run 只打印将要改什么，不写盘）：
 *   1. package.json：包名、repository/homepage/bugs、去掉 "private"、补 publishConfig；
 *   2. cordis.patch.yml：把宿主行的 name 改成新的包名（Loader 用包名解析）；
 *   3. lib/client.js：浏览器模块 id 必须等于包名（dsh-client-modules 按包名挂载），一并改掉；
 *   4. 生成 awesome-dsh-plugin 目录条目：catalog-entry/<owner>__<repo>.yml。
 *
 * 注意：改名后当前 profile 里旧的 bundle 需要先卸载再重装，脚本最后会打印命令。
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

function parseArgs(argv) {
  const args = { dryRun: false, category: 'ui' }
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (token === '--dry-run') args.dryRun = true
    else if (token.startsWith('--')) {
      const key = token.slice(2)
      const value = argv[i + 1]
      if (value === undefined || value.startsWith('--')) throw new Error('缺少 --' + key + ' 的值')
      args[key.replace(/-([a-z])/g, (_, char) => char.toUpperCase())] = value
      i += 1
    }
  }
  return args
}

const args = parseArgs(process.argv.slice(2))
if (!args.owner || !args.repo || !args.npmName) {
  console.error('用法: node scripts/prepare-publish.mjs --owner <github用户名> --repo <仓库名> --npm-name <包名> [--category ui] [--dry-run]')
  process.exit(2)
}
if (!/^[a-z0-9][a-z0-9-]*$/.test(args.owner)) throw new Error('owner 只能是小写字母、数字、连字符')
if (!/^[A-Za-z0-9._-]+$/.test(args.repo)) throw new Error('repo 名不合法')
const scoped = args.npmName.startsWith('@')
const namePattern = scoped ? /^@[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9._-]*$/ : /^[a-z0-9][a-z0-9._-]*$/
if (!namePattern.test(args.npmName)) throw new Error('npm 包名不合法：' + args.npmName)

const CATEGORIES = new Set(['agi', 'ui', 'usage', 'theme', 'model', 'identity', 'session', 'memory', 'tools', 'wsl', 'browser', 'vision', 'voice', 'docs', 'skill', 'workflow', 'git', 'notify', 'dev', 'security', 'remote', 'market', 'fun'])
if (!CATEGORIES.has(args.category)) throw new Error('category 必须是：' + [...CATEGORIES].join(' '))

const repoUrl = 'https://github.com/' + args.owner + '/' + args.repo
const pluginRowId = 'code-workbench'

const changes = []

async function readText(relative) {
  return readFile(join(root, relative), 'utf8')
}

async function writeText(relative, content) {
  if (args.dryRun) return
  await writeFile(join(root, relative), content, 'utf8')
}

// 1) package.json
const packagePath = 'package.json'
const manifest = JSON.parse(await readText(packagePath))
const previousName = manifest.name
if (!manifest.dsh || !manifest.dsh.bundle || !manifest.dsh.bundle.patch) {
  throw new Error('package.json 缺少 dsh.bundle.patch —— 目录不会收没有 dsh.bundle 的仓库')
}
if (previousName !== args.npmName) changes.push(packagePath + ': name ' + previousName + ' -> ' + args.npmName)
manifest.name = args.npmName
delete manifest.private
manifest.version = manifest.version || '1.0.0'
manifest.license = manifest.license || 'MIT'
manifest.repository = { type: 'git', url: 'git+' + repoUrl + '.git' }
manifest.homepage = repoUrl + '#readme'
manifest.bugs = { url: repoUrl + '/issues' }
manifest.publishConfig = { access: 'public' }
if (!manifest.files.includes('LICENSE')) manifest.files.push('LICENSE')
if (!manifest.files.includes('README.md')) manifest.files.push('README.md')
await writeText(packagePath, JSON.stringify(manifest, null, 2) + '\n')

// 2) cordis.patch.yml
const patchPath = 'cordis.patch.yml'
const patch = await readText(patchPath)
const nextPatch = patch.replace(
  new RegExp('(\\n\\s*- id: ' + pluginRowId + '\\n\\s*name: )([^\\n]+)'),
  (_, prefix) => prefix + "'" + args.npmName + "'",
)
if (nextPatch === patch) throw new Error('cordis.patch.yml 里没找到 id: ' + pluginRowId + ' 的行')
if (nextPatch !== patch) changes.push(patchPath + ': row ' + pluginRowId + ' name -> ' + args.npmName)
await writeText(patchPath, nextPatch)

// 3) lib/client.js 的模块 id 必须等于包名
if (previousName !== args.npmName) {
  const clientPath = 'lib/client.js'
  const client = await readText(clientPath)
  const marker = "id: '" + previousName + "'"
  if (!client.includes(marker)) throw new Error('lib/client.js 里没找到 ' + marker)
  await writeText(clientPath, client.replace(marker, "id: '" + args.npmName + "'"))
  changes.push(clientPath + ': module id -> ' + args.npmName)

  const hostPath = 'lib/index.js'
  const host = await readText(hostPath)
  const hostMarker = "export const name = '" + previousName + "'"
  if (host.includes(hostMarker)) {
    await writeText(hostPath, host.replace(hostMarker, "export const name = '" + args.npmName + "'"))
    changes.push(hostPath + ': 宿主插件 name -> ' + args.npmName)
  }

  const smokePath = 'scripts/render-smoke.mjs'
  const smoke = await readText(smokePath)
  if (smoke.includes("=== '" + previousName + "'")) {
    await writeText(smokePath, smoke.replace("=== '" + previousName + "'", "=== '" + args.npmName + "'"))
    changes.push(smokePath + ': 期望的模块 id 同步更新')
  }
}

// 4) awesome-dsh-plugin 目录条目
const entry = [
  'url: ' + repoUrl,
  'name: ' + args.owner + '/' + args.repo,
  'category: ' + args.category,
  'description:',
  "  en: 'Split-pane code reader and Q&A workbench for DSH: a recursive folder tree with instant static digests and AI explanations on the left, and streaming questions about the whole folder (including every subfolder) on the right.'",
  '  zh: 左右分屏的代码阅读与问答插件：左侧是递归目录树，带本地静态解析与 AI 文件/文件夹讲解；右侧针对整个文件夹（含全部子目录）流式提问。',
  '',
].join('\n')
const entryRelative = join('catalog-entry', args.owner + '__' + args.repo + '.yml')
if (!args.dryRun) await mkdir(join(root, 'catalog-entry'), { recursive: true })
await writeText(entryRelative, entry)
changes.push(entryRelative + ': 目录条目（提交到 awesome-dsh-plugin 仓库的 data/plugins/ 下）')

// npm 名字可用性检查
let availability = '未检查'
try {
  const response = await fetch('https://registry.npmjs.org/' + encodeURIComponent(args.npmName), { signal: AbortSignal.timeout(15000) })
  availability = response.status === 404 ? '可用（404）' : response.status === 200 ? '已被占用（200）' : 'HTTP ' + response.status
} catch (error) {
  availability = '检查失败：' + (error && error.message ? error.message : error)
}

console.log(args.dryRun ? '== 预演（未写盘）==' : '== 已写入 ==')
for (const change of changes) console.log('  - ' + change)
console.log('\nnpm 包名 ' + args.npmName + '：' + availability)
if (availability.includes('占用')) {
  console.log('⚠️ 这个名字在 npm 上已存在，换一个名字（例如 dsh-code-qa）或改用 @你的scope/ 前缀。')
}
if (previousName !== args.npmName) {
  console.log('\n改名后要在 DSH 里重装（旧 bundle 先卸载，否则两行同名）：')
  console.log('  plugin_manager remove_bundle ' + previousName)
  console.log('  plugin_manager install_bundle ' + root)
}
console.log('\n下一步：')
console.log('  1) npm pack --dry-run        检查发布清单')
console.log('  2) npm publish --access public')
console.log('  3) 建 GitHub 公开仓库 ' + args.owner + '/' + args.repo + '，推送本目录（加 dsh-plugin topic）')
console.log('  4) 把 ' + entryRelative + ' 以 data/plugins/' + args.owner + '__' + args.repo + '.yml 提交 PR 到 awesome-dsh-plugin/awesome-dsh-plugin')
