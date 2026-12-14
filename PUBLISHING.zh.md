# 上架到 DSH 插件市场（dsh-market / 官方 Discover）

市场本身不接收投稿。`dsh-market`、官方 **发现** 页、以及 `awesome-dsh-plugin.com` 读的是同一份目录：

- 目录仓库：`awesome-dsh-plugin/awesome-dsh-plugin`（`data/plugins/*.yml`，一个插件一个文件）
- 市场实时拉取：`https://awesome-dsh-plugin.com/plugins.json`
- 所以**唯一投稿渠道**是向目录仓库提一个「只加一个 YAML 文件」的 PR。给 dsh-market 仓库提条目没有用。

完整流程 = **① 发 npm 包（或 GitHub Release 预构建包）→ ② 建公开 GitHub 仓库 → ③ 给目录仓库提 PR**。

---

## 0. 本仓库已确定的参数（已执行）

| 项 | 值 |
|---|---|
| GitHub 仓库 | `https://github.com/zhong888165/dsh-code-qa` |
| npm 包名 | `dsh-code-qa`（未占用） |
| 目录条目文件 | `catalog-entry/zhong888165__dsh-code-qa.yml` → PR 中放到 `data/plugins/zhong888165__dsh-code-qa.yml` |
| 分类 | `ui` |
| 当前版本 | `1.3.0` |
| npm 发布状态 | ✅ 已发布（`latest = 1.3.0`，16 个文件，tarball 可下载） |
| 本机安装状态 | ✅ 已从 npm 注册表安装 `dsh-code-qa@1.3.0`（不再是 `link:` 本地链接） |
| 目录 PR | ⏳ 待仓库创建满 24 小时（仓库 2026-12-14 21:25 +08 创建） |

改名已经执行并重装完成：`package.json`、`cordis.patch.yml` 行名、`lib/client.js` 模块 id、`lib/index.js` 插件名都已是 `dsh-code-qa`；面板 id 仍是 `code-workbench`，本地历史与缓存不受影响。

## 0.1 包名冲突说明（当时的选择依据）

`dsh-code-workbench` 这个名字在 npm 上**已经被占用**（`FinalLawer/dsh-native-code-workbench`，另一个项目）。发布前必须二选一：

| 方案 | 包名 | 说明 |
|---|---|---|
| A（推荐） | `dsh-code-qa` | 未占用（2026-12-14 查为 404）；无需 scope，安装命令最短 |
| B | `@你的scope/dsh-code-workbench` | 保留原名但加 scope，需要 npm 账号已启用该 scope，发布时 `--access public` |

仓库名可以独立决定（例如 `dsh-code-qa`）；目录条目里的 `name` 是 `owner/repo`，与 npm 包名不必相同——npm 关联靠 `package.json` 的 `repository` 字段。

---

## 1. 准备发布元数据（一条命令）

```powershell
cd "D:\比测数据生成代码\dsh-code-workbench"
# 已执行（幂等，可重跑）：--owner zhong888165 --repo dsh-code-qa --npm-name dsh-code-qa --category ui
node scripts/prepare-publish.mjs --owner zhong888165 --repo dsh-code-qa --npm-name dsh-code-qa --category ui --dry-run
# 确认输出无误后去掉 --dry-run 真正执行
```

它会：

- `package.json`：改包名、写入 `repository/homepage/bugs`、去掉 `"private": true`、补 `publishConfig.access = public`、把 `LICENSE` 加进 `files`；
- `cordis.patch.yml`：宿主行 `code-workbench` 的 `name` 改成新包名（Loader 按包名解析）；
- `lib/client.js`：浏览器模块 id 改成新包名（`dsh-client-modules` 按包名挂载，必须一致）；
- `lib/index.js`：宿主插件 `name` 同步；
- 生成目录条目 `catalog-entry/zhong888165__dsh-code-qa.yml`（PR 时把这个文件放到 `data/plugins/` 下）。

改完名字后，本机已安装的旧 bundle 要卸掉再装：

```
plugin_manager remove_bundle dsh-code-workbench
plugin_manager install_bundle D:\比测数据生成代码\dsh-code-workbench
```

（面板 id `code-workbench` 不变，浏览器里的对话/缓存不受影响。）

## 2. 检查发布清单

```powershell
npm.cmd pack --dry-run
```

应当只看到：`package.json`、`cordis.patch.yml`、`lib/**`、`locale/**`、`icon.svg`、`README.md`、`LICENSE`、`scripts/**`。
本插件没有安装期脚本（无 `postinstall`/`prepare`），用户安装不会触发构建拦截，这是市场最欢迎的形态。

## 3. 发布到 npm

```powershell
npm.cmd login            # 浏览器/OTP 登录
npm.cmd publish --access public
```

注意事项（都实测过、会让人以为「装不上」）：

- **新包名第一次 `npm publish` 后可能先只留下一个 `0.0.0-stage` 占位**，几分钟后才是真正版本；国内镜像（npmmirror）可能更久仍显示占位。
- **`dsh plugin add <包名>` 不会装 24 小时内发布的版本**（pnpm 会静默选「满 24 小时」的最新版）。要立刻验自己的版本，写明确版本号：`dsh plugin add dsh-code-qa@1.2.1`。
- 不想发 npm 也可以走 GitHub Release 预构建包（目录条目加 `tarball:` 字段），但目录规范明确推荐 npm：安装快、免构建拦截、有下载统计。

## 4. 建公开 GitHub 仓库

要求（CI 自动检查）：

- **公开**仓库，默认分支已有 `package.json`；
- `package.json` 声明 **`dsh.bundle.patch`**（本项目已有；只有 `dsh.client` 不算可安装插件，是最常见的被拒原因）；
- 仓库**创建满 1 天**才能投目录（所以今天建仓库、明天再提 PR）；
- 给仓库加 **`dsh-plugin`** topic；
- 代码必须是真实的（占位/纯 README 不收）。

没有安装 Git 也可以直接用 GitHub 网页 **Add file → Upload files** 上传整个目录（跳过 `node_modules`）。装了 Git 则：

```powershell
cd "D:\比测数据生成代码\dsh-code-workbench"
git init -b main
git add .
git commit -m "feat: dsh code Q&A workbench"
git remote add origin https://github.com/zhong888165/dsh-code-qa.git
git push -u origin main
```

## 5. 提交目录条目（PR）

1. Fork `awesome-dsh-plugin/awesome-dsh-plugin`；
2. 新建 **一个文件**：`data/plugins/zhong888165__dsh-code-qa.yml`，内容直接复制 `catalog-entry/zhong888165__dsh-code-qa.yml`：

```yaml
url: https://github.com/zhong888165/dsh-code-qa
name: zhong888165/dsh-code-qa
category: ui
description:
  en: 'Split-pane code reader and Q&A workbench for DSH: a recursive folder tree with instant static digests and AI explanations on the left, and streaming questions about the whole folder (including every subfolder) on the right.'
  zh: 左右分屏的代码阅读与问答插件：左侧是递归目录树，带本地静态解析与 AI 文件/文件夹讲解；右侧针对整个文件夹（含全部子目录）流式提问。
```

规则（来自目录仓库 `contributing.md`）：

- 文件名必须等于 `url` 推出的 slug：`owner__repo.yml`（monorepo 子目录是 `owner__repo--packages-sub.yml`）；
- `url` 必须是 `https://github.com/owner/repo`；
- `category` 取固定集合之一：`agi ui usage theme model identity session memory tools wsl browser vision voice docs skill workflow git notify dev security remote market fun`。本插件建议 `ui`（偏代码阅读界面）；分类不准维护者会直接改，不会打回；
- 只有 `description.en` 必填、必须**单行**；含 `: ` 时必须加引号；
- 不要写注释、不要手改两个 README（README 由脚本生成）；
- 一个 PR 最多 3 条；
- 可选字段：`icon:`（GitHub 图床上的 png/jpg/jpeg/webp，矢量图不收，不写就用作者头像）、`tarball:`（GitHub Release 的 `.tgz`）；
- 截图可选：仓库根放 `screenshots.json`，列出 1–8 张仓库内图片路径（如 `{"screenshots": ["assets/shot-1.png"]}`）。

## 6. 收录之后

- 市场/发现页每天拉取一次 `plugins.json`，合并后一般一天内出现；
- 用户安装：`dsh plugin --profile web add dsh-code-qa`，或在 **Plugins → Discover** 搜索；
- 以后发新版只改 npm 版本即可，目录条目不用动；只有改 url、描述、分类才需要再提 PR；
- 定期扫描会移除归档/长期不更新的仓库，保持仓库活跃。

## 7. 发布前自查（本仓库已满足的部分）

- [x] `dsh.bundle.patch` + `cordis.patch.yml`（`- insert: [{ id, name }]`）
- [x] `dsh.client.platform: web`，浏览器半与包名同 id
- [x] `engines.dsh: ^0.3.0-rc.1`（运行版本 0.3.0-rc.1）
- [x] 无安装期脚本、无原生依赖
- [x] 中英双语标题/描述 `locale/en.json`、`locale/zh.json`
- [x] 图标 `icon.svg`（插件列表用；目录条目 icon 需要位图，可不填）
- [x] `LICENSE`（MIT）、`README.md`
- [x] 三套自检脚本可离线跑（宿主 49 项 / 首屏 25 项 / 带数据目录树 13 项）
- [ ] 仓库创建满 1 天 + `dsh-plugin` topic（需要你操作）
- [ ] npm 发布（需要你的 npm 账号）
