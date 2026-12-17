<p align="center">
  <img src="src/images/logo.svg" width="96" height="96" alt="Bilix Logo" />
</p>

<h1 align="center">Bilix</h1>

<p align="center">为哔哩哔哩（bilibili.com）网页端提供 MPV / uosc 风格播放器底栏与悬浮视频工具箱的浏览器扩展。</p>

<p align="center">
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/License-MIT-blue.svg" /></a>
  <a href="https://github.com/zerobiubiu/Bilix/releases"><img alt="GitHub Release" src="https://img.shields.io/github/v/release/zerobiubiu/Bilix?include_prereleases" /></a>
  <img alt="Chromium" src="https://img.shields.io/badge/Chromium-MV3-4285F4.svg" />
  <img alt="Firefox" src="https://img.shields.io/badge/Firefox-MV2%20%E9%99%8D%E7%BA%A7-FF7139.svg" />
  <img alt="Built with Extension.js" src="https://img.shields.io/badge/Extension.js-4.5-0065e6.svg" />
</p>

## 功能特性

### 播放器底栏

- MPV / uosc 风格独立底栏与时间线，保留 B 站原生播放/暂停、章节、清晰度、音量、设置、画中画、宽屏、网页全屏、全屏、番剧选集等入口。
- 时间线点击/拖动跳转，鼠标悬停显示视频帧缩略图预览（`/x/player/videoshot` 雪碧图）。
- 时间线滚轮快进/快退（每格 ±5 秒），居中倍速表（拖动/滚轮 0.1 步进，右键重置 1x）。
- 键盘控制：`←` / `→` 短按 ±1 秒，长按 0.3 秒进入临时 0.5x / 3.5x 倍速；数字键固定倍速，`-` / `=` ±0.1，`Backspace` 恢复 1x。
- 底栏原生倍速与字幕按钮由自定义倍速表与工具箱统一下载入口替代，其余原生控件继续保持可用。

### 悬浮工具箱

页面加载后仅在右侧显示一个可拖拽的 Bilix 悬浮图标；点击展开紧凑浮动面板，面板内包含：

- **顶部快捷操作**：截取当前画面、复制空降链接（`?t=` 时间戳）、听视频模式、显示网页全屏评论区。
- **视频信息**：下载高清封面，一键复制 `aid` / `bvid` / `cid`。
- **视频下载**：
  - 简单模式：一键选择清晰度，自动匹配最佳音视频轨并在扩展内无损混流为 MP4。
  - 高级模式：分别选择画面/音频编码轨、CDN 线路、仅画面/仅音频下载、`sidx` 区间切片、CDN 切换与失败 failover；默认过滤 PCDN（`mcdn`）线路。
  - 大文件：优先通过 File System Access 流式写入，支持 64 位 `mdat`、`v1` 时长与 `co64` 的超长视频单文件 remux；不支持 FSA 或超阈值的环境显式降级并提示 `curl` / `aria2c` 外部下载。
  - 合集批量下载：支持多 P 视频、UP 合集、`/list/<id>` 播单、番剧选集（以及登录后的稍后再看），逐项显示进度、支持取消与失败重试。
  - 文件名策略：可选按“视频标题”或“合集名称”命名；多项使用合集名时自动追加序号，避免同名覆盖。
- **字幕下载**：支持 CC / AI 字幕拉取与语言选择，导出 SRT / VTT / TXT / JSON。
- **设置**：浅色/深色/跟随 B 站主题、悬浮图标位置重置、字幕默认格式、PCDN 过滤、单文件混流体积上限、网页全屏评论区宽度、合集命名方式等，保存在本地 `chrome.storage.local`。

### 页面与兼容性

- 支持普通视频 `/video/`、番剧 `/bangumi/play/`、播单/合集 `/list/<id>` 与稍后再看 `/list/watchlater`（需登录且有播放器）。
- 支持分 P、番剧切集、推荐视频等 SPA 切页；切换时幂等重建宿主、刷新上下文并清理旧任务。
- Chromium 扩展基于 Manifest V3；Firefox 提供 Manifest V2 构建与显式能力降级（缺少 `offscreen` / File System Access 时收起对应能力，保留高级模式与命令回退）。
- 不包含弹幕加载、搜索、导出或发送功能，也不执行任何 B 站写操作。

## 安装

> **重要提示**：Chrome / Edge 稳定版会限制或禁用未上架 Chrome 应用商店的自签名 CRX。若安装 CRX 后提示“该扩展程序未列在 Chrome 应用商店中”且扩展无法启动，请直接使用下方「方式一：从 ZIP 解压加载」。这是浏览器的安全策略限制，不是扩展代码故障。

### 方式一：从 ZIP 解压加载（Chrome / Edge / Chromium，推荐）

1. 从 [Releases](https://github.com/zerobiubiu/Bilix/releases) 下载 `Bilix-v*-chrome.zip` 并解压到固定目录（不要删除该目录，后续加载与更新都需要它）。
2. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），开启右上角「开发者模式」。
3. 点击「加载已解压的扩展程序」，选择解压后的目录（其中包含 `manifest.json`）。
4. 刷新已打开的 B 站页面；右侧应出现 Bilix 悬浮图标。

### 方式二：安装 CRX（Chrome / Edge / Chromium）

前往 [Releases](https://github.com/zerobiubiu/Bilix/releases) 下载最新 `Bilix-v*.crx`：

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`）。
2. 打开右上角「开发者模式」。
3. 将下载的 `.crx` 文件拖入扩展管理页面，确认安装。
4. 打开任意 B 站视频页，右侧应出现 Bilix 悬浮图标。

> 说明：此 CRX 为项目自签名（CRX3，扩展 ID `egpfbfklhclhocehmmpjcoidcnanlbie`），未上架 Chrome Web Store。部分受管理环境或新版 Chrome 可能限制非商店 CRX 拖拽安装，此时请使用上方“从 ZIP 解压加载”方式。

### 常见问题：安装 CRX 后提示“未列在 Chrome 应用商店中”或扩展无法启动

这是 Chrome / Edge 对非 Chrome Web Store 来源扩展的安全策略，不是扩展代码错误。推荐处理步骤：

1. 打开 `chrome://extensions`（Edge 为 `edge://extensions`），移除已安装但被禁用的 Bilix。
2. 从 [Releases](https://github.com/zerobiubiu/Bilix/releases) 下载 `Bilix-v*-chrome.zip`，解压到固定文件夹。
3. 开启「开发者模式」→ 点击「加载已解压的扩展程序」→ 选择包含 `manifest.json` 的解压目录。
4. 确认扩展开关已启用后刷新 B 站页面。
5. 如果确实需要以 CRX 形式部署（例如企业内网），需要配置 Chrome/Edge 企业策略 `ExtensionInstallForcelist` 并自托管 HTTPS 的 CRX 与 `update.xml` 更新清单，或上架 Chrome Web Store（可选择“未列出 / Unlisted”发布）；例如 Chrome 命令行测试可配合 `--load-extension` 加载解压后的目录。

### 方式三：Firefox

Firefox 构建产物在 `dist/firefox`（Manifest V2）：

```bash
bun install
bun run build:firefox
```

打开 `about:debugging#/runtime/this-firefox` →「临时载入附加组件」→ 选择 `dist/firefox/manifest.json`。Firefox 下不提供 `offscreen` 与 File System Access 相关能力，部分下载路径会显式降级为高级模式/命令回退。

### 从源码构建

环境要求：Bun 1.4.x（`packageManager` 固定为 `bun@1.4.5`），Extension.js CLI 运行在 Node.js 22.12+。

```bash
bun install
bun run typecheck
bun test
bun run build:chrome       # 输出 dist/chrome
bun run build:firefox      # 输出 dist/firefox
bun run dev                # 开发模式（自动打开浏览器并热更新）
```

生成 CRX3 扩展包：

```bash
bunx extension build --browser=chrome --zip
bun run package:crx        # 读取 dist/bilix-<version>-chrome.zip，输出 dist/Bilix-v<version>-chrome.crx
```

`bun run package:crx` 仅使用 Node.js 内置模块生成并自检 CRX3 签名。首次运行会在 `.crx-key/bilix.pem` 生成 RSA 2048 签名私钥（已被 `.gitignore` 忽略）：

- **请备份该私钥**；后续版本必须复用同一私钥，才能保持扩展 ID 不变并让已安装用户顺利升级。
- 不要提交私钥或将其上传到 Release；只需要发布 `.crx` 和 `.zip`。

### GitHub Actions 自动打包发布

仓库已配置 `.github/workflows/release.yml`：

- 推送形如 `v1.2.3` 的标签时，自动执行类型检查、单元测试、构建 Chrome ZIP、读取仓库 Secret `CRX_PRIVATE_KEY` 生成 CRX3，并创建/更新对应版本的 GitHub Release，上传 `Bilix-v<版本>-chrome.crx`、`Bilix-v<版本>-chrome.zip` 与 `SHA256SUMS.txt`。
- 在 Actions 页面手动触发（`workflow_dispatch`）时只构建、签名打包并上传工作流 Artifact，不会创建 Release。
- 发布前需将 `.crx-key/bilix.pem` 转为单行 Base64 写入仓库 Secret：

```bash
base64 -w0 .crx-key/bilix.pem | gh secret set CRX_PRIVATE_KEY --repo zerobiubiu/Bilix
```

- 发版流程：同步更新 `src/manifest.json` 与 `package.json` 的版本号 → 提交并推送 `main` → 打标签并推送（如 `git tag v1.0.1 && git push origin v1.0.1`）。工作流会校验标签、`manifest.json` 与 `package.json` 版本一致。

## 使用说明

1. 安装后打开 B 站视频页（普通视频、番剧、合集或稍后再看）。
2. 页面右侧中下方出现 Bilix 图标，可拖动调整位置，位置会被记住；点击图标展开/收起工具箱。
3. 在工具箱中执行截图、复制空降链接、下载视频/合集、下载字幕或打开设置。
4. 视频播放器底部显示自定义 MPV 风格底栏；将鼠标移到时间线上可预览画面，滚轮可跳转时间，拖动或悬停倍速表调整速度。
5. 面板打开时点击 `Esc` 或右上角 `×` 关闭；点击面板外页面不会自动关闭，便于边看播放器边操作工具箱。

高清晰度（1080P 高码率 / 4K / 8K）、大会员内容、受试看限制的番剧清晰度由当前登录账号权限决定；未登录或非大会员时按接口实际返回的最高可用清晰度下载并提示。

## 权限与隐私

Bilix 为本地运行的只读增强工具：

- **不收集、不上报任何个人数据**，不包含统计、遥测或广告。
- **不发送弹幕、不发评论、不修改收藏/稍后再看/账号数据**，不调用 B 站写接口，不读取或导出 `SESSDATA`、`bili_jct` 等 Cookie 内容。
- 后台 Service Worker 仅通过浏览器自动携带的 B 站登录态请求只读元数据（如 `view`、`playurl`、字幕索引、缩略图索引）并遵守响应大小限制；所有数据仅用于当前页面功能。
- 权限说明：
  - `storage`：保存本地设置与悬浮图标位置。
  - `downloads`：调用浏览器下载保存视频、字幕与封面。
  - `offscreen`：在独立扩展文档中拉流并混流小/中体积视频与生成导出文件（Chromium）。
  - `declarativeNetRequestWithHostAccess`：为 B 站媒体 CDN 请求补充必要 `Referer` 头，解决防盗链 403。
  - Host 权限仅覆盖 B 站 API、字幕、封面与媒体 CDN 域名（`api.bilibili.com`、`*.hdslb.com`、`subtitle.bilibili.com`、`*.bilivideo.com`、`*.bilivideo.cn`、CDN 必要域名）；不申请 `<all_urls>`。
- 视频/字幕文件直接保存到用户本地，不经过任何第三方服务器。
- 完整隐私政策见 [PRIVACY.md](PRIVACY.md)。

## 项目结构

```text
.
├─ src/
│  ├─ background/          # MV3 Service Worker：只读 API 代理、DNR、offscreen 管理
│  ├─ content/             # MAIN world 桥接入口与 ISOLATED 内容脚本入口
│  ├─ core/                # 生命周期、SPA 路由、API/WBI、RPC、媒体解析/混流/切片、设置
│  ├─ features/
│  │  ├─ player-bar/       # MPV 风格播放器底栏、时间线、倍速表、缩略图预览
│  │  ├─ toolbox/          # 悬浮图标、浮动面板、设置与智能定位
│  │  ├─ quick-actions/    # 截图、空降链接、听视频、网页全屏评论区
│  │  ├─ video-info/       # 封面下载与 aid/bvid/cid 复制
│  │  ├─ media-downloader/ # 简单/高级下载、切片、流式 remux、合集批量下载
│  │  └─ subtitle-downloader/ # 字幕发现、解析与多格式导出
│  ├─ offscreen/workers/   # offscreen 内 Web Worker（mp4box 混流）
│  ├─ ui/                  # 设计令牌、图标、样式与共享 UI 基础
│  ├─ images/              # 项目 Logo 与各尺寸图标
│  └─ manifest.json        # 扩展清单（Extension.js 的唯一入口声明）
├─ pages/                  # Extension.js 特殊页面（offscreen 文档）
├─ scripts/package-crx.mjs # 无额外依赖的 CRX3 打包与签名自检脚本
├─ tests/                  # Bun 单元测试（媒体解析、混流、切片、路由、合集、缩略图等）
├─ docs/                   # 实测事实表、设计文档、变更记录与文档索引
├─ extension.config.js     # Extension.js 浏览器配置
└─ package.json
```

## 开发与测试

```bash
bun run typecheck          # TypeScript 严格检查
bun test                   # Bun 单元测试
bun run build              # 构建 Chromium 生产包（dist/chromium）
bun run build:chrome       # 构建 Chrome 生产包（dist/chrome）
bun run build:firefox      # 构建 Firefox 生产包（dist/firefox）
```

开发或修改 B 站页面交互前，请先阅读 [`docs/bilibili-surface.md`](docs/bilibili-surface.md)（真实页面探活事实表与开发红线）以及 [`docs/toolbox-design.md`](docs/toolbox-design.md)。更多历史决策与验证记录见 [`docs/README.md`](docs/README.md)。

## 已知限制

- B 站页面 DOM 与接口可能随时调整；未在实测表中记录的接口/选择器不会凭空假设，相关行为可能随站点更新暂时失效，欢迎提交 Issue 或 PR。
- 高清/4K/8K/大会员/试看内容受账号权限与站点策略限制；扩展不绕过登录、付费、DRM 或风控。
- 批量下载当前按条目顺序执行简单模式混流；超阈值大视频需单独使用流式保存或高级模式，不提供批量目录直写。
- Firefox 构建为显式降级版本：不可用 `offscreen` 与 File System Access 的部分能力会收起或回退到高级模式/外部命令。
- 自签名 CRX 不在商店分发；Chrome / Edge 稳定版可能提示“该扩展程序未列在 Chrome 应用商店中”并禁用扩展，此时请使用发行版 ZIP 通过“加载已解压的扩展程序”安装，这是最稳定的本地安装方式。
- 本项目与哔哩哔哩官方无关，仅供个人学习与自用；请遵守站点服务条款与内容版权，不要用于侵权行为。

## 贡献

欢迎提交 Issue 反馈 B 站页面变更或使用问题，也欢迎 Pull Request。提交前请确保：

```bash
bun run typecheck
bun test
bun run build:chrome
```

涉及 B 站页面交互的改动请同步更新 `docs/bilibili-surface.md` 的实测记录与必要的 `docs/changes/` 变更文档。

## 致谢

- 构建与开发基于 [Extension.js](https://extension.js.org)、[React](https://react.dev)、[TypeScript](https://www.typescriptlang.org/) 与 [mp4box.js](https://gpac.github.io/mp4box.js/)。
- 感谢 B 站社区开源项目（如 Bilibili-Evolved、BewlyCat、bili-dl 等）提供的公开协议与实现思路参考；本项目代码为独立实现，`.refs/` 参考仓库不随源码分发。

## License

[MIT](LICENSE) © 2026 zerobiubiu

Chrome Web Store 上架文案与权限说明见 [STORE.md](STORE.md)。
