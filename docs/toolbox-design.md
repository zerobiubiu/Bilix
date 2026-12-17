# B 站视频页工具箱设计文档

> 状态：**Phase 1 / Phase 2 / Phase 3 已全部实施；2026-12-17 完成入口交互重构；2026-12-18 移除弹幕功能、重新设计工具栏面板 UI，并完成播放器底栏模块融合、时间线缩略图预览与合集批量下载**（见 [`docs/changes/0007`](./changes/0007-工具箱悬浮图标与面板入口重构.md)、[`docs/changes/0011`](./changes/0011-工具箱重新设计与弹幕功能移除.md)、[`docs/changes/0013`](./changes/0013-播放器底栏模块融合与时间线缩略图预览.md) 与 [`docs/changes/0015`](./changes/0015-合集批量下载与命名策略.md)）；Phase 1 见 [`docs/changes/0004`](./changes/0004-Phase1-核心底座与工具箱.md)，Phase 2 见 [`docs/changes/0005`](./changes/0005-Phase2-视频下载-弹幕与网页全屏评论区.md)，Phase 3 见 [`docs/changes/0006`](./changes/0006-Phase3-切片下载-流式remux与多页面扩面.md)）
> 事实基线：[`docs/bilibili-surface.md`](./bilibili-surface.md)（2026-12-17 线上实测）
> 参考基线：`.refs/bewlycat`、`.refs/bilibili-evolved`、`.refs/bili-dl`、`.refs/bili-subtitle`、`.refs/bilibili-dm-block`；`.refs/bilibili-api-collect` 已归档且正文已清空，只作历史警示。`.refs/` 只读，禁止把第三方源码整文件拷入 `src/`。
> 标记约定：`[实测]` 来自站点事实表；`[参考]` 来自只读参考库；`[待实测]` 必须在编码前用受控浏览器/真实请求补证。

---

## 0. 目标、范围与去噪

### 0.1 保留的核心功能区

> 2026-12-18（`0011`）：弹幕功能已整体移除（含页面入口、设置项、RPC/Worker/核心编解码与测试）；下方历史设计段落中涉及弹幕的内容仅作存档，不再代表当前功能。当前工具箱视觉与信息架构以 `0011` 为准。

| 区块 | 保留的功能 | 交互与边界 |
| --- | --- | --- |
| 顶部快捷工具栏 | ① 截取画面 ② 复制空降链接 ③ 听视频 ④ 显示网页全屏评论区 | 去掉可见标题，改为四等分图标工具栏；按钮带 aria-label/title 与禁用/加载态；截图为当前帧 PNG；空降链接保留 `?p=`/路由，只重写 `?t=<整数秒>`；听视频采用「原生视频元素的音频聆听视图」（不新增流请求）；网页全屏评论区：不在网页全屏时点击在用户手势内触发原生 `.bpx-player-ctrl-web`，进入后展开评论区侧栏 |
| 视频信息区 | 高清封面下载；点击复制 `aid` / `bvid` / `cid` | 去掉可见标题，紧凑封面列（封面 + 下载封面按钮）与标题/芯片列；加载态使用骨架屏；信息来自当前播放上下文（URL + 校验后的页面状态 + `view` 接口）；复制成功用单条 Toast 反馈 |
| 视频下载区 | 简单模式：清晰度一键下载（含 1080P 高码率 / 4K / 8K 超长视频）；高级模式：仅画面 / 仅音频、切片区间下载、CDN 线路切换；合集批量下载（多 P / UP 合集 / 播单 / 番剧选集 / 稍后再看，支持视频标题或合集名称命名） | 标题与模式分段切换同行；简单说明压缩为单行提示；清晰度响应式网格；高级表单两列且 CDN 占满整行，切片放入浅表面分组块；点击清晰度按目标 `qn` 重新请求 playurl；合集按顺序逐项走 offscreen 混流任务，默认选中当前条目，命名策略按单/多项自动处理；默认过滤 PCDN；大文件不整文件入内存 |
| 字幕下载区 | 语言选择（含 AI 中文字幕）、格式选择（SRT / VTT / TXT / JSON）、下载按钮 | 语言、格式、下载三控件单行网格；使用可信链 + 匿名通道 + 归属校验；正文签名 URL 不缓存，403/404 重取一次 |
| 弹幕区 | 已移除 | 2026-12-18 按用户要求整体删除，不再包含任何弹幕加载/搜索/导出/发送者查询功能 |

### 0.2 明确剔除与替换

- **剔除**参考截图中的商业/第三方入口：「联系客服」「ACG助手官网」「点击反馈」等外部链接、客服二维码、官网跳转、任何统计/反馈请求。
- **底部**精简为：设置入口 + 版本号。版本号必须运行时通过 `chrome.runtime.getManifest().version`（或 browser 等价物）读取 `manifest.json`，禁止写死常量。
- **视觉升级**：保留紧凑分区与信息密度，但使用现代自用工具风格（中性色面 + 单一强调色、4/8px 级间距、细边框、清晰分组）。明暗主题支持「跟随 B 站」及手动浅/深色。
- **隔离**：全部扩展 UI 运行在 Shadow DOM；禁止使用 `rem`（站点根字号会污染）；重置继承样式；输入控件的键盘事件不冒泡触发 B 站快捷键。
- **只读边界**：本工具箱当前全部功能只读（GET/下载/本地复制）；不发送弹幕、不发评论、不改收藏/稍后再看，不调用任何 `bili_jct` 写接口。

### 0.3 需先补证的 `[待实测]` 清单（编码前置门禁）

| 项目 | 现状 | 必须在哪期前补证 |
| --- | --- | --- |
| 网页全屏 + 评论区布局（`.bpx-player-container[data-screen="web"]` 与评论祖先/阴影结构） | 评论区宿主 `bili-comments` 与 open shadowRoot `[实测]`；内部选择器与全屏布局 `[待实测]` | Phase 1 调研 / Phase 2 实现前 |
| `playurl` DASH 项的 `SegmentBase` 字段名、初始化/索引区间与 `sidx` 可用性 | 参考库无此字段样本；`[待实测]` | Phase 2 切片前 |
| 高清/4K/8K 的 `playurl` 返回结构、清晰度门槛、`fnval=4048` 行为，以及 `accept_quality` / `support_formats` 字段与「单次响应是否只含请求 `qn` 的流」 | 音频 WBI 拉取 `[参考验证]`；视频清晰度全量 `[待实测]` | Phase 2 下载实现前 |
| 全量弹幕接口：主路径探活 `/x/v2/dm/web/seg.so`（Protobuf 分段，含是否需 WBI/签名、分段数与返回结构），兜底 `x/v1/dm/list.so`（XML 明文/deflate 编码、完整性与体积） | 主路径 `[待实测]`；`list.so` `[参考]` `.refs/bili-dl/src/media/danmaku.ts:67-76` | Phase 2 弹幕加载前 |
| 番剧/合集/稍后再看页面的当前媒体上下文解析（ep → aid/bvid/cid） | 番剧页无 `__INITIAL_STATE__`、无 `#playerWrap` `[实测]`；具体解析路径 `[待实测]` | Phase 2 扩面到番剧前 |
| 内容脚本直接 `fetch` 媒体 CDN 的 CORS 现状，以及 DNR 添加 Referer / CORS 响应头的可行性 | `[待实测]` | Phase 2 下载 Phase 开始前（先做最小 spike） |
| 后台 Service Worker 带 host 权限 fetch 时登录 Cookie 是否随请求携带 | `[待实测]` | Phase 1 API 代理前 |
| Chrome `runtime` 消息二进制限制下的 offscreen Blob URL + `downloads` 下载、`WORKERS` offscreen reason | 浏览器/API 约束 `[待实测]` | Phase 2 小文件混流前 |
| 页面 CSP 是否允许 blob Worker（若需要 page-context Worker） | `[待实测]` | Phase 3 大文件流式混流前 |
| `bwp-video` WASM 灰度播放器内部结构与控制器 | 当前页面均 0 命中 `[实测]`；适配思路 `[参考]` | 灰度命中或 Phase 1 适配层预留 |

---

## 1. 目录与模块边界（目标结构；Phase 1 已落地核心底座与工具面板）

```text
pages/                              # Extension.js 特殊目录（项目根，与 package.json 同级）
├─ offscreen.html                   # offscreen 文档入口
└─ offscreen.ts                     # 字幕/封面直取 + Blob URL 交后台下载
src/
├─ manifest.json                    # 唯一入口声明；Extension.js 编译 world=MAIN、background、pages/
├─ content/
│  ├─ scripts.tsx                   # ISOLATED 入口：启动核心运行时与 FeatureRegistry
│  └─ main-world.ts                 # MAIN 入口：history 包装 + window.player 受限桥接宿主
├─ core/
│  ├─ runtime/
│  │  ├─ featureScope.ts            # FeatureScope 定义、生命周期、幂等挂载/销毁
│  │  ├─ featureRegistry.ts         # 按路由/页面类型/锚点匹配 feature
│  │  ├─ routeWatcher.ts            # URL 规范化、SPA 身份去重、锚点重建监听
│  │  └─ pageContext.ts             # 当前媒体上下文解析与缓存（bvid/aid/cid/p/ep/title/cover/route）
│  ├─ bridge/
│  │  ├─ protocol.ts                # MAIN↔ISOLATED 强类型请求/响应/事件契约
│  │  ├─ mainHost.ts                # 运行在 MAIN，执行白名单命令
│  │  └─ isolatedClient.ts          # 运行在 ISOLATED，request/响应关联、超时与中止
│  ├─ shadow/
│  │  ├─ mounter.ts                 # 单实例 Shadow host、slot 管理、幂等与销毁
│  │  ├─ slots.ts                   # playerOverlay / pagePanel / toolboxSection 等插槽
│  │  ├─ theme.ts                   # 跟随 B 站 bili_dark + prefers-color-scheme + 手动态
│  │  └─ inputIsolation.ts          # composedPath 输入豁免与按键隔离
│  ├─ api/
│  │  ├─ client.ts                  # BiliApiClient：上下文、播放流、字幕、弹幕、用户卡
│  │  ├─ transport.ts               # 后台代理 RPC 传输（含同源页面 fetch 降级通道）
│  │  ├─ wbi.ts / md5.ts            # WBI 签名、密钥缓存、错误刷新
│  │  ├─ endpoints.ts               # 路径、参数与响应类型/校验
│  │  └─ errors.ts                  # 统一错误码（未登录/风控/签名失效/无权限）
│  ├─ rpc/
│  │  └─ protocol.ts                # content↔background↔offscreen 的 RPC 类型与校验
│  ├─ download/
│  │  ├─ fileSink.ts                # File System Access 流式写入、取消、进度
│  │  ├─ rangeFetcher.ts            # Range 分片、206 校验、重试与 CDN failover
│  │  └─ filename.ts                # 文件名清洗与生成
│  └─ storage/settings.ts           # chrome.storage.local 设置 schema/默认值/同步
├─ background/
│  ├─ index.ts                      # MV3 SW（Firefox MV2 后台）入口：监听器顶层注册
│  ├─ proxy.ts                      # 白名单只读 API 小体积元数据代理；不承载全量弹幕/字幕正文/媒体
│  ├─ offscreenManager.ts           # 单实例 offscreen 创建/复用/空闲关闭
│  └─ dnr.ts                        # 动态 DNR：Referer 等请求头规则（Phase 1 实现）
├─ offscreen/                       # 目标目录：Phase 2/3 Worker 任务路由与 Worker 入口
│  └─ workers/                      # 仅在 offscreen 页内创建的 Worker 入口
│     ├─ danmaku.worker.ts          # 全量解析/搜索、CRC32 彩虹表、ASS/XML 生成
│     ├─ subtitle.worker.ts         # 排序/去重、SRT/VTT/TXT/JSON 转换
│     └─ mux.worker.ts              # mp4box 小文件/中等文件混流计算
├─ features/
│  ├─ player-bar/                   # 现有 `src/content/bilibili/` 迁入，保留原功能
│  ├─ toolbox/                      # 工具箱壳：悬浮图标（拖拽/位置持久化）、智能定位浮动面板、分区组合、头部设置/关闭、footer 设置/动态版本
│  ├─ quick-actions/                # 截图、空降链接、听视频、网页全屏评论区
│  ├─ video-info/                   # 封面下载、aid/bvid/cid 复制
│  ├─ media-downloader/             # 清晰度/高级模式/切片/CDN/流式下载与混流
│  ├─ subtitle-downloader/          # 字幕解析链、语言/格式与导出
│  └─ danmaku/                      # 完整弹幕、过滤、导出、发送者查询
├─ ui/
│  ├─ tokens.css                    # 浅/深色 CSS 变量（全部 px/em，无 rem）
│  ├─ primitives/                   # Button/IconButton/SegmentedControl/Select/TextField/Progress/Toast 等
│  ├─ icons/                        # 本地内联图标，不引第三方字体
│  └─ panel/                        # 面板布局与共享视觉组件（纯展示，不含业务逻辑）
└─ src/content/scripts.tsx 仅保留薄引导；原 src/content/bilibili/ 已迁入 src/features/player-bar/ 并删除
```

> 实现约束：B 站 `#app` / `.left-container` 处于 Vue 管理树中，直接向 `.left-container` 子级插入外部宿主会引发 Vue 补丁错误并破坏 SPA 点击。工具箱宿主统一挂在 `document.body`（Vue 树外），采用 `position: fixed; inset: 0; pointer-events: none` 的全视口 Shadow DOM 浮层；已彻底移除视频下方内联占位面板、`#arc_toolbar_report` 几何定位、对 `#v_desc` 注入 `margin-top` 的占位 Hack、播放器底栏“工具箱”按钮，以及“普通视频内联 vs 番剧/合集浮动”的双模式分支。所有支持页面统一使用同一套可拖拽悬浮图标 + 点击展开的紧凑浮动面板。
>
> Phase 2 探活调整：DNR 仅需媒体域请求头 Referer（实测 ISOLATED Range 206 无 ACAO 也可读，无需 CORS 响应头；manifest 需声明媒体 CDN host 权限）；`playurl` 的 `SegmentBase` 键为 `Initialization`/`indexRange`，`support_formats` 权限字段为 `can_watch_qn_reason`/`limit_watch_reason`；网页全屏评论区采用纯 `document.head` CSS + `html` 类名收缩 `#bilibili-player.mode-webscreen` 并固定定位 `#commentapp`（z-index 高于 100000），不搬移 Vue DOM；全量弹幕以 `/x/v2/dm/web/seg.so` 为主路径、`/x/v1/dm/list.so` 明文 XML 为兜底。

### 1.1 `core/` 职责与 FeatureScope 契约

`core/` 只放跨功能平台能力，不放具体业务。核心接口：

```ts
type PageKind = 'video' | 'bangumi' | 'playlist' | 'watchlater' | 'home' | 'search' | 'space' | 'other'
type AnchorKey = 'playerContainer' | 'primaryArea' | 'video' | 'comments' | 'pagePanelSlot'

interface FeatureDefinition {
  id: string
  scope: {
    pageKinds?: PageKind[]
    route?: (route: RouteInfo) => boolean
    anchors?: AnchorKey[]
  }
  mount(ctx: FeatureContext): () => void
}

interface FeatureContext {
  id: string
  pageKind: PageKind
  route: RouteInfo                 // normalizedPath、bvid、p、ep、list 参数等
  signal: AbortSignal              // 卸载/切页统一中止
  generation: number               // 防止旧响应写入新上下文
  bridge: BiliBridgeClient
  api: BiliApiClient
  media: MediaAdapter | null       // video / bwp-video + MAIN player 快照
  slots: UiSlots                   // playerOverlay / pagePanel / toolboxSection
  settings: SettingsStore
  toast: ToastApi
}
```

生命周期规则（解决 SPA 与 DOM 重建）：

1. `RouteWatcher` 监听 MAIN 转发的 `pushstate/replacestate`（`queueMicrotask` 后读取 URL），以及 `popstate`、`hashchange`、`pageshow`；先按「规范化路径 + bvid/p/ep」生成 `identityKey` 去重，忽略仅 `t`/`spm_id_from` 等查询参数变化；剥离多语言路径前缀（`en/ja/zh-hant/...`，与站点事实表 §1.1 对齐）。
2. `FeatureRegistry` 根据 `scope` 计算挂载集合；同一 feature 同一时刻最多一个 scope；路由身份变化时先 `dispose()` 再 `mount()`；旧 scope 的 `AbortController.abort()` 后其所有监听、观察器、rAF、请求、Shadow root、RPC 任务一律清理。
3. 同一路由内播放器 DOM 被站点重建（`.bpx-player-container` 节点被替换）时，锚点监听只重挂依赖新锚点的 feature；只是 `data-screen`/`data-ctrl-hidden` 属性变化时**不重挂**，由 feature 自身样式/监听响应（避免破坏现有底栏）。
4. 非播放器全站功能复用同一契约：未来首页卡片/搜索页增强只需在 `scope.route/pageKinds/anchors` 中声明，即可获得 SPA 生命周期、Shadow 宿主、设置与清理，不需要改核心。
5. 幂等挂载：每个宿主带稳定 `data-bilix-root` 标识；重复触发同步更新而非追加；不跨路由缓存 `video`/容器引用；`document_start` 早期需要的能力（如未来 Web Audio 绑定）另设独立生命周期，不在 feature scope 里反复创建。

`pageContext.ts` 的上下文解析：

- 支持页面类型先按事实表 §1.1：`/video/BV|av`（含 `?p=`）、`/bangumi/play/ep`（`ss` 待实测）、`/list/watchlater`（登录后播放页待实测）、`/list/ml*`、`/medialist/play/*`、`/cheese/play/*` 等；`/list/` 无子路径是 404，不能挂载；`/watchlater/list` 非播放页。
- 普通视频：URL 的 `bvid + p` 为权威键；仅当页面内对象的 `bvid` 与当前 URL 一致且 `pages` 严格命中当前 `p` 时才采用零请求结果，否则回退 `GET /x/web-interface/view?bvid=`；`p>1` 时禁止用顶层 `cid` 或 P1 兜底（参考 `.refs/bili-subtitle/src/resolvers/video-context.js`）。SPA 后的旧 `__INITIAL_STATE__` 必须丢弃（`[实测]` 已证实过期）。
- 番剧：当前页无 `__INITIAL_STATE__`；优先从 MAIN bridge 读取 `window.player.getMediaInfo()/getSession()` 等实测存在的方法并结合 URL 的 `ep` 解析，API 路径待 Phase 2 前探活补证；上下文解析失败时只禁用依赖媒体 ID 的区块并显示原因，绝不拿上一个视频的 ID。
- 所有上下文请求带 `signal` 与 `generation`；旧 generation 的响应直接丢弃。

### 1.2 `background/` 与 `offscreen/` 边界

- `background/`（SW）：仅做**短生命周期、小载荷**事务：
  - `proxy.ts`：固定白名单只读 API **小体积元数据**代理（`api.bilibili.com` 指定路径：nav/view/playurl/player wbi v2/dm view/subtitle web view/card 等），附加 WBI 签名（需要时）、浏览器自动 Cookie、Referer；校验 `sender.id`/`sender.url`（仅 B 站页面 content script）、限制响应大小（仅小元数据，超限报错而非截断）；错误统一映射，日志脱敏。**全量弹幕 XML、字幕正文 JSON 不走此代理**。
  - `offscreenManager.ts`：按需创建/复用唯一 offscreen 文档（并发调用合并为一个创建 Promise，创建前检查已有文档）；不保存任务数据权威状态。
  - `dnr/`：静态规则集 + 必要的动态规则更新；只作用于 B 站 API/媒体 CDN 域名与明确的 `resourceTypes`，不拦截站点主文档导航。
- `offscreen/`：Chrome MV3 的常驻计算与**大载荷获取**宿主。持有 Web Worker、全量弹幕数据集、CRC32 表、字幕/弹幕导出任务和小文件混流任务；**直接 fetch 全量弹幕 `dm/list.so`、字幕正文 `subtitle_url` 等大体积响应**（扩展 Origin + `host_permissions` 绕过 CORS，DNR 添加 Referer），并在本地解压/解析，只向内容脚本回传分页/摘要 JSON；`pages/offscreen.html` 由 Extension.js `pages/` 规则编译。任务以 `jobId` 标识，支持取消/进度查询；仅在无活跃任务时空闲关闭。内容脚本通过带 `target: 'offscreen'` 的 RPC 访问，SW 只负责必要时确保文档存在。
- **Chrome 扩展消息约束**：`chrome.runtime` 消息在 Chrome 使用 JSON 序列化，不依赖跨上下文传输 `ArrayBuffer`/`Blob`/`FileSystemHandle`。二进制密集任务必须与数据源在同一上下文完成，跨上下文只传 JSON 摘要/状态；大文件写盘由内容脚本的 `FileSystemWritableFileStream` 负责。

### 1.3 `features/` 模块边界

| 模块 | 职责 | 依赖边界 |
| --- | --- | --- |
| `player-bar/` | 现有 MPV/uosc 风格底栏、滚轮进度、长按倍速；从 `src/content/bilibili/` 迁入 | 只依赖 core runtime/shadow/media 与 ui；迁移后旧实现删除；行为不回归 |
| `toolbox/` | 工具箱壳：可拖拽悬浮图标（位置持久化/视口钳制）、智能防溢出浮动面板、默认收起与关闭策略、分区注册、头部设置/关闭、页脚设置入口与运行时版本号 | 组合其他 feature 的 section 组件，不实现具体业务；不改动已验收业务内核 |
| `quick-actions/` | 截图、空降链接、听视频、网页全屏评论区切换 | 使用 `media`、`pageContext`、shadow overlay 插槽 |
| `video-info/` | 封面高清下载、aid/bvid/cid 展示与复制 | 使用 `pageContext` 与 `download`/剪贴板 |
| `media-downloader/` | 清晰度可用性、简单/高级模式、合集批量下载、Range 流式下载、CDN 选择、SegmentBase/sidx 切片、混流 | 使用 core api/download；合集解析与命名纯函数放 `core/runtime/collection.ts`，列表加载与批量排队放本 feature；worker 逻辑放 `offscreen/workers/` 或页面 worker 模块，由本 feature 提供纯算法 |
| `subtitle-downloader/` | 多策略字幕发现、归属校验、正文解析与格式导出 | 使用 core api 与纯转换函数；无 UI 外部链接 |
| `danmaku/` | 按需加载全量、关键词过滤、XML/ASS 导出、sender CRC32 查询 | 使用 core api、offscreen 任务与本地校验；候选核验带限流缓存 |

- 禁止 feature 之间互相 import；跨 feature 共享内容下沉到 `core/` 或 `ui/`。`ui/` 只提供设计令牌、原语、图标和面板布局，不 import `features/` 或 `core/api`，不写业务状态；业务 section 由各自 feature 导出，由 `toolbox` 组合。
- 现有 `player-bar` 迁移采用 clean cutover：新入口接管后删除 `src/content/bilibili/`，不允许两个 `data-bilix-*` 根同时挂载。

### 1.4 计划中的 manifest 变化（仅设计，本轮不改）

| 声明 | 目的 | 注意 |
| --- | --- | --- |
| `background`：Chromium `service_worker` + Firefox `scripts` | API 代理、DNR、offscreen 管理 | MV3 监听器必须顶层同步注册 |
| `content_scripts` 新增 MAIN world 入口（`world: "MAIN"`，旧 Firefox 用 browser-specific 前缀 + 隔离兜底） | `window.player` 受限桥、history 包装 | MAIN 无任何 `chrome.*` API；默认隔离世界，仅必要页面对象放 MAIN |
| `permissions`: `storage`、`offscreen`、`downloads`、`declarativeNetRequestWithHostAccess` | 设置、计算宿主、降级下载、请求头改写 | `declarativeNetRequestWithHostAccess` 仅配合 host 权限用于 modifyHeaders；不需要 `cookies` 权限（不主动读/导出 Cookie） |
| `host_permissions`: `api.bilibili.com`、`*.hdslb.com`、`subtitle.bilibili.com`、`*.bilivideo.com`、`*.bilivideo.cn` 及实测 CDN 必要域 | 后台代理、offscreen 直取全量弹幕/字幕正文、DNR 媒体头改写 | 逐项按实测 playurl/CDN/字幕域名结果最小化；未知域名需走可选授权或降级，不用 `*://*/*` 兜底 |
| `declarative_net_request.rule_resources` 静态规则 | 媒体/API Referer 与必要 CORS 响应头 | 规则只匹配明确域名与 `xmlhttprequest`/`media`/`other` 等资源类型，不碰 `main_frame`/`sub_frame` |
| `pages/offscreen.html` | Extension.js 编译 offscreen 页 | Chrome 只有一个 offscreen 文档；Firefox 无 `chrome.offscreen`，需降级 |

---

## 2. 数据流与 MV3 运行载体划分

### 2.1 载体矩阵

| 载体 | 运行内容 | 明确不做 |
| --- | --- | --- |
| **MAIN world** (`content/main-world.ts`) | 包装 `history.pushState/replaceState` 派发路由事件；读取 `window.player` 实测存在的白名单方法（播放控制、`getMediaInfo`、`readFrameAsDataURL`、`danmaku.getDanmakuX` 等）；回传当前 `video` 状态快照 | 不持有扩展权限；不 fetch 站点 API；不接受任意字符串/代码执行；不把 `chrome.*` 暴露给页面 |
| **ISOLATED content script** | `FeatureScope`/SPA/上下文；Shadow DOM UI；用户手势（`showSaveFilePicker`）；大文件 `fetch`+`FileSystemWritableFileStream` 流式写盘；轻量 DOM 读取；与 background/offscreen RPC；取消与进度节流 | 不做整文件 `ArrayBuffer` 拼接；不承担 CRC32 表初始化等重 CPU；不把媒体/全量弹幕/字幕正文载荷塞进 `chrome.runtime` 消息 |
| **Background Service Worker** | **仅小体积元数据**只读代理（nav/view/playurl/字幕元数据/card 等 JSON/文本，WBI、自动 Cookie、响应校验）；静态/动态 DNR；offscreen 存活性管理；短时任务路由 | **绝不**承载长下载、媒体流、混流、大缓冲、**全量弹幕 XML、字幕正文 JSON**；休眠后状态不丢靠 storage/offscreen，不靠 SW 内存 |
| **Offscreen Document (Chromium)** | 计算与大载荷宿主：直接 fetch 全量弹幕/字幕正文并本地解压解析；Web Worker 池/任务路由；全量弹幕数据集与关键词查询；CRC32 反查表与 ASS/XML 导出；小/中文件「拉流—混流—产出 Blob URL」闭环并交 `chrome.downloads.download` 保存 | 不接收跨上下文的 `FileSystemHandle`/大 `ArrayBuffer`；完整大载荷与合成文件不回传内容脚本；持久状态需可重建 |
| **Web Worker**（offscreen 内，或经探活允许的 page-context blob Worker） | CRC32 彩虹表反查；弹幕解析/筛选/导出；字幕格式转换；`mp4box.js` 解封装/混流计算；大文件流式写作时的增量 MP4 解析/元数据计算 | 不直接操作 DOM；文件写盘与大缓冲归其宿主上下文 |
| **File System Access 写入器（ISOLATED）** | `showSaveFilePicker()` 获取句柄；`response.body.getReader()` 分块 → `writable.write()`；完成后 `close()`；取消 `abort()` | 不在内存累积全文件；不跨上下文传句柄 |

#### 载荷获取边界（关键闭环）

| 数据类型 | 发起方 | 传输/处理规则 |
| --- | --- | --- |
| 小体积元数据：`nav`、`view`、`playurl`、`player/wbi/v2` 字幕元数据、`dm/view` 字幕元数据、`subtitle/web/view` protobuf 元数据、`card` | Background 代理 | 仅小 JSON/文本/元数据，设响应大小上限，超限报错；内容脚本经 `core/api` 调用 |
| 全量弹幕：主路径 `x/v2/dm/web/seg.so`（Protobuf 分段，参数/签名以实测为准），兜底 `x/v1/dm/list.so` | **Offscreen 直接 `fetch`** | 扩展 Origin + `host_permissions` 绕过 CORS，DNR 加 Referer；在 offscreen/Worker 内解压/解码并持有数据集；内容脚本只收分页/计数/结果摘要 JSON |
| 字幕正文 JSON：`subtitle_url` | **Offscreen 直接 `fetch`** | 同上；解压/排序/去重/格式转换在 offscreen 完成；403/404 时由 offscreen 通知内容脚本，经 background 重新获取**小体积元数据**后重试一次；完整正文不跨 `chrome.runtime` 消息，不经过有大小上限的 background 代理 |
| 媒体下载流（视频/音频） | ISOLATED 内容脚本（FSA 流式写盘）或浏览器 `downloads`；小/中文件混流由 Offscreen 直接拉流 | **避免 MV3 IPC 传输大体积视频二进制**：`chrome.runtime` 消息存在 JSON 序列化开销且单条约有 64 MiB 限制，严禁在 content/offscreen/SW 间搬运视频分片或合成后大 Blob。必须保持「拉流—处理—落盘」同源闭环：① 小/中文件自动混流在 offscreen+Worker 中直接拉流、混流，产出 `Blob URL` 直接交 `chrome.downloads.download` 保存，不回传内容脚本；② 大文件 FSA 流式写盘完全在 ISOLATED 内配合 DNR 响应头（CORS + Referer）闭环完成；③ 若需扩展页面级下载/文件选择器，Phase 3 按需引入扩展独立页 / SidePanel 承接，不通过 runtime 消息转发二进制 |

**降级边界**：Chrome 使用 offscreen 直取并解析大载荷；Firefox/无 offscreen 环境时，将全量弹幕/字幕正文的直接 `fetch` 与解析留在内容脚本侧（或 Firefox MV2 后台页），同样不经过带大小上限的代理，不把大载荷塞进消息通道。

为什么这样切分：
- **规避 SW 休眠**：SW 只做每条消息的短事务，长任务（弹幕计算、CRC32、混流）在 offscreen 文档持续执行；任务状态权威在 offscreen，内容脚本通过 RPC 查询进度/取消。即使 SW 随后休眠，offscreen 任务不被中断，下一条消息会重新唤醒 SW；SW 恢复后也不依赖丢失的内存状态。
- **规避内存 OOM**：流式下载只在 ISOLATED 中保留当前分块与进度状态；`FileSystemWritableFileStream` 逐块落盘并有背压；大文件混流只保留样本索引表（每个 sample 的 offset/size/dts/cts/sync，量级为 MB），媒体载荷直接落盘；不构造全量 `Blob`。
- **跨上下文二进制限制**：Chrome runtime 消息使用 JSON 序列化并存在约 64 MiB 单条限制，不能把媒体分片或合成后的大 Blob 在 offscreen/SW/content 间传输。因此：
  - CRC32/弹幕筛选 = 紧凑 JSON 输入/输出，放 offscreen worker 最合适；
  - 字幕导出/小文件混流 = 完整过程在 offscreen 内完成并保持「拉流—处理—落盘」同源闭环；小/中文件混流直接在 offscreen 拉流并产出 `Blob URL` 交 `chrome.downloads.download` 保存，**不回传内容脚本**（`[待实测]`），失败时仅回传小文本结果；
  - 大文件下载 + 流式写盘 = 数据流全部留在 ISOLATED（`fetch` + FSA，配 DNR 的 CORS + Referer 响应头），增量解析若需 Worker，则使用与数据同上下文的方式（经 CSP 探活后的 page-context Worker；否则时间切片的主线程增量解析）；若未来需要扩展页面承接写入，Phase 3 再引入扩展独立页 / SidePanel。

### 2.2 MAIN ↔ ISOLATED 强类型桥

- 传输：`window.postMessage`，消息带固定命名空间、`direction`、`requestId`、`command/event` 和 payload；两端只接受 `event.source === window` 且 `event.origin === location.origin` 的消息；每个请求有超时与取消（回应 `requestId` 生成 AbortSignal）。
- 协议：`core/bridge/protocol.ts` 定义可辨识联合（discriminated union）+ 运行时轻量校验；MAIN 和 ISOLATED 均编译该协议文件；拒绝未知命令/字段类型不符的消息。
- 白名单命令（对应 `docs/bilibili-surface.md` §3.2 实测存在的方法，严禁调用不存在的属性）：
  - `player.getState` → `{currentTime, duration, paused, playbackRate, quality}`（内部用 `getCurrentTime/getDuration/isPaused/getPlaybackRate/getQuality`）；
  - `player.play/pause/seek/setRate`（仅在用户操作或现有底栏行为驱动时调用；优先直接控制 DOM `video`，`window.player` 作为兜底）；
  - `player.captureFrame` → `readFrameAsDataURL`（截图失败/不可用时的兜底）；
  - `player.getContextHint` → `getMediaInfo()` / `getSession()` 中与当前媒体相关的只读字段（用于番剧等上下文补证，字段白名单 `[待实测]`）；
  - `danmaku.getVisible` → `danmaku.getDanmakuX()` 可见弹幕读取（内部结构 `[待实测]`，仅用于补充发送者查询，不替代完整弹幕源）；
  - `route.changed` 事件：MAIN 包装 `history.pushState/replaceState` 时派发事件后再调用原生方法；ISOLATED 收到后在微任务读取新 URL（参考站点事实表 §1.3）。
- 安全边界：MAIN 桥不执行页面传入的任何代码/URL/命令；页面脚本即使伪造 `postMessage`，也只能得到白名单只读响应或被 ISOLATED 丢弃；ISOLATED 永不把页面消息原样转给 background 代理；所有 API 请求由 core 客户端构造白名单参数。

### 2.3 下载大文件的数据流

```text
用户点击「下载」 (ISOLATED 手势)
  └─ 立即 showSaveFilePicker() 取得句柄 (取消则静默结束，避免丢失用户激活)
  └─ core/api 解析 playurl (background 代理，最新签名 URL，不缓存；清晰度按钮列表来自 accept_quality/support_formats，点击目标清晰度时按该 qn 重新请求)
  └─ 选轨：目标 qn 对应轨道 → 视频轨 + 音频轨（校验响应实际清晰度；默认 H.264/AAC 兼容优先，可选 HEVC/AV1 需实测支持）
  └─ CDN 候选：baseUrl + backupUrl[] 去重；默认过滤 mcdn(PCDN)；按厂商顺序与探针选择
  └─ 内容脚本 fetch(url, { Range: bytes=a-b, credentials: 'omit', signal })
       └─ DNR 添加 Referer 与（若探活需要）CORS 响应头；校验 206，非 206 不缓冲整包
       └─ response.body.getReader() 分块 → FileSystemWritableFileStream.write() 背压落盘
       └─ 进度节流上报 UI；403/410 刷新 playurl 后重试一次；分片失败切换 CDN；取消中止 fetch + abort writable
```

输出策略：

| 场景 | 输出 | 策略 |
| --- | --- | --- |
| 仅画面 / 仅音频 | 单个 fMP4 容器（初始 segment + 媒体 segment），扩展名 `.mp4` / `.m4a` | 流式直写，不混流、不整文件入内存；播放器可识别 fragmented MP4 |
| 普通清晰度/中小文件 + 音视频合成 | 单个普通 MP4（fast-start 或 moov 在后） | 小/中阈值（如总大小 ≤ 300 MB 且设备内存允许，可在设置中收紧）在 offscreen+Worker 内**直接拉流**并混流；产出 `Blob URL` 直接交 `chrome.downloads.download` 保存（`[待实测]`），不回传内容脚本、不走 runtime 消息传二进制；失败回退分轨下载 |
| 4K/8K 超长视频 + 音视频合成 | 单个普通 MP4 | **流式 remux**：Range 读取 init/index 建立分片/样本计划；按时间交错取媒体分片，载荷直接写入目标文件 mdat，内存只留样本表；结束后写入 `moov`（version 1 duration + `co64` 64-bit chunk offset，支持 >4GB）；不重编码。若 FSA/增量解析条件不满足，降级为分轨流式文件，并明确提示可用外部工具合并 |
| 无 File System Access（Firefox/Safari/旧内核） | 分轨文件保存 | **Phase 2 运行态修正**：实测 `chrome.downloads.download(https CDN URL)` 不携带 DNR `Referer`（403 `SERVER_FORBIDDEN`），`headers` 也拒绝 `Referer`；因此 ≤150 MiB 单轨降级由 `offscreen` 带 DNR Range 拉流生成 `blobUrl` 后交 `chrome.downloads.download` 保存（不产生多 GB Blob），超过阈值才回退 URL 直下并显式提示可能被防盗链拒绝；音视频合成仅支持小文件内存方案 |

失败与取消注意：
- `showSaveFilePicker()` 必须在点击事件同步路径调用；抛 `AbortError`（用户取消选择）不弹错误 Toast。
- 下载取消后已写入的部分文件可能留在用户选择路径（FSA 无通用原子替换保证）；UI 明确提示「已取消，目标位置可能残留未完成文件」，不谎称已删除。
- 长视频混流若中途失败，保留明确错误与已写入位置；不自动无限重试。

### 2.4 API 客户端与 WBI

- 所有**小体积元数据** JSON/文本 API 由 `BiliApiClient` 构造并经 background 代理；**全量弹幕 XML 与字幕正文 JSON 不由该代理获取**，固定由 offscreen 直接 `fetch`（扩展 Origin + `host_permissions` + DNR Referer）并在本地解压/解析（无 offscreen 时留在内容脚本侧）；这类大载荷只以分页/摘要/状态通过 RPC 回传：
  - `POST`/写接口不开放；仅 GET 白名单路径；
  - 自动 Cookie 由后台 fetch 携带（需 Phase 1 实测登录态是否携带；若受 SameSite/分区限制，降级为 ISOLATED 以 `www.bilibili.com` 页面 origin 发起同站只读 GET，WBI 签名复用 `core/api`，仍不读取/导出 Cookie）；
  - 响应统一解析 `code` 与 HTTP 状态：`-101` 未登录、`-352/-403`/HTTP 412 风控或签名失效、无权限清晰度、接口结构异常分别映射 UI 状态；错误文案不泄露 Cookie、`auth_key`、签名参数与完整 URL。
- **WBI**（参考 `docs/bilibili-surface.md` §4.6、`.refs/bewlycat/src/background/wbiSign.ts`、`.refs/bili-subtitle/src/core/wbi.js`）：
  1. `GET /x/web-interface/nav` 获取 `wbi_img.img_url/sub_url`；匿名 `code=-101` 同样可能带 `wbi_img`；
  2. 取文件名 key，按 64 项 `MIXIN_KEY_ENC_TAB` 重排取前 32 位得 `mixinKey`；
  3. 参数加 `wts`（秒），按键排序，参数名/值去掉 `!'()*` 后 `encodeURIComponent`；`w_rid = md5(sortedQuery + mixinKey)`；
  4. 登录态与匿名态密钥**分别缓存**，TTL 15 分钟（更保守，取参考实现较短值）；遇 `-352/-403`/412 清缓存重取并**恰好重试一次**；禁止硬编码过期默认密钥；
  5. MD5 用自实现纯 TS（测试 RFC 1321 固定向量），异步请求统一走 `AbortSignal` 与用途级并发队列，避免批量触发风控。

### 2.5 接口与策略清单

| 用途 | 接口/来源 | 状态与备注 |
| --- | --- | --- |
| WBI 密钥 | `GET https://api.bilibili.com/x/web-interface/nav` | `[参考/已验证]` `.refs/bili-subtitle/docs/PROTOCOL.md` §2b |
| 视频上下文 | `GET /x/web-interface/view?bvid=` | `[参考/已验证]` 匿名可用；`pages[]` 选分 P，严格匹配，不跨 P 兜底（PROTOCOL §1、video-context.js） |
| 播放流 | `GET /x/player/wbi/playurl`（`avid/bvid`、`cid`、`qn=<目标清晰度>`、`fnval=4048`、`fnver=0`、`fourk=1`、`otype=json`） | 音频 WBI `[参考/匿名验证]` PROTOCOL §8.1；视频全清晰度/4K/8K 字段、`accept_quality`/`support_formats` 与权限 `[待实测]`；清晰度列表取元数据，点击具体清晰度时以该 `qn` 重新请求；音频也支持 Range 206 |
| 字幕元数据（登录） | `GET /x/player/wbi/v2?aid=&cid=`（WBI 签名） | `[参考/登录态单例验证]` PROTOCOL §2b；匿名返回空列表不代表无字幕 |
| 字幕元数据（匿名） | `GET /x/v2/dm/view?aid=&oid=&type=1` | `[参考/匿名 96 样本验证]` PROTOCOL §2c；不做登录门控 |
| 字幕元数据（protobuf 兜底） | `GET /x/v2/subtitle/web/view?oid=&pid=&type=1&context_ext={"video_type":1}&cur_production_type=0&playlist_switch=0` | `[参考/匿名空消息验证]` PROTOCOL §3；最小 wire-format 解码，嗅探首字节区分 JSON 错误 |
| 字幕正文 | `subtitle_url` 返回的 JSON `{body:[{from,to,content}]}` | `[参考/验证]` PROTOCOL §4/§5；**由 offscreen 直接 fetch**，不经 background 代理；短期签名不缓存，403/404 经 background 重取元数据一次 |
| 旧版字幕 | `/x/player/v2` | **非权威**：仅诊断，不下载正文、不进入可选列表（防「张冠李戴」） |
| 全量弹幕（主路径） | `GET https://api.bilibili.com/x/v2/dm/web/seg.so`（Protobuf 分段，具体参数/签名 `[待实测]`） | **由 offscreen 直接 fetch**，不经 background 代理；解码/持有均在 offscreen/Worker |
| 全量弹幕（兜底） | `GET https://api.bilibili.com/x/v1/dm/list.so?oid=<cid>` | `[参考]` `.refs/bili-dl/src/media/danmaku.ts:67-76`；**由 offscreen 直接 fetch**，不经 background 代理；编码（明文/deflate）与完整性 `[待实测]` |
| 发送者候选核验 | `GET /x/web-interface/card?mid=<uid>` | `[参考]` `.refs/bilibili-dm-block/content.js`；并发限流、缓存 10 分钟、错误短缓存；`[待实测]` 当前字段 |

### 2.6 字幕模块设计

1. **发现链（按信任级别）**：
   - A. WBI 签名 `x/player/wbi/v2`（登录后首选元数据）；
   - B. 匿名 `x/v2/dm/view`（无登录门控，匿名可取 `ai-zh`）；
   - C. `x/v2/subtitle/web/view` protobuf（A/B 不足且请求需补证时）；
   - D. `PerformanceObserver({buffered:true})` 捕获的播放器字幕 URL（切页清空捕获列表；仅接受内嵌当前 `aid/cid` 的条目）。
2. **归属校验**：`ai-zh` 的 `subtitle_url` 路径 `prod/<aidcid><digest>` 按摘要长度精确切分数字前缀，必须全等于 `aid+cid`；命中其他视频/分 P 直接丢弃（`foreign`）；无 id 的人工 CC/自动翻译 URL 标注为「查询绑定」保留。避免 `includes()` 前缀误判（PROTOCOL §2c 审计修正）。
3. **正文获取与整理**：由 **offscreen 直接 `fetch`** `subtitle_url`（扩展 Origin + `host_permissions`，DNR 加 Referer；请求前将协议相对/`http://` URL 规范化为 `https://`，若实测该域仅支持 http 再回退），在 offscreen/Worker 内解析、按 `from/to` 排序并按 `(from,to,content)` 去重合并（长视频 AI 字幕可能分段）；完整正文不经过 background 代理、不跨 `chrome.runtime` 消息回传；403/404 时经 background 重新获取小体积字幕元数据并重试一次；不缓存签名 URL；所有日志遮蔽 `auth_key`。无 offscreen（Firefox）时该直取与解析留在内容脚本侧。
4. **UI 语言表**：合并多策略轨道，按 `lan/id` 去重；显示 `lan_doc`（如「中文（AI）」），`ai-zh` 优先；没有轨道时展示明确诊断（未登录/无字幕/接口失败），不静默空白。
5. **导出格式**：
   - `SRT`：`HH:MM:SS,mmm --> HH:MM:SS,mmm`，1 起始序号，UTF-8；
   - `VTT`：`WEBVTT` 头 + `HH:MM:SS.mmm`；
   - `TXT`：每条字幕一行纯文本（去空行，按时间顺序）；
   - `JSON`：包含当前视频元数据（bvid/aid/cid/page/title）、轨道 `lan/lan_doc/source` 与有序 `body` 数组；
   - 文件名清洗非法字符，包含标题、语言与扩展名；转换逻辑放纯函数，在 offscreen worker 执行（完整字幕不传回内容脚本；导出经 offscreen Blob URL 下载，失败则仅回传小型文本结果）。

### 2.7 视频下载模块设计

- **简单模式**：可用清晰度按钮来自初始 playurl 响应的 `accept_quality` / `support_formats`（字段名与结构以实测为准，典型包含 1080P 高码率 / 4K / 8K 以及 1080P/720P/480P/360P），未登录/无大会员不可用项禁用并给出登录/VIP 提示。**单次 playurl 响应通常只给请求 `qn` 对应的轨道 URL，不能假设按钮列表里的每个清晰度都有现成 URL**：用户点击某清晰度时，必须用目标 `qn`（配合 `fnval=4048`、`fnver=0`、`fourk=1`、`otype=json` 等）重新请求短期签名 playurl；校验新响应中实际 `id/qn` 与目标一致后取最高兼容视频轨 + 最高码率音频轨（默认 H.264/AAC 兼容优先，可扩展 HEVC/AV1 选项），按 §2.3 输出。若响应实际清晰度低于目标或找不到对应轨道，不臆造 URL，明确提示不可用/权限不足或按实际返回清晰度降级并告知用户。
- **高级模式**：
  - 仅画面 / 仅音频：直接输出单轨 fMP4，无需音视频混流；
  - 切片区间：起止时间输入（`HH:MM:SS` 或秒，校验 `0 ≤ start < end ≤ duration`）；用 `SegmentBase` 的初始化/索引区间和 `sidx` 映射到分片字节区间后 Range 下载并重封装/重基时间戳（详见 §4 风险表）；
  - CDN 线路：展示候选节点的可读厂商标识（参考 `.refs/bili-dl/src/utils/cdn.ts` 的节点分类：COS/阿里/华为/百度/腾讯/金山/网宿/标准 bilivideo 等），默认隐藏 `mcdn`（PCDN）节点，高级模式允许手动切换；每条请求带超时与失败切线路。
- **播放流缓存策略**：签名 URL 与 `playurl` 结果不持久化；每次开始新下载或遇 403/410 时重新获取；`view`/字幕元数据按 `bvid+p` 做内存级短期缓存，切页作废。

### 2.8 弹幕模块设计

- **按需加载**：面板初始只显示「加载完整弹幕」按钮，不自动请求；点击后以当前 `cid` 由 **offscreen 直接 `fetch`** 全量弹幕数据，主路径为现代 Protobuf 分段接口 `/x/v2/dm/web/seg.so`（是否需 WBI/签名、分段参数与返回结构以实测为准），`/x/v1/dm/list.so` 仅作兜底（扩展 Origin + `host_permissions`，DNR 加 Referer，不经 background 代理）；在 offscreen/Worker 内解压/解码解析并持有；内容脚本只拉取分页结果/计数，不把完整 XML/Protobuf 或十万级条目数组塞进消息通道。
- **解析**：兼容明文 XML 与 deflate 压缩字节（先嗅探魔数/编码，必要时 `DecompressionStream('deflate')`；编码 `[待实测]`）；解析 `<d p="...">text</d>`：`p[0]` 时间秒、`p[1]` 模式、`p[2]` 字号、`p[3]` 颜色十进制、`p[4]` 发送时间戳、`p[5]` 弹幕池、**`p[6]` 发送者 `midHash`**、**`p[7]` 弹幕 `dmid`（弹幕 ID，不是用户哈希）**；发送者查询只读 `p[6]`（可见弹幕 `uhash` 仅作补充来源）。字段顺序与含义以线上实测 XML 为准（`[待实测]`）；拒绝含 `<!DOCTYPE`/`<!ENTITY` 的 XML；文本 XML 实体解码，展示时用 React 文本节点防注入。
- **搜索过滤**：关键词大小写不敏感子串匹配弹幕文本；Worker 中返回匹配总数与虚拟列表分页（例如每页 100 条），UI 虚拟滚动；支持清空/重新加载。
- **下载**：
  - `XML`：保留原始弹幕元素与转义规范化（或原样字节），文件名 `标题-弹幕.xml`；
  - `ASS`：沿用标准 B 弹幕样式映射（模式 1-3 滚动、4 底部、5 顶部；颜色十进制转 ASS `&HBBGGRR&`；字号；开始/结束时间；转义 `{`、`}`、`\`、换行），UTF-8 输出；由 offscreen worker 生成，经 Blob URL 下载（失败则小文件回传文本）。
- **发送者查询（midHash CRC32 反查）**：
  - 仅当用户点击某条弹幕或输入 8 位十六进制 hash 时触发；`midHash` 规范化为 8 位小写十六进制；**不自动批量反查全部弹幕**。
  - Worker 首次使用时惰性构建 CRC32 彩虹表（IEEE 多项式 `0xEDB88320`，`rainbow0[0..99999]`、`rainbow1[prefix]`、16 位分桶索引；算法来自 `.refs/bilibili-dm-block/bilibili-dm-block-extension/content.js:183-256` 的事实参考，自行重写）；支持 1–10 位 UID 的 5+5 位 meet-in-the-middle 查找；超出范围返回「暂不支持」。
  - 返回最多若干候选 UID（参考上限 12），逐个通过 background 代理 `card` 接口核验（并发限制如 2、结果与错误短缓存、10 分钟正缓存）；仅展示 `code===0` 且 `mid === candidate` 的有效账号；结果标注「基于 CRC32 反查，存在碰撞可能」，多个候选并列；不绕过站点风控。

### 2.9 快捷操作、视频信息与 UI 约束

- **截取画面**：优先从当前媒体元素（`video`，必要时 `bwp-video` 适配层）用 `canvas.drawImage` 按原生分辨率截帧 `toBlob('image/png')`；失败时经 MAIN bridge 调 `player.readFrameAsDataURL(1)` 兜底（实测存在）；`SecurityError`/空帧给错误 Toast；文件名 `标题_时间码.png`，通过临时 `<a download>` 或 FSA 小文件保存。
- **复制空降链接**：基于当前 `location` 构造，保留 `pathname`、`p`、`ep` 等参数，删除旧 `t` 并设置 `t=Math.floor(currentTime)`；`navigator.clipboard.writeText`（用户手势内）失败时 fallback `textarea + execCommand`；显式成功/失败反馈。
- **听视频**：默认实现为「音频聆听视图」——保持原生 `<video>` 播放与时间轴不变，在播放器覆盖层插槽中遮住画面像素并展示封面/标题/「退出听视频」按钮，不新增网络请求、不切换流、不破坏原生控件/字幕/进度；可设置 Media Session 元数据（可选）。切换到独立 DASH 音频流列为 Phase 3 可选项（见 §6）。
- **显示网页全屏评论区**：点击时若未在网页全屏，先触发原生 `.bpx-player-ctrl-web`（用户手势内 `click()`），并启用评论区布局状态；若已在网页全屏则切换评论区显隐；退出网页全屏/切页自动清理。实现前必须探活网页全屏与 `bili-comments` 祖先布局：首选页面级 CSS 布局调整保留真实评论区节点；仅在布局方案不可行时才考虑临时搬移真实评论节点到播放器容器内插槽并保证退出还原；禁止克隆评论 DOM 导致状态失同步。无法稳定实现时隐藏该按钮并记录阻塞原因，不交付半成品。
- **视频信息**：封面取 `view` 的 `pic`（或当前页面校验后的封面 URL），去掉 `@...` 缩放后缀；下载走后台 fetch（带 Referer）或 DNR 通道，保存 PNG/JPG；`aid/bvid/cid` 以等宽文本芯片展示，点击复制并反馈。
- **悬浮图标与浮动面板（2026-12-17 入口重构）**：
  - 宿主固定挂载 `document.body` 的 Shadow DOM 全视口浮层（`pointer-events: none`）；图标为约 `44px` 圆角方形悬浮按钮（Bilix “B” 标识、随浅/深主题适配），`position: fixed`，默认停靠视口右侧中下方，页面加载后默认仅显示图标、面板收起。
  - Pointer Events 拖拽：`pointerdown`/`pointermove`/`pointerup` + `setPointerCapture`；位移 `>= 5px` 判定拖拽（松手不切换面板，拖拽期间全局禁止文本选中），`< 5px` 判定点击展开/收起；位置保存到 `settings.launcherPosition`，刷新与 SPA 切页保持；初始化与 `resize`/视口变化时钳制在距四边至少 `12px` 内；设置弹窗提供“重置悬浮图标位置”（`launcherPosition: null`）。
  - 浮动面板：宽度约 `420px`（`min(420px, calc(100vw - 24px))`）、最大高度 `min(78vh, 680px)`，头部/底部固定、中间 `.bilix-body` 平滑滚动；头部右侧提供设置入口与 `×` 关闭按钮；根据图标位于视口左/右半边自动向右/向左展开并在水平/垂直方向钳制到安全边距内；面板展开时拖动图标会实时重算定位并跟随；`×`、再次点击图标、`Esc` 三种关闭方式，`Esc` 仅在面板打开且设置关闭时响应并阻止冒泡；点击面板外页面区域不自动关闭；面板首次打开后保持挂载、关闭仅隐藏，避免中断正在进行的下载/混流任务。
  - 层级与全屏：网页全屏（`data-screen="web"`）及展开的评论区侧栏场景下置于顶层并按评论区宽度收缩安全视口，图标/面板不与评论区重叠；浏览器原生全屏（`document.fullscreenElement`）时隐藏宿主保持沉浸。底栏不再包含任何工具箱切换按钮；其他倍速/进度/滚轮/长按倍速功能保持不变。
  - 底部保留设置入口与运行时版本号；设置弹窗打开主题、悬浮图标位置重置、字幕/弹幕默认格式、CDN 过滤、下载阈值与评论区宽度等。
- **样式与无障碍**：
  - Shadow root 内 `:host { all: initial; }` 重置，全部尺寸使用 `px` 或基于自身字号的 `em`，**不使用 `rem`**；字体栈显式声明；主题令牌只挂在 Shadow 宿主属性上，不修改站点 `html/body` 主题类。
  - 跟随 B 站主题：监听 `document.documentElement` 的 `bili_dark` 类变化（`[参考]` BewlyCat useDark），加 `prefers-color-scheme` 兜底与手动覆盖；主题切换只更新自己宿主属性。
  - 输入隔离：扩展 UI 内输入框的 `keydown/keyup/keypress` 在 Shadow 边界阻止向外冒泡；扩展自身快捷键与播放器逻辑用 `event.composedPath()` + 逐层 `shadowRoot.activeElement` + `isComposing` 判断豁免（站点事实表 §4.3）；不得在 `input`/`textarea`/`contenteditable` 中触发播放器动作。
  - Web Audio 红线：本期无 Web Audio 需求；若后续「听视频」或音量增强引入 `createMediaElementSource`，按站点事实表 §4.4 使用 `WeakMap<HTMLMediaElement, source>` 单次绑定缓存，同一元素不重复创建，切页/新元素重新绑定并在卸载时断开节点。
  - 组件需覆盖 normal/loading/empty/error/disabled/cancel 状态；按钮真实 `<button>`，提供 aria-label/title；键盘可达、focus-visible 清晰；进度条带 `role=progressbar`/aria-valuenow；用户文案全部简体中文。

---

## 3. 关键技术风险与兜底

| 风险 | 依据/现状 | 策略 | 兜底与验收 |
| --- | --- | --- | --- |
| `video` vs `bwp-video` 灰度 | 当前两样本页 `video` 各 1、`bwp-video` 0、`__ENABLE_WASM_PLAYER__=false` `[实测]`；B 站存在 WASM 播放器灰度 `[参考]` | 统一 `MediaAdapter`：先查 `.bpx-player-video-wrap video`，无则查 `bwp-video`（含参考选择器与 shadowRoot 探活）；播放/时间/截帧优先适配器，必要时转 MAIN bridge 的 `window.player` | 灰度未实测前不伪造能力；`bwp-video` 不可用时隐藏依赖其内部实现的按钮并提示，记录 `[待实测]`；回归普通/番剧页 |
| 全屏 / 网页全屏挂载 | 原生全屏元素就是 `.bpx-player-container`，DOM 未搬移 `[实测]`；body 下浮层全屏消失 | 全屏可见控件统一挂 `playerOverlay` 插槽（在 `.bpx-player-container` 子树内）；面板/菜单保持 `overflow: visible`；监听 `fullscreenchange` + `data-screen` 属性变化，不重建容器 | 进入/退出全屏、网页全屏、番剧切集后检查控件可见可用；原生按钮菜单不被裁剪；不强制显示站点刻意隐藏的按钮（如番剧选集） |
| 4K/8K 超长视频内存 OOM / 32 位溢出 | 参考 `mp4box` 0.5.x 需避免全文件样本内存与 v0 时长溢出（`.refs/bili-dl/src/media/progressiveMp4.ts` 将 duration 提升 v1；`muxer.ts` 有残缺 box 防死循环补丁）；超长、>4GB 文件 `[待实测]` | 大文件走 FSA 流式写盘 + 样本表元数据 + 不重编码的流式 remux；MP4 时长用 version 1、偏移用 `co64`；不把整个视频放入 `ArrayBuffer`/`Blob`；如需 mp4box 必须校验其版本与死循环补丁/自研增量解析 | 无 FSA 时只做分轨直下或小文件合成；合成失败给清晰说明；用合成大时长样本与真实长视频验证峰值内存有界、取消可释放；禁止多 GB Blob |
| `SegmentBase` + `sidx` 字段缺失/不支持 | 参考库无现成 `SegmentBase` 解析样本，playurl JSON 字段名 `[待实测]` | 编码前抓取真实 playurl 响应确认字段；解析初始化段与 `indexRange` 的 `sidx`（timescale/earliest_presentation_time/first_offset/references[referenced_size, subsegment_duration, starts_with_SAP]），按时间区间选择分片并向前对齐关键帧；音视频时间戳重基到 0 后经 mp4box 裁切重封装 | 无 `indexRange`/`sidx` 或格式异常时明确禁用切片或回退「完整下载」，绝不静默截错；校验 Range 返回 206；对样本区间输出用播放器验证起止、音画同步、关键帧 |
| CDN 线路与 PCDN / 签名 URL 过期 | 节点分类参考 `.refs/bili-dl/src/utils/cdn.ts`；`mcdn` 为 PCDN；playurl URL 短期有效 `[参考]` | 合并 `baseUrl/backupUrl[]` 去重；默认过滤 `mcdn`，按厂商顺序及小范围探测排序；高级模式可切线路；分片失败按候选切换；403/410 刷新 playurl 一次；校验 206/Content-Range 与长度 | 所有线路失败给明确错误并保留已完成进度；不记录带签名参数的完整 URL；CDN 域名权限缺失时禁止用 `*://*/*` 兜底，提示不可用或走分轨浏览器下载 |
| DNR、CORS 与后台 Cookie | 内容脚本 fetch CDN 的 CORS、offscreen 直取大载荷、DNR 响应头改写、后台带 cookie 请求均 `[待实测]` | Phase 1/2 前做最小 spike：验证 Referer 头、CORS 响应头、Range 206、offscreen 带 host 权限直取 `dm/list.so` 与 `subtitle_url`；后台代理仅在功能启动前验证登录态注入；必要时启用页面 origin 只读 GET 降级通道 | DNR 规则限定域名/资源类型且不碰导航；附加 host 权限按实测 CDN/字幕域最小化；全量弹幕/字幕正文不经 background 代理；降级路径不读取/导出 Cookie |
| Chrome 消息二进制限制（含 64 MiB 上限）/ offscreen 生命周期 | Chrome runtime 消息 JSON 序列化且单条约 64 MiB 上限；offscreen 创建并发会抛错；Chrome 仅一个 offscreen 文档 `[浏览器约束/扩展文档]` | 视频二进制严禁经 runtime IPC：小/中文件混流在 offscreen 内直接拉流、混流并产出 Blob URL 交 `downloads.download`；大文件在 ISOLATED 内 FSA + DNR 闭环，Phase 3 可改扩展独立页/SidePanel；单文档确保函数合并创建请求；任务权威在 offscreen；内容脚本直接 RPC 进度/取消；SW 仅管理存活性 | offscreen 被浏览器回收时任务失败并允许重试；仅小文本/分页 JSON 可跨消息；大任务或超限二进制必须拒绝而非截断 |
| Firefox/Safari 能力差异 | Manifest 同时声明 Firefox MV2；无 chrome.offscreen、无 File System Access `showSaveFilePicker`；MAIN world Firefox 128+ 才原生支持 | Chromium MV3 为完整功能目标；MAIN 入口按扩展文档使用 `world: "MAIN"`（旧 Firefox 前缀降级）；Firefox 使用 `downloads` 分轨/小文件降级、CRC32 放后台/内容上下文限时计算或提示受限 | 功能降级必须显式标注而非静默失败；是否要求 Firefox 对等见 §6 拍板 |
| SPA 状态过期与跨页串数据 | SPA 后 `__INITIAL_STATE__` 仍是上一视频 `[实测]`；播放器 DOM 重建 | URL 身份键 + `generation` + 上下文严格 bvid/p 校验；GET 缓存按身份键；切页 abort 所有请求与任务，清空字幕捕获列表 | 旧请求响应丢弃；不跨路由复用 DOM/video/session；回归普通→番剧→合集/稍后再看切页 |
| 字幕张冠李戴 / 签名链接失效 | 未签名 `/x/player/v2` 可能返回他视频字幕 `[参考]`；`ai-zh` URL 可校验 aid+cid；签名 URL 短期有效 | 三链发现 + `prod/<aidcid><digest>` 精确归属校验 + 不采用 legacy；403/404 重取元数据一次；遮蔽 `auth_key` | 无法验证归属的轨道按参考规则丢弃或标注查询绑定；空列表显示诊断；不缓存签名 URL |
| 弹幕体积大 / CRC32 碰撞 / 接口风控 | 全量弹幕可达数万条；CRC32 存在碰撞；`card` 接口高频会触发限制 `[参考]` | 全量只在用户点击后加载并在 worker 持有；搜索分页虚拟列表；CRC32 仅按点击 hash 惰性建表与反查；候选经 card 核验、并发限流与缓存、碰撞提示 | `list.so` 不可用/编码异常时显示失败原因，不静默返回空；超过 10 位 UID 说明不支持；不批量拉取发送者 |
| Shadow DOM / rem / 主题 / 输入快捷键污染 | 站点可能改变根字号/类名，`bili-comments` 有 open shadowRoot `[实测]`；快捷键需 `composedPath()` | Shadow root + `all: initial` + 全 px/em 令牌；不写宿主主题类；输入隔离 + 播放器快捷键豁免 | 改变站点根字号/明暗主题后 UI 尺寸与对比度稳定；在扩展输入框输入空格/方向键不触发播放/倍速；主页面输入框正常 |
| 网页全屏评论区布局未知 | 评论内部结构与网页全屏布局 `[待实测]` | Phase 2 前先真实点击探活 `[data-screen="web"]` 下容器布局与 `bili-comments` 位置，优先 CSS 保留真实节点；必要时受控临时搬移并退出还原 | 若无法稳定兼容则不发布该按钮（隐藏并记录）；真实验收需打开发帖/评论滚动确认可用且退出全屏后页面无残留样式或 DOM 位移 |

其他底线：
- 当前不涉及 `bili_jct` 写操作；未来若新增写功能（如发送弹幕/收藏），必须用户显式触发、从 Cookie 读取 `bili_jct` 作为 `csrf`、失败不重试暴发；严禁伪造或复用跨站 CSRF。
- `mp4box` 引入前必须锁定并验证版本行为（参考库记录了 0.5.x 的残缺 box 死循环与 32 位时长问题），解析层加边界校验与异常终止；优先将封装逻辑限制在独立 Worker。

---

## 4. 分期里程碑与验收

> 所有阶段硬门禁：`bun run typecheck` 与 `bun run build` 通过（AGENTS.md 项目约束）；真实页面验收使用受控浏览器/extension.dev，不以构建成功代替运行验证。纯函数（WBI/MD5、时间码格式、SRT/VTT、ASS、sidx/MP4 写入、CRC32）使用确定性向量与 `bun test`（如引入测试脚本）覆盖。

### Phase 1 — 核心底座 + 面板壳 + 轻量只读工具

交付：
1. `core/` 基础：FeatureScope/Registry、SPA RouteWatcher、MAIN↔ISOLATED 强类型桥、页面上下文（普通视频优先，其他页面类型显式降级/待补证）、Shadow mounter/slots/theme/inputIsolation、API 客户端 + WBI + background 小体积元数据代理（含 Cookie 注入探活结论）、offscreen 文档与任务 RPC 最小骨架（供字幕正文直取/转换）、DNR Referer 静态规则、settings。
2. 迁移现有 `player-bar` 到 `features/player-bar` 并删除旧 `src/content/bilibili/`；保持底栏/滚轮/长按倍速行为。
3. `toolbox` 面板壳（2026-12-17 入口重构后的当前形态）：统一使用可拖拽悬浮图标 + 点击展开的紧凑浮动面板（默认收起，位置持久化与视口钳制，智能防溢出定位）、分区、头部设置/关闭、页脚设置入口 + 运行时 manifest 版本号；已移除内联占位与 `player-bar` 工具箱按钮；无商业链接。
4. `quick-actions`：截取画面、复制空降链接、听视频（原生媒体聆听视图）；「网页全屏评论区」先完成线上探活与方案选择（实现可放 Phase 2 或本期末）。
5. `video-info`：高清封面下载、aid/bvid/cid 复制（正确上下文与 SPA 刷新）。
6. `subtitle-downloader`：可信 WBI + 匿名 `dm/view` 链、归属校验、SRT/VTT/TXT/JSON 导出、空状态/失败诊断、403 重取。

验收标准：
- 面板只在有播放器的受支持页面出现；`/list/` 404 等非播放页不挂载；从视频页 SPA 跳转推荐视频后，旧面板不重复、上下文 ID 更新、旧请求不覆盖新状态；当前底栏功能（播放/暂停、原生清晰度/字幕/设置/音量弹层、网页全屏/全屏、番剧选集）回归通过。
- Shadow DOM 隔离：修改站点 `html { font-size }` 不改变扩展 UI 尺寸；站点浅/深色切换（`bili_dark`）时面板跟随；扩展输入框输入空格/方向键不触发播放器快捷键；页面输入框不受影响。
- 页脚版本号等于 `manifest.json` 版本；全站无「联系客服/官网/点击反馈」入口；源码无外部统计请求。
- 快捷操作：两个不同时间点截帧文件名/画面正确；空降链接保留 `p` 且 `t` 为当前秒数可跳转；听视频切换不暂停/不重置播放进度。
- 视频信息：aid/bvid/cid 与 `view` 接口及当前分 P 一致；封面下载为去掉缩放后缀的原图且可打开。
- 字幕：匿名样本（含 AI 中文字幕）四格式均可下载且 SRT/VTT 时间轴可被解析器接受；验证字幕正文由 offscreen 直接 fetch（不经 background 代理，完整正文不跨 runtime 消息）；未登录不返回空列表时误报「无字幕」；旧 `/x/player/v2` 结果不进入可选列表；日志不含 `auth_key`/Cookie；WBI 签名测试向量通过。

### Phase 2 — 视频下载（简单/高级）+ 完整弹幕 + 发送者查询 + 网页全屏评论区

交付：
1. `media-downloader`：简单模式清晰度按钮（由 playurl 的 `accept_quality`/`support_formats` 渲染，含 1080P+/4K/8K 门禁提示，点击目标清晰度时按该 `qn` 重新请求 playurl）、高级模式仅画面/仅音频、CDN 线路列表与 PCDN 默认过滤、FSA 流式落盘 + 无 FSA/失败降级（`downloads.download` 分轨）、小/中文件 offscreen mp4box 混流、取消/进度/错误状态、URL 过期刷新与分片 failover。
2. `danmaku`：按需拉取完整弹幕（主路径探活 `/x/v2/dm/web/seg.so`，`list.so` 兜底）、解析与关键词过滤（worker 持有 + 虚拟列表分页）、XML/ASS 下载、`midHash` CRC32 反查 worker + `card` 限流核验/缓存/碰撞提示。
3. `quick-actions` 补完「显示网页全屏评论区」（基于 Phase 1 探活结论实现并验收）。
4. 设置面板（主题、面板默认状态、CDN 过滤、下载策略/阈值、字幕默认格式）；`docs/bilibili-surface.md` 补齐本阶段新实测（dm/list 编码、playurl 字段、网页全屏评论区布局、登录上下文）。

验收标准：
- 清晰度按钮来自 playurl 的 `accept_quality`/`support_formats`；点击某个清晰度时网络记录显示按目标 `qn` 重新请求了 playurl，并用新响应的轨道下载；若目标 `qn` 未返回或被降级，UI 明确提示而非静默使用错误清晰度；无权限清晰度禁用并说明原因；测试账号可下载时验证 1080P 高码率样本，未获得 4K/8K 权限时明确记录门禁验证而非伪造。
- 1080P 样本完整下载并可用播放器播放；仅画面/仅音频文件可独立播放；取消下载立即停止网络与写入；切换 CDN 后实际请求落到所选节点；PCDN 默认不出现在候选。
- 大文件路径检查：下载过程不出现随文件大小线性增长的 JS 堆（流式分块写入），不触发 SW 休眠导致任务中断（长任务由 offscreen/内容脚本承载）；无 FSA 分支走浏览器下载且不构造大 Blob。
- 弹幕：点击加载前无全量弹幕请求；点击后由 offscreen 直接 fetch（优先 `/x/v2/dm/web/seg.so`，不可用/探活不通过则回退 `list.so`；不经 background 代理，完整载荷不进入消息通道）并本地解析，完整结果可关键词过滤（计数与分页一致）；发送者反查只使用发送者哈希字段（`list.so` 为 `p[6]` `midHash`，Protobuf 路径按实测字段），不使用 `dmid`，对已知样本反查得到候选并经 card 核验展示昵称/UID，明确显示碰撞提示；XML/ASS 可下载且 ASS 时间/颜色/模式正确、特殊字符不破坏格式；不点击不发起反查/card 请求。
- 网页全屏评论区：真实点击网页全屏并切换评论区可见、可滚动；退出全屏后 DOM/样式恢复无残留；普通/全屏/网页全屏之间切换不导致评论重复或丢失。

### Phase 3 — 切片区间下载 + 超长视频流式混流 + 多页面扩面（已实施 2026-12-17）

交付：
1. `media-downloader` 高级切片：完成真实 `playurl` `SegmentBase`/`sidx` 字段探活与实现；按关键帧对齐、音视频区间裁剪重基、输出 MP4；无索引明确禁用或回退完整下载。
2. 超长视频（4K/8K、>4GB）单文件流式 remux：增量 MP4 解析、样本表元数据、顺序 mdat 写入 + 末尾 `moov`（或 FSA seek 回填 fast-start）、64 位时长/偏移、容器与音画同步校验；页面 CSP 允许时 page-context Worker，否则时间切片解析降级。
3. 多页面上下文补全（按 `[待实测]` 结果）：番剧 `/bangumi/play/ep`、合集/稍后再看 `/list/*`、`/medialist/play/*`；可选 DASH 纯音频「听视频」流切换；Firefox/Safari 降级完整化；诊断信息导出（自动脱敏）；为未来非播放器全站 feature 增加示例/契约测试（不改变现有功能）。

验收标准：
- 用测试样本验证：切片起止与用户输入误差在关键帧合理范围、音画同步、输出可播放；无 `sidx`/Range 非 206/字段缺失时走显式降级，不产生错片。
- 超长样本（真实或合成 >4GB/超时长）流式 remux 成功且时长/偏移不溢出；内存峰值有界；取消/异常不崩溃；写入的 MP4 经 mpv/浏览器或解析器校验。
- 番剧 SPA 切集、合集/稍后再看切换后上下文 ID、字幕、弹幕、下载目标全部正确刷新，不串上一个视频；普通视频回归无破坏。
- 完整回归：`bun run typecheck`、`bun run build`、纯函数向量测试与真实页面验收清单全通过；所有 `[待实测]` 项已补证或列出明确阻塞与降级。

**实施结果（2026-12-17）**
- `src/core/media/sidx.ts` 解析 v0/v1 `sidx` 并按关键帧对齐；B 站分片边界实测存在约 0.021s 偏移，真实下载使用 0.25s SAP 容差避免多拉整个 5 秒分片。切片在 `offscreen` 仅拉取 `Initialization` + `indexRange` + 目标分片字节，经 `mp4Mux.ts` 的 `slice` 窗口裁剪与共享时间原点归零后输出短 MP4。
- `src/core/media/streamingMp4.ts` 提供 `SeekableSink`、`FileSystemSeekableSink`、增量 fMP4 盒解析（init `trex` 默认值、`moof`/`tfhd`/`tfdt`/`trun`、`trun version1` 有符号 CTS）、16 字节 64 位 `mdat` 占位与 `seek` 回填、统一 `v1` 时长与 `co64` 的 `moov`；异常/取消调用 `sink.abort()`。
- 简单模式超过内存上限时展示“流式保存单文件（FSA）”（点击手势内调用 `showSaveFilePicker()`）及 `curl`/`aria2c` 命令回退；高级模式无 FSA/offscreen（Firefox 降级）显式禁用并给出命令回退，不再发起必然 403 的裸 URL 直下。
- `src/core/capabilities.ts` 集中探测能力。运行态发现内容脚本无法看到 `chrome.offscreen`/`getContexts` 与 DNR API，因此内容脚本侧结合浏览器家族与 `chrome.runtime.getManifest().permissions` 判断；Firefox 构建会移除 `offscreen` 权限，能力判断自然降级。
- CDN 重定向域补充：实测首选线路 `upos-sz-mirrorhwo1.bilivideo.com` 会 302 到 `zz13.yirujs.com`，后者携带 Referer 返回 206；已将 `yirujs.com` 纳入 host permissions、DNR `requestDomains` 与 offscreen/background 媒体域白名单，避免默认线路产生 403 噪声日志。
- 多页面上下文：番剧通过 MAIN 桥 `player.getManifest` + `/pgc/view/web/season` + `/pgc/player/web/v2/playurl`；合集/稍后再看复用 view/playurl 链路并含 `oid` 身份键；所有支持页面统一使用悬浮图标 + 浮动面板，无内联/浮动双模式。

---

## 5. 已确认取舍（1A / 2A / 3A / 4A；其中 4A 已按 2026-12-17 反馈重构）

用户已确认全部采用默认 A 方案：

| # | 已确认方案 |
| --- | --- |
| 1 | **1A**：「听视频」继续播放原生 `<video>`，只显示封面/标题聆听视图，不新增流请求；DASH 纯音频流留作 Phase 3 可选。 |
| 2 | **2A**：Phase 2 先交付流式单轨落盘、小/中文件自动合成与无 FSA 降级；4K/8K 超长视频单文件流式 remux 放 Phase 3。 |
| 3 | **3A**：Chromium MV3 完整功能优先；Firefox 显式降级（分轨下载/受限计算），不追求功能对等。 |
| 4 | **4A（2026-12-17 入口重构）**：彻底取消视频下方内联占位面板与播放器底栏“工具箱”按钮；所有支持页面统一为 `document.body` 上的 `fixed` 可拖拽悬浮图标（约 44px、默认收起、位置持久化、视口安全边距钳制、5px 拖拽/点击阈值）+ 点击展开的紧凑浮动操作面板（宽约 420px / 最大高度 `min(78vh, 680px)`、头部固定含设置与 `×`、内容区滚动、按图标位置左右智能展开并垂直钳制、点击面板外不自动关闭、`Esc` 仅面板打开时响应、原生全屏隐藏、网页全屏置顶并避让评论区侧栏）。 |

另：`docs/bilibili-surface.md` 中的 `[待实测]` 项按对应阶段先探活再编码；若探活结果与设计假设冲突（如网页全屏评论区无法稳定保留真实评论节点、CDN CORS/DNR 不可行），默认采用该阶段的显式降级并在文档记录，不擅自扩大技术 hack 范围。

---

## 6. 参考依据（只读，不拷贝源码）

- 站点事实与红线：[`docs/bilibili-surface.md`](./bilibili-surface.md)（路由/播放器/全屏/SPA/WBI 约束/实测方法清单）。
- 播放器与多页面适配：`.refs/bilibili-evolved/src/components/video/player-agent/`（`bpx.ts`、`base.ts`、`video-player.ts`、`video-player-v2.ts`）、`.refs/bewlycat/src/utils/main.ts` 页面类型判定、`src/contentScripts/ambilightControl.ts` 全屏/数据模式。
- SPA/Main world 桥：`.refs/bewlycat/src/inject/index.ts:1242-1247`、`.refs/bewlycat/src/contentScripts/index.ts:1726-1746`、`.refs/bili-subtitle/src/core/spa.js`。
- 接口与流下载：`.refs/bili-dl/src/api/bilibili.ts`、`src/api/http.ts`、`src/utils/cdn.ts`、`src/media/danmaku.ts`、`src/media/muxer.ts`、`src/media/progressiveMp4.ts`。
- 字幕协议/链与格式：`.refs/bili-subtitle/docs/PROTOCOL.md` §1-§6、`src/resolvers/*`、`src/core/exporters.js`、`src/core/wbi.js`、`src/core/video-context.js`。
- 弹幕发送者 CRC32：`.refs/bilibili-dm-block/bilibili-dm-block-extension/content.js:183-256,340-390`。
- WBI/CSRF：`.refs/bewlycat/src/background/wbiSign.ts`、`src/background/utils.ts:285-308,384-470`、`docs/bilibili-surface.md` §4.6。
- 主题与 Shadow/输入隔离：`.refs/bewlycat/src/composables/useDark.ts`、`.refs/bewlycat/src/contentScripts/index.ts:2255-2270`、`.refs/bili-dl/src/main.tsx` 输入事件隔离、`.refs/bewlycat/src/components/Dock/Dock.vue:886-934`。
- 扩展运行载体：本项目 `.extension-js-docs/implementation-guide/content-scripts.md`（MAIN world 限制、world 字段）、`offscreen-documents.md`（`pages/` 目录与单实例 ensure）、`cross-origin-requests.md`、`web-workers.md`。
