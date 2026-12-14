/**
 * 静态分析自检：对指定文件（默认是插件自己的 lib/*.js）跑一遍
 * 语言识别 / 文档注释 / 导入 / 符号提取，并断言关键字段可用。
 *
 *   node scripts/selftest.mjs [文件或目录...]
 */
import { readFile, readdir } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { analyzeText, detectLanguage, extractDocComment, extractImports, extractSymbols, isAnalyzableFile, looksLikeObjectiveC } from '../lib/analyze.js'

const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '..')

async function collect(target) {
  const files = []
  const stat = await readdir(target, { withFileTypes: true }).catch(() => null)
  if (!stat) return [target]
  for (const entry of stat) {
    if (entry.isDirectory()) files.push(...await collect(join(target, entry.name)))
    else if (/\.(js|mjs|py|ts|json|md)$/.test(entry.name) && entry.name !== 'package-lock.json') files.push(join(target, entry.name))
  }
  return files
}

const targets = process.argv.slice(2)
const inputs = targets.length > 0 ? targets.flatMap(item => [item]) : [join(root, 'lib'), join(root, 'scripts')]
const files = []
for (const input of inputs) {
  const absolute = resolve(input)
  const expanded = await collect(absolute)
  files.push(...expanded)
}

let checked = 0
let failed = 0
const languages = new Map()

for (const file of files) {
  let text
  try {
    text = await readFile(file, 'utf8')
  } catch {
    continue
  }
  const digest = analyzeText({ path: file, text })
  languages.set(digest.lang, (languages.get(digest.lang) || 0) + 1)
  const problems = []
  if (!digest.lang) problems.push('未识别语言')
  if (!Number.isFinite(digest.lines) || digest.lines <= 0) problems.push('行数异常')
  if (digest.lang === 'javascript' && digest.imports.length === 0 && /^\s*import\s+[^\n]*from\s+['"]/m.test(text)) problems.push('有 import 但未提取到导入')
  if (file.endsWith('.js') && text.includes('export function apply') && digest.symbols.length === 0) problems.push('未提取到符号')
  checked += 1
  if (problems.length > 0) {
    failed += 1
    console.error('FAIL ' + file + '：' + problems.join('；'))
  } else {
    console.log('ok   ' + digest.lang.padEnd(11) + String(digest.codeLines).padStart(5) + ' 行  '
      + String(digest.symbols.length).padStart(3) + ' 符号  ' + file.replace(root + '\\', '').replace(root + '/', ''))
  }
}

// 针对性断言：保证几个纯函数在已知输入上的行为
const sample = '#!/usr/bin/env node\n/**\n * 示例模块：演示文档注释与符号。\n */\nimport { readFile } from "node:fs/promises"\n\nexport function main(name) {\n  return readFile(name, "utf8")\n}\n\nclass Helper {}\n'
const sampleDigest = analyzeText({ path: 'sample.mjs', text: sample })

// MATLAB：函数（带输出列表）、classdef、properties、% 文档头、%% 分节
const matlabSample = `% SEA_CLUTTER 生成海杂波样本
%   out = sea_clutter(cfg) 按配置生成一组样本
%
%   参见 README.md
function out = sea_clutter(cfg)
arguments
    cfg (1,1) struct
end
out = zeros(cfg.n, 1);
end

%% 内部工具
function y = normalize(x)
y = x ./ max(abs(x));
end

classdef ClutterModel < handle
    properties
        Alpha = 1.0
    end
    methods
        function obj = fit(obj, data)
            obj.Alpha = mean(data);
        end
    end
end
`
const matlabDigest = analyzeText({ path: 'matlab/sea_clutter.m', text: matlabSample })
const objcSample = '#import <Foundation/Foundation.h>\n@interface Bridge : NSObject\n- (void)run;\n@end\n@implementation Bridge\n- (void)run { NSLog(@"ok"); }\n@end\n'
const objcDigest = analyzeText({ path: 'ios/Bridge.m', text: objcSample })

const assertions = [
  ['语言识别', sampleDigest.lang === 'javascript'],
  ['文档注释', sampleDigest.doc.includes('示例模块')],
  ['导入提取', sampleDigest.imports.includes('node:fs/promises')],
  ['符号提取', sampleDigest.symbols.some(item => item.name === 'main') && sampleDigest.symbols.some(item => item.name === 'Helper')],
  ['行号单调', sampleDigest.symbols.every(item => Number.isInteger(item.line) && item.line > 0)],
  ['扩展名识别', detectLanguage('a/b/C.java') === 'java' && detectLanguage('Dockerfile') === 'dockerfile'],
  ['空文件', extractDocComment('', 'python') === '' && extractImports('', 'javascript').length === 0 && extractSymbols('', 'go').length === 0],
  ['MATLAB 语言识别', matlabDigest.lang === 'matlab' && matlabDigest.langLabel === 'MATLAB'],
  ['MATLAB 文档头', matlabDigest.doc.includes('生成海杂波样本')],
  ['MATLAB 函数提取（含输出参数）', matlabDigest.symbols.some(item => item.kind === 'function' && item.name === 'sea_clutter')],
  ['MATLAB 局部函数与 classdef', matlabDigest.symbols.some(item => item.name === 'normalize') && matlabDigest.symbols.some(item => item.kind === 'class' && item.name === 'ClutterModel')],
  ['MATLAB properties/methods 块', matlabDigest.symbols.some(item => item.kind === 'block' && item.name === 'properties') && matlabDigest.symbols.some(item => item.kind === 'block' && item.name === 'methods')],
  ['MATLAB %% 分节', matlabDigest.symbols.some(item => item.kind === 'section')],
  ['MATLAB 脚本条目', analyzeText({ path: 'tools/probe.m', text: 'a = 1;\nb = 2;\ndisp(a + b);\n' }).symbols.some(item => item.kind === 'script' && item.name === 'probe')],
  ['.m 的 Objective-C 判别', objcDigest.lang === 'objectivec' && looksLikeObjectiveC(objcSample) && !looksLikeObjectiveC(matlabSample)],
  ['无文本时 .m 默认 MATLAB', detectLanguage('a/b.m') === 'matlab'],
  ['.mlx/.slx 视为非文本', !isAnalyzableFile('model.mlx') && !isAnalyzableFile('model.slx') && isAnalyzableFile('model.m')],
]
for (const [name, passed] of assertions) {
  if (!passed) {
    failed += 1
    console.error('FAIL 断言：' + name)
  } else {
    console.log('ok   断言  ' + name)
  }
}

console.log('\n检查文件 ' + checked + ' 个，语言分布：' + [...languages.entries()].map(([lang, count]) => lang + '×' + count).join(' '))
if (failed > 0) {
  console.error('失败 ' + failed + ' 项')
  process.exit(1)
}
console.log('全部通过')
