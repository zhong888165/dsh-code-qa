# 代码问答台 · Code Q&A workbench

DSH（DeepSeek Harness）插件：把主面板分成左右两半，一边读代码、一边问代码。

- **左半屏**：递归文件树——选一个根目录后，下面**任意深度的子文件夹**都会展开、可点开文件、可单独讲解；源码带行号与轻量语法高亮，并给出每个文件的**本地静态解析**（头部文档注释、导入 / 依赖、关键符号与行号）。
- **文件夹解析**：点任意文件夹行看概览（递归文件清单、子文件夹数、语言、体积）；点「讲解此文件夹」让模型结合**整个子树**的代码写一份职责说明，不需要另开一个根目录。
- **右半屏**：针对所选目录**及其所有子目录**的流式问答。每次提问自动带上递归目录结构与模块摘要；还可以 `@` 附带具体文件、把当前文件或选中的代码片段作为上下文。回答支持 Markdown、代码块复制、停止生成、清空对话。
- **代码地图**：一次性生成上手用架构总览（项目定位、模块职责、关键调用链、建议阅读顺序），并缓存。

## 安装

> 要发布到插件市场（dsh-market / 官方 Discover）？照着 [PUBLISHING.zh.md](PUBLISHING.zh.md) 走：`scripts/prepare-publish.mjs` 会完成改名、写仓库地址、生成目录条目。

在本机 profile 里安装这个目录（Plugins → Add plugin → 本地目录），或在 DSH 里让 agent 用插件管理工具安装：

```
plugin_manager install_bundle { "target": "<本目录绝对路径>" }
```

npm 包名与 GitHub 仓库名都是 `dsh-code-qa`。发布到 npm 之后也可以直接：

```
dsh plugin --profile web add dsh-code-qa
```

安装后左侧栏出现「代码问答」入口与图标，点击进入主面板。插件行 id 为 `code-workbench`（与包名无关，改名不影响面板和本地历史）。

## 使用

1. 在顶部路径框粘贴代码文件夹（回车或点「打开」），或点「浏览…」挑选；「工作区」「最近」里有快捷入口。
2. 左树选文件 → 看源码与静态解析；点任意文件夹行 → 看递归概览，子文件夹可以继续展开。
   左树顶部是**当前文件夹根节点**（显示名称与文件数），下面是它的各级子文件夹；找不到内容时会给「显示纯文本 / 清除筛选 / 重新扫描」的出口，第一次打开面板还会自动扫描第一个 DSH 工作区。
3. 「讲解此文件 / 讲解此文件夹 / 生成代码地图」调用当前默认模型流式生成，结果缓存在浏览器本地；生成完成后同一颗按钮变成「重新生成」，会跳过缓存重新流式输出（头部会标「来自缓存」）。
4. 右半屏提问：Enter 发送，Shift+Enter 换行；输入 `@` 可把某个文件加入上下文（最多 4 个）。
5. 在源码里划选若干行，会出现「已选中 N 行」操作条，可直接「用选中内容提问」。

## 数据与安全

- 文件读取全部由插件自己的宿主路由完成：路由要求已登录的 DSH 会话（`auth: 'required'`），未登录请求由 webServer 直接 401。
- 路由只读，没有写文件或执行命令的能力；所有路径都限制在「你在面板里选定（或 API 传入）的那个目录」内，并做真实路径校验，拒绝 `../`、绝对路径与指向目录之外的符号链接。
- **边界说明**：可选目录不受会话工作区强制，插件以宿主权限读文件。也就是说它是"给已登录用户用的只读文件浏览器"，不是安全沙箱；同源的其它脚本或第二个已认证 Peer 都能指定任意目录。需要更强隔离时，应把它限制到固定工作区。

## 语言支持（摘要）

- 常规：JavaScript/TypeScript、Python、Java/Kotlin/Scala、C#、C/C++、Go、Rust、Swift、Ruby、PHP、Lua、R、Julia、Shell/PowerShell、SQL、HTML/CSS/SCSS、Vue/Svelte、JSON/YAML/TOML、Markdown 等。
- **MATLAB**：`.m` 按文件内容判别是 MATLAB 还是 Objective-C（`function/classdef/%` 特征 vs `@interface/#import`），不会再把 MATLAB 误标成 Objective-C。静态解析覆盖 `%` 与 `%{ … %}` 文档头、`function [a,b] = name(...)`、`classdef`、`properties/methods/events/enumeration` 块、`%%` 分节与 `import pkg.*`；代码视图按 `%` 注释与 MATLAB 关键字着色。
- `.mlx`（Live Script）、`.slx`/`.mdl`（Simulink）、`.fig`、`.mat`、MEX 等是二进制/压缩格式，不进入可读文件表（会被扫描跳过）。
- 发送给模型的内容仅为：仓库结构摘要、你附带的文件、当前文件或选中的片段、以及你的问题。不会上传整棵目录的原始文本。

## 依赖与限制

- 需要宿主提供 `llm` 与 `agentDefaultModel` 服务，否则只能看本地静态解析，AI 讲解与问答会报错。
- 部分网关（如 `opencode-go`）要求请求头 `x-opencode-session`，缺少时网关直接返回 400 `MissingSessionID`。插件会给每次模型调用带上一个活动会话 id（没有活动会话时退回稳定的面板级 id），所以「讲解/代码地图/问答」在这些网关上也能用。
- 问答不使用伪造的 assistant 轮：多轮历史会折成「之前的对话」转录文本，和代码上下文一起放进同一条 user 消息。模型适配器读到缺少 `source/provider` 元数据的 assistant 消息时会直接报 `Cannot read properties of undefined (reading 'replayState')`，这条约束同时修掉了问答与追问。
- 面板顶部的「自检」会打印模型服务状态、实际使用的模型、会话 id，并做一次最小流式调用；讲解失败时先点它，报错原因会直接显示。
- 模型选择使用右侧下拉框，默认跟随 DSH 的当前默认模型。
- 扫描上限：5000 个文件、4000 个目录、9 层深度；跳过 `node_modules`、`.git`、`dist`、`__pycache__` 等目录与二进制文件；单文件读取上限 512 KB。
- 树视图默认最多渲染 900 个文件（可用过滤框缩小范围）。
- 对话与讲解缓存在浏览器 `localStorage`，按目录隔离；换浏览器或清理缓存后不保留。
- 大文件在源码视图最多渲染前 2600 行。

## 文件结构

```
package.json          # bundle 清单：dsh.bundle.patch + dsh.client
cordis.patch.yml      # 宿主行 code-workbench
lib/index.js          # 宿主半：HTTP 路由、文件扫描、模型流式调用（SSE）
lib/analyze.js        # 静态分析：语言识别、文档注释、导入、符号
lib/client.js         # 浏览器半：左侧栏入口 + 主面板（React，无外部依赖）
locale/{zh,en}.json   # 插件列表里的标题 / 描述
icon.svg              # 插件图标
scripts/selftest.mjs  # 静态分析自检
scripts/host-selftest.mjs   # 宿主路由集成自检（49 项）
scripts/render-smoke.mjs    # 浏览器半首屏渲染冒烟（18 项，含 React 垫片）
scripts/tree-render-test.mjs # 带数据渲染：扫描桩 → 目录树 → 点文件夹 → 点文件（13 项）
```

## 自检

```
node scripts/selftest.mjs        # 静态分析：语言/文档注释/导入/符号
node scripts/host-selftest.mjs   # 宿主半：扫描、读文件、越界拒绝、SSE 事件、错误分支
node scripts/render-smoke.mjs    # 浏览器半：模块加载、槽位注册、首屏渲染不抛异常
node scripts/tree-render-test.mjs # 带扫描数据的目录树渲染与点击流程
```

三个脚本都不需要启动 DSH，也不写任何业务数据；`host-selftest` 只读插件自身源码与一个临时目录，结束即清理。
渲染冒烟用最小 React 垫片执行 `lib/client.js`，覆盖首屏结构与文案，但不覆盖真实布局、二次渲染与主题配色。
