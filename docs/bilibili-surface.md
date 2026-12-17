# B 站网页端实测页面事实表

> 本文是 Bilix 开发与修改任何 B 站页面交互前的必读基线。所有核心选择器、`window.player` 方法均来自 2026-12-17 的线上页面探针；未在本轮实测命中的项目显式标为 `[参考]` 或 `[待实测]`，禁止当作实测结论使用。

## 0. 探测元信息

| 项目 | 值 |
| --- | --- |
| 探测日期 | 2026-12-17（2026-12-18 补充合集/选集列表接口与扩展运行态实测，见 §3.7） |
| 探测方式 | omp 受控浏览器（managed Chromium，headless，非用户日常浏览器 profile），页面上下文（MAIN world）只读 `evaluate` 探针；全屏/网页全屏通过真实点击按钮触发 |
| 浏览器 / 视口 | Chrome 159.0.0.0（Windows UA）；1365×768，DPR 1.25 |
| 登录态 | 未登录（匿名）。匿名访问视频页会弹出登录弹窗 `.bili-mini-mask`，关闭按钮为 `.bili-mini-close-icon` |
| 样本 URL（普通视频） | `https://www.bilibili.com/video/BV1GJ411x7h7/`（初始加载，标题《【官方 MV】Never Gonna Give You Up - Rick Astley》） |
| 样本 URL（SPA 跳转目标） | `https://www.bilibili.com/video/BV15f4y1A7Hi/?spm_id_from=333.788.recommend_more_video.-1`（从上一视频页点击推荐视频进入，标题《【中英字幕】《baby》...》） |
| 样本 URL（番剧） | `https://www.bilibili.com/bangumi/play/ep32374`（《罗小黑战记第1集》） |
| 样本 URL（列表/路由） | `https://www.bilibili.com/list/watchlater`、`https://www.bilibili.com/list/watchlater?bvid=BV1GJ411x7h7`、`https://www.bilibili.com/watchlater/list`、`https://www.bilibili.com/list/` |
| 标记约定 | `[实测]` = 2026-12-17 线上页面直接观测；`[参考]` = 仅来自 `.refs/` 源码；`[待实测]` = 尚未在真实页面确认 |

### 0.1 参考仓库基线（只读）

`.refs/` 已在 `.gitignore` 中忽略，均为 `git clone --depth 1` 的只读事实源：

| 目录 | 上游 | 当前 HEAD | 用途与现状 |
| --- | --- | --- | --- |
| `.refs/bewlycat` | `https://github.com/keleus/BewlyCat` | `b2da32ce7cc690b9774f001d697ffbbbdae4498a`（2026-12-14） | 现代扩展播放器增强、WBI/接口调用、Shadow DOM 与生命周期实现参考 |
| `.refs/bilibili-evolved` | `https://github.com/the1812/Bilibili-Evolved` | `9fdfe1b3983ad14bf91b4799c0023c03a4f10aa1`（2026-12-12） | `player-agent`、多页面类型与 `video`/`bwp-video` 适配思路参考 |
| `.refs/bilibili-api-collect` | `https://github.com/SocialSisterYi/bilibili-API-collect` | `4c00347d4f3494318903eeb11fb00d7b9c1f8c68`（2026-01-30） | **已归档且正文已清空**：HEAD 仅剩停止维护通知 `README.md` 与 `reason.jpg`，无协议文档。不能从本仓库读取字段基线；新变更一律以实测或 `.refs/bewlycat` 为准 |

---

## 1. 路由与页面类型矩阵

### 1.1 路由匹配与页面类型

| 路由模式 | 页面类型 | 实测 / 参考结果 | 判别依据与备注 |
| --- | --- | --- | --- |
| `/video/BV<id>`、`/video/av<aid>`（可带 `?p=`、`spm_id_from=` 等查询） | 普通 UGC 视频播放页 | `[实测]` BV 路由正常；`av<aid>` 正则见 `[参考]` `.refs/bewlycat/src/contentScripts/index.ts:1339-1348` | `[实测]` 存在 `#app.app-v1`、`#mirror-vdcon.video-container-v1`、`#playerWrap.player-wrap`、`#bilibili-player`；`window.__INITIAL_STATE__` 初始存在；播放器树见 §2 |
| `/ja/video/...` 等带语言前缀的主站路由 | 多语言视频页 | `[参考]` `.refs/bewlycat/src/utils/bilibiliLocale.ts:4-20`（语言段集合 `en/th/vi/id/ja/zh-hant/zh-hans/ar/pt/es/tr/ru/ms`） | `[待实测]`；匹配前应先剥离语言段 |
| `/bangumi/play/ep<id>` | 番剧 / 影视单集播放页 | `[实测]`（`ep32374`） | `[实测]` **无 `#app`、无 `#playerWrap`**；`#bilibili-player` 的父级是 CSS Modules 哈希类 `.video_playerInner__ox52b`（不稳定，勿依赖），内部为 `.big-nano-player` > `.bpx-docker.bpx-docker-major` > `.bpx-player-container`；`window.__playinfo__` 存在、`window.__INITIAL_STATE__` 不存在 |
| `/bangumi/play/ss<id>` | 番剧季页（未指定单集） | `[参考]` `.refs/bewlycat/src/contentScripts/views/Anime/components/AnimeTimeTable.vue:124,139` 生成 `ss` 链接；BewlyCat 注释称 `ss` 地址走整页刷新兜底（`src/contentScripts/index.ts:1321-1327`） | `[待实测]` |
| `/list/watchlater`（含 `?bvid=`） | 稍后再看播放列表页（播放器模式） | `[实测]` 匿名访问：HTTP 200，标题「视频去哪了？-创建者去哪了？-播单去哪了？-哔哩哔哩视频」；存在 `#app`、`.playlist-app`、`.bili-header`；**无** `.bpx-player-container` / `#playerWrap` / `#bilibili-player`；正文报错 `播单列表请求错误：请登录后再查看稍后再看列表 -101`、`播单信息请求错误... -400` | 登录后的播放列表页与播放器挂载行为 `[待实测]`。`[参考]` `.refs/bewlycat/src/utils/main.ts:382-397` 只在带 `bvid`/`avid` 时将其归入播放页，`ambilightControl.ts:555` 注释称实际播放在 `/list/watchlater` |
| `/medialist/play/watchlater` | 旧版稍后再看播放地址 | `[实测]` curl 返回 HTTP 301；`[参考]` `.refs/bilibili-evolved/src/core/utils/urls.ts:5-8` 将其作为稍后再看 URL | 落地目标 `[待实测]` |
| `/watchlater/list` | 稍后再看列表管理页（非播放页） | `[实测]` HTTP 200，标题「稍后再看」，存在 `MAIN.watchlater-list`，无播放器容器；匿名显示 0 条并提示登录 | `[参考]` `.refs/bewlycat/src/utils/main.ts:351-367` 只把 `/watchlater/list` 与 `/watchlater/#/list` 视为稍后再看列表页 |
| `/list/ml<fid>`、`/list/<mid>`、`/medialist/play/ml<fid>`、`/medialist/play/<id>` | 收藏夹 / UP 主合集连播播放页 | `[参考]` `.refs/bilibili-evolved/src/core/utils/urls.ts:10-25`；`.refs/bewlycat/src/utils/main.ts:382-398` | `[待实测]` |
| `/list/`（无子路径） | 404 错误页 | `[实测]` HTTP 404；浏览器标题「出错啦! - bilibili.com」，无 `#app`、无播放器，仅页头 | 不能把任意 `/list/` 都当播放页；应限定 `/list/watchlater`、`/list/ml...` 等具体模式 |
| `/cheese/play/ep<id>`（课堂）、`/festival/...`（活动页） | 其他含播放器页面 | `[参考]` `.refs/bewlycat/src/utils/main.ts:382-425`、`.refs/bilibili-evolved/src/core/utils/urls.ts:27-33` | `[待实测]` |

### 1.2 页面类型判别要点（实测）

- `[实测]` 普通视频页存在 `#app.app-v1` 与 `#playerWrap.player-wrap`；番剧页两者都不存在。**不要用 `#app` 或 `#playerWrap` 作为全站播放页的必需锚点**，应优先用 `.bpx-player-container` / `#bilibili-player`。
- `[实测]` 两个播放页都有 `.bili-header`（`bili-header--mini` 等），但 **没有** `#bilibili-header`。
- `[实测]` 两个播放页都存在自定义元素 `bili-comments`，且暴露 open shadow root（`el.shadowRoot !== null`）。
- `[实测]` 普通视频页 `body.className = "win"`、`html.className = ""`；番剧页两者均为空。不要依赖 body/html class 做核心判别。

### 1.3 SPA 切页机制（实测）

- `[实测]` 在视频页点击推荐视频后，URL 与标题变化，但**没有整页刷新**：
  - `performance.timeOrigin` 保持不变；预先挂在 `window` 上的标记仍存在；`performance.getEntriesByType('navigation').length` 仍为 1。
  - 播放器 DOM 重新渲染；`.bpx-player-container` 与 `window.player` 仍然可用。
- `[实测]` `history.pushState` 不是原生实现（`Function.prototype.toString` 不含 `[native code]`），页面自己的包装函数中调用了 `rt.handleHistory({ from, to })`。页面同时存在 `window.__biliMirror__`、`window.__MIRROR_CONFIG__`、`window.__MIRROR_REPORT__`，`window.__WEB_UI_VERSION__ === "1.2.1"`。
- `[实测]`（2026-12-17 Phase 1 补测）多 P 视频 `BV1XY411o7Cv`（3 P，P1 `cid=901621578`、P2 `cid=918736856`）：点击右侧 `.video-pod__list .video-pod__item[data-key="918736856"]` 后 URL 变为 `/video/BV1XY411o7Cv/?p=2&spm_id_from=333.788.videopod.episodes`，`.video-pod__item.active` 切到 `918736856`，`performance.timeOrigin` 不变、`performance.getEntriesByType('navigation').length === 1`，属于 SPA 切 P。点击推荐视频（`.right-container .video-page-card-small a[href*="/video/BV"]`）同样确认 `timeOrigin` 不变且 window 标记保留（SPA）。
- `[实测]` SPA 跳转后 `window.__INITIAL_STATE__` **保留的是上一个视频的数据**（从 BV1GJ411x7h7 跳到 BV15f4y1A7Hi 后，`__INITIAL_STATE__.bvid` 仍为 `BV1GJ411x7h7`，`aid=80433022`、`cid=137649199`）；SPA 切页后 `window.__playinfo__` 为 `undefined`。因此**不能用 `__INITIAL_STATE__` / `__playinfo__` 作为 SPA 后当前视频的权威信息源**，应读取 `location.href`、DOM 或 `window.player` / 页面接口。
- `[参考]` 推荐的 SPA 监听实现（BewlyCat）：
  - 在 MAIN world 包装 `history.pushState` / `replaceState`，**先派发自定义事件 `pushstate` / `replacestate`，再调用原生方法**（`.refs/bewlycat/src/inject/index.ts:1242-1247`）。
  - 监听 `pushstate`、`replacestate`、`popstate`、`hashchange`、`pageshow`；事件回调里用 `queueMicrotask` 延后读取 `location`，因为事件触发时 URL 尚未真正更新；同一轮连续 history 调用合并（`.refs/bewlycat/src/contentScripts/index.ts:1730-1745`）。
  - Bilibili-Evolved 由页面观察器派发 `urlChange` / `videoChange` 自定义事件（`.refs/bilibili-evolved/src/core/observer.ts:236,251-294`）。

---

## 2. 播放器 DOM 锚点地图

### 2.1 实测层级（普通视频页，2026-12-17）

```text
#app.app-v1                                              [实测][普通视频页]
└─ #mirror-vdcon.video-container-v1
   └─ .left-container.scroll-sticky
      └─ #playerWrap.player-wrap                         [实测][番剧页无此节点]
         └─ #bilibili-player
            └─ .bpx-docker.bpx-docker-major
               └─ .bpx-player-container
                  │  [data-revision="1"][data-locale="zh-Hans"][data-screen="normal|full|web"]
                  ├─ .bpx-player-primary-area              (aria-label="哔哩哔哩播放器")
                  │  ├─ .bpx-player-video-area
                  │  │  ├─ .bpx-player-video-perch
                  │  │  │  └─ .bpx-player-video-wrap
                  │  │  │     └─ video                     [实测] <video>（当前非 bwp-video）
                  │  │  ├─ .bpx-player-video-poster
                  │  │  ├─ .bpx-player-visual-wrap
                  │  │  ├─ .bpx-player-new-dialogue-area
                  │  │  ├─ .bpx-player-render-dm-wrap
                  │  │  ├─ .bpx-player-ending-wrap
                  │  │  ├─ .bpx-player-subtitle-wrap
                  │  │  ├─ .bpx-player-top-wrap
                  │  │  ├─ .bpx-player-state-wrap
                  │  │  ├─ .bpx-player-loading-panel
                  │  │  ├─ .bpx-player-toast-wrap
                  │  │  ├─ .bpx-player-summary-wrap
                  │  │  ├─ .bpx-player-control-wrap
                  │  │  │  └─ .bpx-player-control-entity
                  │  │  │     ├─ .bpx-player-control-top
                  │  │  │     │  └─ .bpx-player-progress-area
                  │  │  │     │     └─ .bpx-player-progress-wrap > .bpx-player-progress
                  │  │  │     ├─ .bpx-player-control-bottom
                  │  │  │     │  ├─ .bpx-player-control-bottom-left
                  │  │  │     │  ├─ .bpx-player-control-bottom-center
                  │  │  │     │  └─ .bpx-player-control-bottom-right
                  │  │  │     ├─ .bpx-player-shadow-progress-area
                  │  │  │     └─ .bpx-player-pbp
                  │  │  └─ .bpx-player-dialog-wrap / .bpx-player-music-wrap / ...
                  │  └─ .bpx-player-sending-area
                  │     └─ .bpx-player-sending-bar
                  │        ├─ .bpx-player-video-info.bpx-player-video-info-ugc
                  │        └─ .bpx-player-dm-root
                  │           ├─ .bpx-player-dm-switch
                  │           ├─ .bpx-player-dm-setting
                  │           └─ .bpx-player-video-inputbar
                  │              ├─ .bpx-player-video-inputbar-wrap
                  │              │  ├─ .bpx-player-dm-wrap
                  │              │  └─ input.bpx-player-dm-input
                  │              └─ .bpx-player-dm-btn-send
                  ├─ .bpx-player-dialog-area
                  ├─ .bpx-player-tooltip-area
                  └─ .bpx-player-context-area
```

`[实测]` 番剧页（`/bangumi/play/ep32374`）容器祖先链为：

```text
.bpx-player-container
└─ .bpx-docker.bpx-docker-major
   └─ .big-nano-player
      └─ #bilibili-player
         └─ div.video_playerInner__ox52b   (CSS Modules 哈希类，不稳定，勿作为选择器)
```

`[实测]` 另有一个独立于播放器容器的右侧弹幕/折叠面板：`#danmukuBox.danmaku-box`（普通视频页在 `.video-pod-above-modules` 区域，内部含 `.danmaku-wrap > .bpx-docker.bpx-docker-minor > .bpx-player-collapse` 等）。它与 `.bpx-player-sending-area` **不是同一块区域**。

### 2.2 关键选择器与属性核对表

| 选择器 / 属性 | 实测状态 | 实测细节与注意事项 |
| --- | --- | --- |
| `.bpx-player-container` | `[实测]` 两页各 1 个 | 属性：`data-revision="1"`、`data-locale="zh-Hans"`、`data-screen`、`data-ctrl-hidden="true"`（控制栏隐藏时）；初始 `data-screen="normal"`；可能带 `bpx-state-no-cursor`、`bpx-state-paused` 等状态类 |
| `#bilibili-player` | `[实测]` 两页各 1 个 | 普通视频页在 `#playerWrap > #bilibili-player`；番剧页在 `.video_playerInner__ox52b > #bilibili-player`。网页全屏时增加 `mode-webscreen` 类 |
| `#playerWrap`、`#bilibili-player-wrap` | `[实测]` 普通视频页 `#playerWrap` 1 个、`#bilibili-player-wrap` 0 个；番剧页 `#playerWrap` 0 个 | 不要假设所有播放页都有 `#playerWrap` |
| `.bpx-player-primary-area` | `[实测]` 两页各 1 个 | `aria-label="哔哩哔哩播放器"`；直接子级为 `.bpx-player-video-area` 与 `.bpx-player-sending-area` |
| `.bpx-player-video-area` | `[实测]` 两页各 1 个 | 直接子级含 `.bpx-player-video-perch`、`.bpx-player-control-wrap`、`.bpx-player-dialog-wrap`、`.bpx-player-top-wrap` 等 |
| `.bpx-player-video-perch`、`.bpx-player-video-wrap` | `[实测]` 两页各 1 个 | 层级：`.bpx-player-video-area > .bpx-player-video-perch > .bpx-player-video-wrap > video` |
| `.bpx-player-video-wrap video` | `[实测]` 两页各 1 个 | 当前为原生 `<video>`；`currentSrc` 为 `blob:https://www.bilibili.com/...` |
| `bwp-video` | `[实测]` 本轮两页均 0 个；`window.__ENABLE_WASM_PLAYER__ === false` | WASM 灰度播放器适配见 §3.1，灰度命中场景标 `[待实测]` |
| `.bpx-player-control-wrap` | `[实测]` 两页各 1 个 | 位于 `.bpx-player-video-area` 内；子级为 `.bpx-player-control-mask` 与 `.bpx-player-control-entity`，后者子级为 `control-top`、`control-bottom`、`shadow-progress-area`、`pbp` |
| `.bpx-player-control-top`、`.bpx-player-progress-area`、`.bpx-player-progress-wrap`、`.bpx-player-progress` | `[实测]` 两页各 1 个 | 层级：`control-top > progress-area > progress-wrap > progress` |
| `.bpx-player-control-bottom` | `[实测]` 两页各 1 个 | 三个直接子级：`.bpx-player-control-bottom-left` / `-center` / `-right` |
| `.bpx-player-control-bottom-left` | `[实测]` 两页各 1 个 | 普通视频页子级：`.bpx-player-ctrl-play`、`.bpx-player-ctrl-time`；番剧页子级：`.bpx-player-ctrl-play`、`.bpx-player-ctrl-next`、`.bpx-player-ctrl-time` |
| `.bpx-player-control-bottom-center` | `[实测]` 两页各 1 个 | 普通视频页探测时子级为空（预留插槽） |
| `.bpx-player-control-bottom-right` | `[实测]` 两页各 1 个 | 普通视频页子级顺序：`quality`、`playbackrate`、`subtitle`、`volume`、`setting`、`pip`、`wide`、`web`、`full`；番剧页额外有 `eplist`（清晰度带 `bpx-player-vip-vision-panel`，字幕带 `bpx-player-ctrl-subtitle-ogv`） |
| `.bpx-player-ctrl-play` / `-time` / `-quality` / `-playbackrate` / `-subtitle` / `-volume` / `-setting` / `-pip` / `-wide` / `-web` / `-full` | `[实测]` 两页均存在（各 1 个） | 常见 `role="button"` 与 `aria-label`：倍速、清晰度、字幕、音量、设置、宽屏、网页全屏、全屏；具体图标节点在 `.bpx-player-ctrl-btn-icon` 等内部 |
| `.bpx-player-ctrl-next`、`.bpx-player-ctrl-eplist` | `[实测]` 番剧页各 1 个；普通视频页各 0 个 | 选集/下一集入口随页面类型变化 |
| `.bpx-player-ctrl-playbackrate` | `[实测]` 两页各 1 个 | 内部含 `.bpx-player-ctrl-playbackrate-result`、`ul.bpx-player-ctrl-playbackrate-menu`、`.bpx-player-ctrl-playbackrate-unlogin` |
| `.bpx-player-ctrl-playbackrate-menu-item` | `[实测]` 两页各 6 个 | `li` 项 `data-value` 依次为 `2`、`1.5`、`1.25`、`1`、`0.75`、`0.5`；当前选中项带 `bpx-state-active`（探测时为 `data-value="1"`）；菜单默认隐藏（探测时 rect 全为 0，需 hover/点击展开） |
| `.bpx-player-ctrl-playbackrate-result` | `[实测]` 两页各 1 个 | 探测时文本为「倍速」而非当前倍速值；读取当前倍速应使用选中菜单项的 `data-value`、`video.playbackRate` 或 `window.player.getPlaybackRate()` |
| `.bpx-player-sending-area`、`.bpx-player-sending-bar` | `[实测]` 两页各 1 个 | 位于 `.bpx-player-primary-area` 内，不在 `.bpx-player-video-area` 内 |
| `.bpx-player-video-info.bpx-player-video-info-ugc` | `[实测]` 普通视频页 1 个；番剧页 `.bpx-player-video-info` 1 个但无 `-ugc` 类 | `.bpx-player-sending-bar` 左部，内含 `.bpx-player-video-info-online` 等；普通视频页为 UGC 变体 |
| `.bpx-player-dm-root` | `[实测]` 两页各 1 个 | `.bpx-player-sending-bar` 内；子级：`.bpx-player-dm-switch`、`.bpx-player-dm-setting`、`.bpx-player-video-inputbar` |
| `.bpx-player-dm-switch` | `[实测]` 两页各 1 个 | 实测类名 `bpx-player-dm-switch bui bui-danmaku-switch bui-danmaku-switch-state-1`；内含 `input.bui-danmaku-switch-input`（探测时 `checked=true`、`indeterminate=false`）与 `label.bui-danmaku-switch-label`。三态「精简弹幕」`.bui-danmaku-switch-new` 本轮未出现 `[参考][待实测]` |
| `.bpx-player-dm-setting` | `[实测]` 两页各 1 个 | 内部 `.bpx-player-dm-setting-wrap > .bpx-player-dm-setting-box` |
| `.bpx-player-video-inputbar` | `[实测]` 两页各 1 个 | 探测时类名含 `bpx-player-checkBox-hide`；子级 `.bpx-player-video-inputbar-wrap[data-v-risk="fingerprint"]` 与 `.bpx-player-dm-btn-send` |
| `input.bpx-player-dm-input` | `[实测]` 两页各 1 个 | 位于 `.bpx-player-video-inputbar-wrap` 内；`placeholder="发个友善的弹幕见证当下"`；探测时 rect 为 0（未展开/不可见状态） |
| `.bpx-player-dm-btn-send` | `[实测]` 两页各 1 个 | 探测时类名 `bpx-player-dm-btn-send bui bui-button bui-disabled`，带 `data-v-risk="fingerprint"`，内部 `.bui-area.bui-button-blue` |
| `.bpx-player-dm-wrap` | `[实测]` 两页均 **2 个** | 一个在 `.bpx-player-sending-bar .bpx-player-video-inputbar-wrap` 内；另一个在播放器外的右侧 `#danmukuBox` 区域（`.bpx-player-filter-wrap.bpx-player-dm`）。使用必须限定作用域，如 `.bpx-player-sending-bar .bpx-player-dm-wrap` |
| `.bpx-player-top-wrap`、`.bpx-player-state-wrap`、`.bpx-player-ending-panel`、`.bpx-player-dialog-wrap`、`.bpx-player-subtitle-wrap`、`.bpx-player-bas-dm-wrap`、`.bpx-player-adv-dm-wrap` | `[实测]` 两页均各 1 个 | `.bpx-player-ending-panel` 初始带 `data-option="1"` |
| `.bpx-player-toast-row` | `[实测]` 探测时 0 个 | Toast 为按需渲染；`[参考]` `.refs/bilibili-evolved/src/components/video/player-agent/bangumi-player.ts:24` 使用 `.bpx-player-toast-row .bpx-player-toast-item .bpx-player-toast-text`，使用前需在目标场景重新探活 `[待实测]` |
| `.bili-header` / `#bilibili-header` | `[实测]` 前者 1 个，后者 0 个 | 页头类名含 `bili-header--mini`、`bili-header--fixed` 等，随页面滚动变化 |
| `bili-comments` | `[实测]` 两页存在且 `shadowRoot !== null`（open） | 评论区为自定义元素 + Shadow DOM；内部结构未逐一枚举 `[待实测]` |

### 2.3 全屏 / 网页全屏实测

| 状态 | 触发方式 | 实测结果 |
| --- | --- | --- |
| 普通 (`normal`) | 初始 | `.bpx-player-container[data-screen="normal"]`，位于 `.bpx-docker` 内 |
| 原生全屏 (`full`) | 真实点击 `.bpx-player-ctrl-full` | `document.fullscreenElement` **就是 `.bpx-player-container` 本身**（不是 `#playerWrap`/`#bilibili-player`）；`data-screen="full"`；容器祖先链不变（未搬移 DOM 节点）；退出全屏后恢复 `data-screen="normal"` |
| 网页全屏 (`web`) | 真实点击 `.bpx-player-ctrl-web` | 无原生 `document.fullscreenElement`；`data-screen="web"`；`#bilibili-player` 增加类 `mode-webscreen`；退出后恢复 |
| 迷你播放器 (`mini`) | — | `[参考]` `.refs/bewlycat/src/contentScripts/ambilightControl.ts:583-589` 等多处匹配 `.bpx-player-container[data-screen="mini"]`、`.bpx-state-mini`；本轮未实测，标 `[待实测]` |

> 匿名访问时视频页会弹出 `.bili-mini-mask` 登录弹窗（关闭按钮 `.bili-mini-close-icon`），遮挡控制栏会阻止真实点击（探针首次点击被 `<div.btn_primary.disabled>`「登录」拦截）；做 UI 自动化或真实交互前需先处理该弹窗，且不要假设所有用户都已登录；关闭后站点仍可能再次自动弹出。

### 2.4 原生控件迁移与弹层实测（2026-12-17 补充）

- `[实测]` 布局：`.bpx-player-primary-area` 为纵向 flex 容器（`flex-direction: column`）；`.bpx-player-video-area` 为 `flex: 1 1 0%`、黑底、`overflow: hidden`；`.bpx-player-sending-area` 固定约 46px。向 `.bpx-player-primary-area` 内、`.bpx-player-sending-area` 之前插入一个 `flex: 0 0 auto` 的兄弟节点，即可让视频区自动收缩，形成独立底栏空间。
- `[实测]` `.bpx-player-control-wrap` 原生为 `position: absolute; bottom: 0; left: 0; right: 0; z-index: 75` 的覆盖层，内部 `.bpx-player-control-top` 为原生进度区、`.bpx-player-control-bottom` 为按钮行。将该节点整块迁入自定义底栏后，原生按钮事件与弹层仍可用；必须对容器行强制恢复显示（站点在空闲/`data-ctrl-hidden="true"` 时会把 `.bpx-player-control-bottom` 的 `opacity` 设为 `0`）。
- `[实测]` 原生弹层均挂在对应控制按钮内、以按钮为定位上下文向上展开：
  - 清晰度：`.bpx-player-ctrl-quality-menu-wrap > .bpx-player-ctrl-quality-menu`，点击后 `menu` 的 `display` 变为 `block`。
  - 字幕：`.bpx-player-ctrl-subtitle-box`；设置：`.bpx-player-ctrl-setting-box`；音量：`.bpx-player-ctrl-volume-box`。三者默认 `display: none`，点击按钮后变为 `block`，定位为 `position: absolute; bottom: 41px`（相对按钮）。
  - 自定义底栏需保持 `overflow: visible`，弹层才能覆盖到视频区上方。
- `[实测]` 不要把 `visibility: visible`、`display` 等强制覆盖到每个 `.bpx-player-ctrl-btn`：番剧页普通模式下原生 `.bpx-player-ctrl-eplist`（「选集」）本身是 `width: 0` 且 `visibility: hidden`（Bilibili 仅在 `[data-screen="full"]` 等条件下给它 `width: auto; min-width: 36px`），强行设为可见会显示成溢出的竖排「选集」文字。原生按钮的显隐状态应保留，只对底栏布局做样式约束。
- `[实测]` 保留原生控件后可正常工作：播放/暂停按钮、视频区域点击暂停、清晰度/字幕/设置/音量弹层、番剧页「下一集」按钮（触发 SPA 换集并更新视频）、原生全屏/网页全屏按钮。原生 `.bpx-player-ctrl-time` 为时间文本按钮，可隐藏后由自定义时间显示替代。
- `[实测]` 网页全屏与原生全屏时 Bilibili 会把 `.bpx-player-sending-area` 高度压为 0（隐藏弹幕发送栏）；主导航/卡片等站点原功能保持不变。

### 2.5 页面内容锚点与容器子级（2026-12-17 Phase 1 补测）

- `[实测]` 普通视频页 `.left-container` 的直接子级顺序：`#viewbox_report.video-info-container`（标题信息，位于播放器上方）→ `#playerWrap.player-wrap` → `#arc_toolbar_report.video-toolbar-container` → `#v_desc.video-desc-container` → `#bgm-entry` → `.video-tag-container` → `.video-resource-list` → `.ad-report.strip-ad` → `#commentapp`。
- `[实测]` `#v_desc.video-desc-container` 原始 `margin-top` 为 `16px`；`#arc_toolbar_report` 宽度与 `.left-container` 内容宽度一致（探测样本 817px/窄视口 668px）。**入口重构后**：工具箱不再使用 `#arc_toolbar_report` 几何挂载，也不再向 `#v_desc` 注入 `margin-top` 或 `--bilix-toolbox-panel-height` 占位；统一以 `position: fixed` 的悬浮图标 + 浮动面板挂载在 `document.body`（Vue 树外）。
- `[实测]` **红线**：`.left-container` 属于 `#app`（Vue 管理树）。向其子级直接插入外部 DOM 宿主会导致 B 站页面出现 `Uncaught HierarchyRequestError` / `TypeError: Cannot read properties of undefined (reading '$scopedSlots')` 等 Vue 补丁错误，并破坏推荐视频/分 P 的 SPA 点击拦截（退化为整页刷新/无响应）。扩展宿主必须挂在不属于 Vue 管理树的 `document.body`；入口重构后统一使用 `position: fixed` 悬浮图标 + 浮动面板（全视口 `pointer-events:none` Shadow 浮层），不再跟随内容锚点或注入页面 CSS 占位，也不得向 `.left-container` 插入/搬移节点。

### 2.6 网页全屏评论区布局与 CSS 侧栏方案（2026-12-17 Phase 2 补测）

- `[实测]` 进入网页全屏（点击 `.bpx-player-ctrl-web`）后：
  - `#bilibili-player` 带 `mode-webscreen` 类，`position: fixed`，`z-index: 100000`，矩形等于整个视口（探测视口 754×480）。
  - 其下 `.bpx-docker`、`.bpx-player-container[data-screen="web"]` 均为 `position: relative`，容器 `z-index: 100000`，矩形同为全视口。
  - `#commentapp` 位于 `#app` 内（Vue 树），直接子级为自定义元素 `<bili-comments>`；`bili-comments` 有 open shadowRoot（含多个 `DIV` 子节点），探测时 `rect` 约 668×941。`#commentapp` 不可搬移或插入节点。
- `[实测]` **纯 CSS 侧栏方案可行（零 Vue DOM 改动）**：在 `document.head` 注入样式并用 `html` 类名开关：
  - `#bilibili-player.mode-webscreen { left: 0; right: var(--bilix-comments-width); width: auto; }` 将播放器及其内部容器/控制栏收缩到左侧（探测 754px 视口、宽度 360px 时播放器与 `.bpx-player-container` 均为 394×480，视频区 394×409，控制栏 394×71）。
  - `#commentapp { position: fixed; top: 0; right: 0; bottom: 0; left: auto; width: 360px; height: 100vh; z-index: 100001; overflow-y: auto; display: block; background: #fff; }` 后评论区矩形为 x=394..754、高度=视口，`<bili-comments>` 宽度 360。`#commentapp` 的 `z-index` 必须高于 `#bilibili-player.mode-webscreen` 的 `100000`（如 `100001`）才能接收点击。
  - 退出网页全屏/切页时移除 `html` 类与样式即可恢复原布局，无需移动任何 Vue 托管节点。

---

## 3. 媒体元素与 MAIN world 对象

### 3.1 媒体元素实测

| 项目 | 实测结果（普通视频页 / 番剧页） |
| --- | --- |
| `document.querySelectorAll('video').length` | 均为 1 |
| 所在位置 | `.bpx-player-video-wrap > video`（祖先链：`.bpx-player-video-perch > .bpx-player-video-area > .bpx-player-primary-area`） |
| 当前媒体源 | `blob:https://www.bilibili.com/...`（MSE） |
| `bwp-video` 数量 | 均为 0 |
| `window.__ENABLE_WASM_PLAYER__` | 均为 `false` |
| 其他播放器全局 | `window.player` 存在（object）；`window.playerWrap` 仅在普通视频页存在（own keys 仅 `__vue__`）；`window.bwp`、`window.bilivideo` 均为 `undefined` |

`[参考]` **WASM 播放器灰度适配（`bwp-video`）**：当 `window.__ENABLE_WASM_PLAYER__` 为真或出现 `bwp-video` 自定义元素时，Bilibili-Evolved 将选择器兜底改为 `.bilibili-player-video bwp-video, .bpx-player-video-area bwp-video`（`.refs/bilibili-evolved/src/components/video/player-agent/video-player.ts:23-45`、`src/core/utils/index.ts:7-18,149-164`），并把全局 `video` 查询替换为 `, bwp-video`。本轮未命中灰度，因此该分支的行为（控制器方法、内部 shadowRoot、与 `window.player` 的关系）全部标 `[待实测]`。

### 3.2 `window.player` 实测（仅记录页面中真实存在的键）

**存在性与形态**

- `[实测]` 普通视频页（初始加载）与番剧页均存在 `window.player`，`typeof === "object"`；`Object.getPrototypeOf(window.player)` 为 `Object.prototype`（无自定义原型链方法）。
- `[实测]` 视频页上 `window.player` 的属性是**自身可枚举 getter**（`Object.getOwnPropertyDescriptor(window.player, 'play')` 为 getter，读取后得到函数，疑似 Vue 响应式包装）；番剧页上同名属性是普通函数值属性。两页实测的方法名与函数 `length` 完全一致。
- `[规范]` `window.player` 只存在于页面 MAIN world；content script 的隔离 world 默认看不到它，需要 `world: "MAIN"` 的入口或在页面脚本中桥接，且不要泄露扩展权限上下文。

**完整实测函数键（均为 `function`，括号内为实测 `length`）**

```text
__core(0), __getUserParams(0), setDanmakuSetting(1), setSegmented(1),
setAIPoints(1), addViewPoints(1), editorCenter(1), addSubtitle(1),
removeVideoBuffer(0), recreateVideoBuffer(0), disableVideo(1), enableVideo(1),
emit(1), on(2), off(2), once(2), isInitialized(0), getDeviceScore(0),
connect(0), disconnect(0), downloadLogs(0), getFormattedLogs(0), reportLog(0),
toggleFeature(1), isEnded(0), isPaused(0), isSeeking(0), isMuted(0),
mediaElement(0), canPlayType(1), getQuality(0), getCurrentTime(0),
getDuration(1), getMediaInfo(0), getUserInfo(0), getElements(0), getStates(0),
getManifest(0), getSession(0), getSupportedQualityList(1), setLoop(1), getLoop(0),
setMuted(2), getMuted(0), setVolume(1), getVolume(0), setPlaybackRate(1),
getPlaybackRate(0), setMirror(1), getMirror(0), setAspectRatio(1),
getAspectRatio(0), setLightOff(1), getLightOff(0), setBlackGap(1), getBlackGap(0),
setAutoplay(1), getAutoplay(0), setHandoff(1), getHandoff(0),
setPreferCodec(1), getPreferCodec(0), setOpEd(1), getOpEd(0), setVipQuality(0),
postVipBadfeeback(0), toggleQualityToastLock(0), play(1), pause(1), seek(2),
reload(1), goto(3), prev(1), next(1), requestStatue(2), requestQuality(2),
requestAutoplay(1), fetch(1), reloadAccess(0), setState(1), readFrameAsBlob(1),
readFrameAsDataURL(1), getStageTiming(0), updateRequestConfig(1), hasValidAdv(0),
getAdvTotalDuration(1)
```

**实测常用核心方法速查**

| 用途 | 实测方法（调用方式 `window.player.xxx(...)`） | 备注 |
| --- | --- | --- |
| 播放/暂停/跳转 | `play(1)`、`pause(1)`、`seek(2)`、`goto(3)`、`prev(1)`、`next(1)`、`reload(1)`、`isPaused()`、`isEnded()`、`isSeeking()` | 不要用 `player.paused` / `player.mode` 等属性；实测不存在 |
| 时间与媒体信息 | `getCurrentTime()`、`getDuration(1)`、`mediaElement()`、`getElements()`、`getMediaInfo()`、`getManifest()`、`getSession()`、`getStates()`、`getStageTiming()` | `getElements()` 实测返回键：`container`、`videoArea`、`controlWrap`、`topTitle`、`topFollow`、`subtitle`、`endingPanel`、`qualityBubble`、`summaryWrap` |
| 倍速 | `getPlaybackRate()`、`setPlaybackRate(1)` | 没有 `playbackRate` 属性 |
| 音量/静音 | `getVolume()`、`setVolume(1)`、`isMuted()`、`getMuted()`、`setMuted(2)` | 没有 `volume` 属性 |
| 清晰度 | `getQuality()`、`requestQuality(2)`、`getSupportedQualityList(1)`、`setVipQuality(0)` | 没有 `quality` 属性 |
| 循环/自动播放/亮灯/镜像/比例/编码 | `getLoop()/setLoop(1)`、`getAutoplay()/setAutoplay(1)`、`getLightOff()/setLightOff(1)`、`getMirror()/setMirror(1)`、`getAspectRatio()/setAspectRatio(1)`、`getPreferCodec()/setPreferCodec(1)`、`getBlackGap()/setBlackGap(1)`、`getHandoff()/setHandoff(1)`、`getOpEd()/setOpEd(1)` | 全部有对应 getter/setter 方法对 |
| 弹幕 | `window.player.danmaku.open/close/isOpen/isDisabled/send/getDanmakuX`、`setDanmakuSetting(1)` | `danmaku` 是嵌套对象；顶层无 `mode` 属性 |
| 事件 | `on(2)`、`off(2)`、`once(2)`、`emit(1)` | 另有 `isInitialized()` |
| 其他常用 | `toast`、`tooltip`、`setState(1)`、`requestStatue(2)`、`requestAutoplay(1)`、`fetch(1)`、`reloadAccess(0)`、`readFrameAsBlob(1)`、`readFrameAsDataURL(1)`、`updateRequestConfig(1)`、`hasValidAdv(0)`、`getAdvTotalDuration(1)` | `requestStatue` 为拼写原样（非 State） |

**实测嵌套对象键（均为对象，不是函数）**

| 对象 | 实测键 |
| --- | --- |
| `window.player.toast` | `create`、`update`、`remove`、`resumeClock`、`suspendClock`、`getActions` |
| `window.player.tooltip` | `create`、`update`、`remove` |
| `window.player.danmaku` | `open`、`close`、`isOpen`、`isDisabled`、`send`、`getDanmakuX` |
| `window.player.subtitle` | `willShowBubble`、`downloadLog`、`setDebugMode` |
| `window.player.track` | `requestAudioId`、`getAudioId`、`getAudioList` |
| `window.player.episode` | `setListButtonVisible`、`getCustomListPanelContainer`、`enableCustomListPanel`、`disableCustomListPanel`、`closeCustomListPanel`、`setNavigationState` |
| `window.player.interaction` | `restart`、`timeline`、`isComplete`、`jump` |
| `window.player.auxiliary` | `openTabList`、`closeTabList`、`isTabListOpen`、`enableUserSwitching`、`disableUserSwitching`、`isUserSwitchingDisabled` |
| `window.player.sharePanel` / `window.player.endPanel` | 均为 `open`、`close`、`isOpen` |
| `window.player.hotspot` | `set`、`get` |
| `window.player.i18n` | `locale`（实测值 `"zh-Hans"`）、`changeLocale` |

**实测不存在（`typeof === "undefined"`，严禁调用）**

`window.player.mode`、`window.player.volume`、`window.player.playbackRate`、`window.player.fullscreen`、`window.player.requestFullscreen`、`window.player.getFullscreen`、`window.player.danmakuMode`、`window.player.quality`。

**只读调用实测返回值示例（普通视频页）**

| 调用 | 实测返回 |
| --- | --- |
| `isPaused()` / `isEnded()` / `isMuted()` | `false` / `false` / `false` |
| `getCurrentTime()` / `getDuration()` | 约 `58.05` / `213` |
| `getPlaybackRate()` / `getVolume()` | `1` / `1` |
| `getQuality()` | 对象键：`oldA`、`nowA`、`newA`、`oldQ`、`nowQ`、`newQ`、`realQ`、`oldRQ` |
| `getStates()` | 对象键：`initError`、`pipEnabled`、`fullscreenEnabled`、`majorCtrlHidden`、`mainScreen`、`sideScreen` |
| `getLoop()` / `getAutoplay()` / `getLightOff()` / `getMirror()` | `false` / `true` / `false` / `false` |
| `getAspectRatio()` / `getPreferCodec()` | `"0:0"` / `0` |
| `danmaku.isOpen()` | `true` |

> 上述返回值是匿名登录态与探测时刻的样本，用于确认调用签名/返回形状；不要当作所有视频/登录态下的固定值。

### 3.3 字幕链路补证（2026-12-17 Phase 1 匿名实测）

- `[实测]` `GET https://api.bilibili.com/x/web-interface/nav` 匿名返回 HTTP 200、`code=-101`，但 `data.wbi_img.img_url/sub_url` 均存在（文件名 key 各 32 字符）；使用 `MIXIN_KEY_ENC_TAB` + 参数 `aid=80433022&cid=137649199` 构造 WBI 签名后请求 `GET /x/player/wbi/v2`，返回 HTTP 200、`code=0`，`data.subtitle.subtitles` 为空数组（匿名登录门控）。
- `[实测]` 同一视频 `GET /x/v2/dm/view?aid=80433022&oid=137649199&type=1` 返回 HTTP 200、`code=0`，`data.subtitle.subtitles` 有 12 条轨道（`zh-CN` / `zh-Hans` / `zh-Hant` / `zh-HK` / `en-US` / `ja` / `ko` 等），URL 形如 `http://aisubtitle.hdslb.com/bfs/subtitle/<hash>.json?...`；请求前需规范化为 `https://`。
- `[实测]` 含 AI 中文字幕样本：`BV1g1CxzSE8Y`（`aid=117766375872673`、`cid=44358107707`）经 `dm/view` 返回 `ai-zh`、`ai-ja`；`ai-zh` 的 URL 为 `http://aisubtitle.hdslb.com/bfs/ai_subtitle/prod/11776637587267344358107707<digest>?...`，规范化为 https 后直接请求返回 HTTP 200、`body` 72 条（首条 `from=0.2,to=1.82,content="众所周知"`）。另一匿名样本 `BV1K8mSzXEfy`（`aid=117796675590126`、`cid=44508385090`）返回 `ai-zh`，正文 `body` 64 条。
- `[实测]` 视频 `BV1GJ411x7h7` 的 CC 轨道（如 `zh-Hans`）经扩展 offscreen（扩展 Origin + `host_permissions`）直接拉取，可在浏览器内转换为 SRT/VTT/TXT/JSON 并交给下载管理器；匿名 WBI 空列表时必须回退 `dm/view`，不能误报「无字幕」。
- `[实测]` 多 P 视频 `BV1XY411o7Cv` 的 AI 中文字幕 `ai-zh` URL 路径包含 `aid+cid` 前缀，可按 `prod/<aid><cid><digest>` 规则完成归属校验。

### 3.3.1 视频缩略图接口实测（2026-12-18）

- `[实测]` `GET https://api.bilibili.com/x/player/videoshot?aid=80433022&cid=137649199&index=1`（匿名，带 `Referer: https://www.bilibili.com/`）：HTTP 200、`code=0`，`data` 含 `pvdata`、`img_x_len=10`、`img_y_len=10`、`img_x_size=160`、`img_y_size=90`、`image=["//i0.hdslb.com/bfs/videoshot/137649199.jpg"]`、`index=[0,0,5,11,17,...,211]`（33 项）。雪碧图尺寸 1600×900（10×10 格，每格 160×90），`image` 地址为协议相对 URL，需规范化为 `https://`。
- `[实测]` 雪碧图第 0 格为空白/黑帧占位，其余帧按 1 基 `shotIndex` 放在第 `shotIndex-1` 格；按 `index` 从后向前找到最后一个 `time >= index[i]` 作为 `shotIndex`，多张雪碧图按 `Math.floor((shotIndex-1)/(img_x_len*img_y_len))` 切换。页面侧加载 `*.hdslb.com` 图片无需 canvas 读取即可用 CSS background 展示；预览元数据经 background 代理小体积 JSON 获取。
- `[实测]` `pvdata` 为二进制大端 uint16 时间点序列（样本 `137649199.bin` 为 66 字节/33 值，与接口 `index` 布局一致）；`GET https://i0.hdslb.com/bfs/videoshot/137649199.bin` 返回 `Access-Control-Allow-Origin: *`，可用于 `index` 偶发为空时的回退解析。
- `[实测]` 番剧页字幕按钮内部可能带 `.bpx-player-ctrl-subtitle-ogv` 标记；底栏移除原字幕模块时需同时覆盖 `.bpx-player-ctrl-subtitle`、`.bpx-player-ctrl-subtitle-ogv` 及包含该标记的父级按钮。

### 3.4 `playurl` 流与媒体拉流实测（2026-12-17 Phase 2 补测）

- `[实测]` 匿名 WBI 签名请求 `GET /x/player/wbi/playurl?avid=80433022&cid=137649199&qn=127&fnval=4048&fnver=0&fourk=1&otype=json`（视频 `BV1GJ411x7h7`）：HTTP 200、`code=0`，`data.quality=64`，`data.timelength=212393`，`accept_quality=[112,80,64,32,16]`，`accept_description=["高清 1080P+","高清 1080P","高清 720P","清晰 480P","流畅 360P"]`。
- `[实测]` `support_formats[]` 字段：`quality`、`format`、`new_description`、`display_desc`、`superscript`、`codecs[]`、`can_watch_qn_reason`、`limit_watch_reason`、`report`。探测样本：112=`1080P 高码率`、80=`1080P 高清`、64=`720P 准高清`、32/16 等；`codecs` 列出同画质支持的 `av01.*` / `avc1.*` / `hev1.*` 编码串。`need_login` / `need_vip` 字段在匿名样本中不存在；以 `can_watch_qn_reason` / `limit_watch_reason` 与 `support_formats` 为准。
- `[实测]` 匿名样本 `dash.video[]` 实际仅返回 `id=32`（852×480）与 `id=16`（640×360）各 3 种编码轨（6 条）：`codecid` 7=`avc1.*`（AVC）、12=`hev1.*`（HEVC）、13=`av01.*`（AV1）；字段含 `id`、`codecid`、`codecs`、`bandwidth`、`width`、`height`、`frameRate/frame_rate`、`mimeType`、`baseUrl`/`base_url`、`backupUrl`/`backup_url`、`startWithSap`、`SegmentBase` 与 `segment_base`。`SegmentBase` 键为 `Initialization`、`indexRange`（样本视频 `0-1085` / `1086-1633`）。
- `[实测]` 匿名样本 `dash.audio[]` 3 条：`30216`（`mp4a.40.5`，43962bps）、`30232`（`mp4a.40.2`，102931bps）、`30280`（`mp4a.40.2`，203786bps），字段结构与视频轨相同；`dolby.audio` 为空、`flac` 不存在。请求 `qn=127/80/64` 在匿名态均返回 `quality=64` 且实际 dash 视频轨仍只有 32/16；UI 必须以实际返回轨道为准并提示权限/降级，不可假设请求 `qn` 一定有对应流。
- `[实测]` 媒体 URL 主机特征：`*.mcdn.bilivideo.cn`（PCDN，域名含 `mcdn`）、`*.edge.mountaintoys.cn`（URL 可能带端口如 `:4483`）、`upos-sz-mirror*.bilivideo.com` 等；每条轨 `backupUrl` 2 条。排序/筛选需合并 base+backups、默认过滤或降权 `mcdn`，并对未知 CDN 域名做权限/降级处理。
- `[实测]` `durl` 单文件兜底：`GET /x/player/playurl`（`fnval=0&fnver=0&fourk=0&otype=json`，`qn=64`）返回 `code=0`、`quality=64`、`format=mp4720`、`hasDash=false`、`durl=[{order:1,length:213000,size:51973319,ahead,vhead,url,backup_url}]`；`backup_url` 2 条。`durl` 形态下可直接下载单文件/分片，不依赖 dash 混流。
- `[实测]` **`chrome.downloads.download` 直下不携带 DNR Referer（Phase 2 运行态补证）**：对媒体 CDN URL 直接调用 `chrome.downloads.download({url})` 时，即使动态 DNR 规则覆盖所有 resourceTypes，仍收到 HTTP 403 HTML（`SERVER_FORBIDDEN`，约 552 字节）；同时 `headers` 选项不接受 `Referer`（`Unsafe request header name`）。因此扩展的小/中体积单轨降级改为 `offscreen` 带 DNR Range 拉流产出 `blobUrl` 再交 `chrome.downloads.download` 保存；仅超阈值时才回退 URL 直下并提示可能失败。
- `[实测]` **DNR 防盗链与 Range 流式拉流**：未加规则时页面 `fetch(url,{headers:{Range:'bytes=0-1023'},credentials:'omit'})` 对 base 与 backup 均返回 HTTP 403 HTML（无 `Access-Control-Allow-Origin`）。安装后台 `chrome.declarativeNetRequest.updateSessionRules` 修改请求头规则（`requestDomains: ['mountaintoys.cn','bilivideo.com','bilivideo.cn','akamaized.net','fastly.net']`，`resourceTypes:['xmlhttprequest']`，`Referer` 设为 `https://www.bilibili.com/`）后：
  - 页面 fetch 返回 HTTP 206、`Content-Range: bytes 0-1023/5799771`、`Content-Length: 1024`、`Content-Type: video/mp4`，读取 1024 字节成功。
  - **ISOLATED content script** 同样返回 HTTP 206、`type: 'cors'`、`Content-Range: bytes 0-1023/5799771`，成功读取 1024 字节；响应头 `Access-Control-Allow-Origin` 为 `null`，本探测下无需额外 DNR CORS 响应头。需在 manifest 为媒体 CDN 域声明 host 权限（`.bilivideo.com`、`.bilivideo.cn`、`.mountaintoys.cn` 等）后 DNR `modifyHeaders` 规则才生效。

### 3.5 全量弹幕接口实测（2026-12-17 Phase 2 补测）

- `[实测]` 现代 Protobuf 分段接口（匿名可用）：`GET /x/v2/dm/web/seg.so?type=1&oid=137649199&segment_index=1`（`pid` 可省略；`segment_index` 从 1 开始）返回 HTTP 200、`Content-Type: application/octet-stream`、约 163KB Protobuf 字节，首字节 `0a 6d 08 ...`（顶层 repeated field 1 = 弹幕元素，内含 varint `progress`、mode、fontsize、color 以及字符串 `midHash`（可见如 `d2b24dbe`）与正文）；同一 URL 两次请求字节数略有波动（163188/163092），需按 `id`/`idStr` 去重。`/x/v2/dm/wbi/web/seg.so`（WBI 签名）同样返回 200 Protobuf。
- `[实测]` 分段边界：`segment_index=0` 返回 HTTP 200（响应头 `bili-status-code: -400`，JSON 错误体）；`segment_index=2` 对 213 秒单段视频返回 HTTP 304（`bili-status-code: -304`，0 字节）。按视频时长计算 `ceil(duration / 360)` 个 6 分钟分段，1-based 顺序/受控并发请求；越界 304 视为空段结束。
- `[实测]` 兜底 XML 接口：`GET /x/v1/dm/list.so?oid=137649199` 返回 HTTP 200、`Content-Type: text/xml`、约 129KB 明文 `<?xml version="1.0" encoding="UTF-8"?><i>...`（本探测未压缩），可直接解析 `<d p="...">text</d>`；需兼容可能的 deflate 编码。

---

### 3.6 Phase 3 探活补证（2026-12-17）

**`SegmentBase` 与 `sidx`（实测）**
- `[实测]` 普通视频 `qn=32` 的 DASH 轨均含 `SegmentBase: { Initialization, indexRange }`（字段大小写原样）：
  - 视频 AVC 轨（id=32, codecid=7）：`Initialization="0-1011"`、`indexRange="1012-1547"`；总长 `20872903`。`indexRange` 抓回 536B `sidx`：`version=0`、`reference_ID=1`、`timescale=16000`、`earliest_presentation_time=336`、`first_offset=0`、`reference_count=42`；前 4 条 reference 均为 `referenced_size` 递增、`subsegment_duration=80000`（5 秒）、`starts_with_SAP=1, SAP_type=1, SAP_delta=0`。首个媒体字节位于 `indexRange.end + 1 + first_offset = 1548`。
  - 音频轨（PGC 样本 id=30216）：`Initialization="0-953"`、`indexRange="954-4573"`、总长 `12831100`；`sidx` 体积 3620B，`version=0`、`reference_ID=2`、`timescale=48000`、`earliest_presentation_time=960`、`first_offset=0`、`reference_count=299`。
- `[实测]` `Range` 请求 `Initialization`/`indexRange` 均返回 HTTP `206` 与准确 `Content-Range`；未带 `Referer` 的直连请求返回 403 HTML，需沿用 DNR/Referer 通道。部分首选 CDN（如 `upos-sz-mirrorhwo1.bilivideo.com`）会 302 到 `zz13.yirujs.com`，后者携带 `Referer` 时正常返回 206，因此 DNR 与 host permissions 需覆盖该重定向域。本轮公开样本仅见 `sidx` version 0，解析实现需同时兼容 version 1。

**番剧页（实测 `https://www.bilibili.com/bangumi/play/ep323085`）**
- `[实测]` 页面为 Next.js 壳（`#__next`），**无** `#__INITIAL_STATE__`、无 `.left-container`、无 `#playerWrap`、无 `#arc_toolbar_report`、无 `#commentapp`；存在 `.bpx-player-container`（668×422，`data-screen="normal"`）与 `.bpx-player-video-wrap video`，`window.player` 存在。
- `[实测]` 元数据来源：
  - `window.player.getManifest()` 返回 `{p, aid, cid, bvid:null, seasonId, episodeId, kind:1, seasonType:1, quality, hasPrev, hasNext, ...}`；切集后实时更新。
  - `GET /pgc/view/web/season?ep_id=...` 返回 `result.episodes[]`；其中 `episode.title` 可能只是集号（如 `"1"`），展示用标题应优先取 `long_title`（如 `"云霄飞车杀人事件"`）或 `show_title`（如 `"第1话 云霄飞车杀人事件"`），`duration` 为毫秒。
  - `window.__playinfo__.result` 含 `video_info`（`quality`、`timelength`、`accept_quality`、`support_formats`、`dash`、`is_preview` 等）以及 `play_view_business_info`、`view_info`、`play_check`；`ep323085` 匿名 `is_preview=false`、`play_check.play_detail="PLAY_WHOLE"`、画面时长 1494s。
  - DOM 标题 `.bpx-player-top-title` 显示“第1话 云霄飞车杀人事件”；`__playinfo__` 在切集后可能滞后，应以 `getManifest()` + 番剧 season API 为权威。
- `[实测]` 番剧流接口 `GET https://api.bilibili.com/pgc/player/web/v2/playurl?ep_id=323085&cid=184593713&qn=80&fnval=4048&fnver=0&fourk=1&otype=json` 匿名返回 HTTP 200、`code=0`：`result.video_info.quality=32`，`accept_quality=[80,64,32,16]`，`dash.video` 6 条、`dash.audio` 3 条；`support_formats` 中 80/64 带 `need_login:true`、`has_preview:false`、`can_watch_qn_reason:0`。`play_view_business_info.user_status.is_login=0`、`vip_info.real_vip=false`；`video_info.is_preview=false`。无 `durl` 字段（存在 `durls` 键名，需兼容单文件形态）。
- `[实测]` 番剧切集 SPA：可信点击 `.bpx-player-ctrl-next`（title=下一个）后 URL 变为 `/bangumi/play/ep323086?from_spmid=...`，`performance.timeOrigin` 与 navigation 条目不变，`getManifest()` 的 `episodeId/aid/cid` 与 `.bpx-player-top-title` 同步更新；根节点各 1 个。底栏原生 `.bpx-player-ctrl-eplist` 普通模式下宽 0，选集面板类名 `PlayerEpisodePanel_*`（按需渲染）。
- `[实测]` 挂载方式：无稳定 Vue 外内容锚点；工具箱统一使用 `document.body` 上的悬浮图标 + 浮动面板（不依赖页面内容锚点）；播放器底栏仍挂在 `.bpx-player-container` 内，且不再包含工具箱切换按钮。

**合集/稍后再看（实测）**
- `[实测]` 合集样本 `https://www.bilibili.com/list/5294454?bvid=BV1fcmfzYEoR` 自动补 `oid` 参数；存在 `.bpx-player-container`、`#playerWrap`、`#commentapp`+`bili-comments`；**无** `.left-container`/`#arc_toolbar_report`，`window.__INITIAL_STATE__` 含 `bvid/aid/cid/p/videoData`，`getManifest()` 返回当前 `aid/cid/bvid`，`seasonId=null`。该页复用统一悬浮图标 + 浮动面板入口，不再区分内联/浮动模式。
- `[实测]` `/list/watchlater`（匿名）：HTTP 200，但无 `.bpx-player-container` / `video`，正文报错“请登录后再查看稍后再看列表 -101”，不挂载工具箱；登录态播放器形态 `[待实测]`，路由识别与无播放器不挂载需同时支持。
- `[实测]` 合集/播单切集时 URL 的 `bvid`/`oid` 及 `__INITIAL_STATE__`/`getManifest()` 会更新，需以 URL 身份键 + 实时 `view` 接口校验避免复用旧上下文。

### 3.7 合集与选集列表接口实测（2026-12-18）

- `[实测]` **普通视频 UP 合集**：`GET /x/web-interface/view?bvid=BV1fcmfzYEoR`（匿名，带 `Referer: https://www.bilibili.com/`）返回 `data.ugc_season`：样本 `id=813161`、`title="真人合集！"`、`sections[].episodes[]` 共 **60** 项；每个 episode 含 `aid/bvid/cid/title` 与 `pages[]`（`cid/page/part/duration`）。当前视频即该合集第 60 项（按 `cid` 可匹配当前上下文）。多 P 普通视频则由同一响应的 `data.pages[]`（`cid/page/part/duration`）给出全集。
- `[实测]` **番剧选集**：`GET /pgc/view/web/season?ep_id=323085` 返回 `result.title="名侦探柯南（中配）"`、`result.season_id=33415`、`result.episodes[]`（样本 1283 项）及 `result.section[].episodes[]`（合集共得到 1284 个有效条目）；每项含 `ep_id/aid/bvid/cid/title/long_title/duration(ms)`。匿名可读，播放权限仍由 `pgc playurl` 决定。
- `[实测]` **`/list/<id>` 播单页**：样本 `https://www.bilibili.com/list/5294454?bvid=BV1fcmfzYEoR` 对应 `mediaListInfo.mid=5294454`、`upper.name="逗比的雀巢"`、`title="逗比的雀巢"`、`media_count=179`（UP 主的全部视频列表，不是当前视频的 UP 合集）。
  - 信息接口：`GET /x/v1/medialist/info?type=1&biz_id=5294454&tid=0` 返回 `data.{id,title,media_count,mid,upper.name}`。
  - 资源接口：`GET /x/v2/medialist/resource/list?type=1&biz_id=5294454&ps=20&desc=true&sort_field=1&tid=0&otype=2&with_current=false&direction=false`（首屏不传 `oid` 返回 `index=0..19`）返回 `data.{has_more,total_count,media_list[]}`；`media_list[]` 字段为 `id`（aid）、`bv_id`、`title`、`duration`、`index`、`pages[].id`（cid）/`pages[].title`/`pages[].page`。翻页用 `oid=<上一页最后一项 id>&direction=false`（样本第 2 页返回 `index=20..39`）。
  - `[实测]` `total_count` 与实际可取回条目不完全一致：样本 179 条中部分条目因失效/不可见不会返回（分页可能出现 19 条或末尾空页且 `has_more=false`），实现应按有效条目渲染并显式提示已过滤数量。
- `[参考]` **稍后再看**：BewlyCat 使用 `GET /x/v2/history/toview/web?pn=1&ps=20` 获取分页列表（`data.{count,list[]}`，条目含 `aid/bvid/cid/title/duration/pages[]`，番剧条目可能带 `is_pgc` 与 `bangumi.ep_id`）；需登录态。匿名访问 `/list/watchlater` 页面已实测报 `-101` 且无播放器，登录态接口与播放器形态仍标记 `[待实测]`。
- `[实测]` 扩展运行态（Chrome headless dev 会话）：UGC 合集页自动加载 60 项并默认选中当前视频；`/list/5294454` 首屏 20 项、点击“加载全部”后有效条目 167/179（过滤 12 个不可用条目）；番剧 `ep323085` 加载 1284 个选集条目；合集批量下载支持“视频标题 / 合集名称”命名（单项合集名如 `真人合集！-480P 标清.mp4`，多项自动追加序号），命名设置跨页面持久化。

---

## 4. B 站特有开发红线

### 4.1 Shadow DOM 样式隔离 `[实测]` + `[参考]`

- `[实测]` 页面评论区 `bili-comments` 使用 open shadow root；`document.querySelector` 不会穿透 shadow 边界，`event.target` 进入 shadow 后会重定向到宿主。
- `[参考]` 扩展自身 UI 必须挂载在独立 shadow root 中并注入重置样式，避免与 B 站页面样式互相污染：BewlyCat 使用 `container.attachShadow({ mode: 'open' })`，把 reset CSS、应用根节点与图标都放进 shadow root（`.refs/bewlycat/src/contentScripts/index.ts:2255-2270`）。
- 需要进入 B 站自己的 shadow DOM（如 `bili-comments` 内部）时，必须显式遍历 `element.shadowRoot` 或递归收集 shadow host（`.refs/bewlycat/src/inject/commentAiFilter.ts:424-430,638,1055`）。本轮只确认了 `bili-comments` 宿主存在且 `shadowRoot` 为 open，内部选择器全部 `[待实测]`。
- 注意 shadow root 内仍会继承页面可继承属性（字体、颜色、`--custom-props` 等），重置样式需覆盖必要的继承项。

### 4.2 全屏子树挂载限制 `[实测]`

- `[实测]` 原生全屏时 `document.fullscreenElement === .bpx-player-container`（不是 `#playerWrap`、也不是 `#bilibili-player`），且容器 DOM 位置不变、`data-screen="full"`。浏览器全屏只渲染 fullscreen 元素子树——**挂到 `document.body` 或其他祖先的扩展浮层在全屏时会消失**。
- 播放器内 UI（按钮、菜单、浮层）应挂进 `.bpx-player-container` 子树：控制栏按钮优先插槽 `.bpx-player-control-bottom-right` / `.bpx-player-control-bottom-left`；菜单/面板可挂在容器内并随 `[data-screen="full"]`、`[data-screen="web"]` 做样式适配。
- `[实测]` 网页全屏只切换 `data-screen="web"` 与 `#bilibili-player.mode-webscreen`，不进入原生全屏，但同样不要依赖固定父级类名。
- `[参考]` BewlyCat 在全屏切换时监听 `fullscreenchange` 并重开面板，因为进入全屏会改变 top-layer 顺序（`.refs/bewlycat/src/components/PlayerLoudnessControl.vue:255`）；迷你模式 `data-screen="mini"` 本轮未实测 `[待实测]`。
- `[实测]` 匿名状态下登录弹窗 `.bili-mini-mask` 会拦截真实点击；写全屏相关自动化验收时先关闭 `.bili-mini-close-icon` 或处理弹窗，不要绕过真实用户交互约束。

### 4.3 `composedPath()` 输入框焦点豁免 `[实测]` + `[参考]`

- 全局快捷键 / `keydown` 处理器必须忽略来自输入控件的按键：检查 `event.composedPath()` 中是否存在 `HTMLInputElement`、`HTMLTextAreaElement` 或 `contentEditable === 'true'` 元素（BewlyCat 实现见 `.refs/bewlycat/src/components/Dock/Dock.vue:886-934`）；同时检查 `document.activeElement`。
- 因页面和扩展都可能使用 Shadow DOM，`event.target` 会被重定向，必须用 `event.composedPath()`；判断当前焦点时应沿 `shadowRoot.activeElement` 逐层向内查找（Bilibili-Evolved `.refs/bilibili-evolved/src/core/utils/index.ts:549-570`）。
- `[实测]` 页面内存在 `input.bpx-player-dm-input`（占位「发个友善的弹幕见证当下」）和 `input.bui-danmaku-switch-input`（弹幕开关 checkbox）。在弹幕输入框、评论输入框及扩展自己的输入控件中打字时，快捷键（空格、方向键、字母键等）不得触发播放器/扩展动作；有 IME 组合输入时应额外检查 `event.isComposing`。

### 4.4 Web Audio 单次绑定缓存 `[参考]`（本轮未实测音频行为）

- 浏览器约束：同一个媒体元素只能创建一个 `MediaElementAudioSourceNode`；对同一 `<video>` 重复调用 `AudioContext.prototype.createMediaElementSource` 会抛错。B 站原生播放器可能提前捕获媒体元素，因此音频增强必须在 `document_start` 早期介入并做缓存。
- BewlyCat 的实现要点（`.refs/bewlycat/src/inject/audio/localLoudness.ts`）：
  - 用 `WeakMap<HTMLMediaElement, SourceRecord>` 缓存绑定，同一元素 + 同一 context 时直接返回已有 source（第 124-134、247-256 行）。
  - 在 `document_start` 包装 `AudioContext.prototype.createMediaElementSource`，并保留恢复原型的清理路径（第 127、882-883 行）。
  - 处理 Document Picture-in-Picture 新窗口的跨 realm 元素（`getPlayerDocuments`、realm-aware `isMediaElement` 检查，第 35-100 行）；不能只用单一 `instanceof`。
  - 释放时断开节点并还原原生连接，不关闭页面拥有的原生 context（第 259-270 行附近）。
- 规范：任何音频功能必须**按媒体元素单次绑定 + WeakMap 缓存**；SPA 换视频/换集时新 `<video>` 元素重新绑定；卸载时断开所有节点与监听，不在同一元素上反复创建 source/context。

### 4.5 SPA 幂等挂载与 `AbortController` 清理 `[实测]` + `[参考]`

- `[实测]` SPA 切页保留同一个 `window`/document，但播放器 DOM 会重建，且 `__INITIAL_STATE__` / `__playinfo__` 可能过期或缺失。所有挂载逻辑必须**可重复执行且幂等**：
  - 每个挂载点只创建一个带稳定标记（如 `data-bilix-root`）的根节点；挂载前检查是否已存在，重复触发时更新内容而不是追加第二份。
  - 不跨路由缓存 `<video>`、`.bpx-player-container` 等 DOM 引用；每次同步重新查询。
  - 用一个模块级 `AbortController` 统一管理 `addEventListener(..., { signal })` 与清理：销毁/切页时 `controller.abort()`，并 `disconnect()` 所有 `MutationObserver` / `ResizeObserver`，移除注入节点（BewlyCat 示例：`PlayerLoudnessControl.vue:56,251-271` 用 `const life = new AbortController()`、监听全部带 `{ signal: life.signal }`、`onBeforeUnmount` 调 `life.abort()`；`ambilightControl.ts:41-42` 分离 `discoveryLifetime` 与 `engineLifetime`）。
  - 历史路由监听：MAIN world 包装 `history.pushState/replaceState`（派发自定义事件后再调原生方法），监听 `popstate`/`hashchange`/`pageshow`，在 `queueMicrotask` 中读取更新后的 URL，并按 URL 去重（`.refs/bewlycat/src/inject/index.ts:1242-1247`、`src/contentScripts/index.ts:1726-1746`；参考实现事件名：`pushstate`、`replacestate`）。
  - `[参考]` 番剧 SPA 切集可能复用同一个 `bili-comments` 而 URL 的 `ep` 已变化（`.refs/bewlycat/src/contentScripts/index.ts:1321-1327`），因此不能只观察 DOM 节点是否还存在，应以 URL + 播放器关键节点变化共同触发幂等同步；同时注意 Document PiP 会把节点搬到另一 document。
  - `[实测]` 不得向 Vue 管理的 `#app` 子树（例如 `.left-container` 子级）插入扩展宿主节点：会触发 Vue `$scopedSlots` / `HierarchyRequestError` 错误并破坏推荐视频 SPA 点击；扩展宿主应挂到 `document.body` 并按锚点几何定位（见 §2.5）。

### 4.6 调用站点 API 的 WBI / `bili_jct` 约束 `[参考 + 实测线索]`

> `.refs/bilibili-api-collect` 当前 HEAD 已无协议文档，以下约束来自 `.refs/bewlycat` 的现行实现；新接口/新字段必须先在真实页面或受控请求中验证后再更新本文档。

**通用约束**

- 优先通过页面 DOM / `window.player` 完成播放控制；必须调用站点接口时，由扩展后台（带最小必要 host 权限与 cookies）或页面上下文发起，不绕过风控、验证码、登录弹窗或 `data-v-risk="fingerprint"` 校验。
- 不在日志、遥测或报错信息中记录 Cookie（尤其 `bili_jct`、`SESSDATA` 等）与完整签名参数；写操作（发送弹幕、收藏、稍后再看、动态等）必须有明确用户动作触发，不静默批量调用。

**WBI 签名（BewlyCat 现行实现：`.refs/bewlycat/src/background/wbiSign.ts`、`utils.ts:285-308,384-470`）**

1. 从 `GET https://api.bilibili.com/x/web-interface/nav` 获取 `data.wbi_img.img_url` 与 `data.wbi_img.sub_url`；登录态 `code === 0` 与匿名态 `code === -101` 都可能返回 `wbi_img`（`wbiSign.ts:246-260`）。
2. 取 URL 文件名（去掉目录与 `.png`）得到 `imgKey`、`subKey`；拼接 `raw = imgKey + subKey`，按固定 64 项 `MIXIN_KEY_ENC_TAB` 取前 32 位生成 `mixinKey`（`wbiSign.ts:6-11,66-78`）。
3. 为参数加入 `wts = Math.round(Date.now() / 1000)`，按键名升序排序；过滤 `undefined`/`null`/`''`（保留数字 `0` 与布尔 `false`）；参数名与值先去掉 `!'()*` 字符再 `encodeURIComponent`（`wbiSign.ts:81-86,142-180`）。
4. `w_rid = md5(排序后的查询串 + mixinKey)`，最终连同 `wts`、`w_rid` 一起发送（`wbiSign.ts:142-180`）。
5. 登录态与匿名态（`credentials: 'omit'`）的 nav 可能返回不同密钥，**必须分别缓存**（`wbiSign.ts:47-48`）；缓存时效 24 小时；签名失败/风控时刷新密钥并重试一次（`utils.ts:384-470`）。`/x/web-interface/nav` 与 `/x/web-interface/bili_ticket` 不签名；路径包含 `/wbi/`、匹配 `/x/.*/v[123]/` 或特定接口（如 `feedback/dislike`）需要 WBI（`wbiSign.ts:283-305`）。

**`bili_jct` / CSRF**

- 写接口的 `csrf` 参数值取自 Cookie `bili_jct`：BewlyCat 以 `getCSRF = () => getCookie('bili_jct')` 读取（`.refs/bewlycat/src/utils/main.ts:48`），各写接口（收藏、稍后再看、动态、历史等，如 `src/background/messageListeners/api/favorite.ts` 等）在请求体/参数中携带 `csrf`；匿名状态下该值为空，写操作必然失败。
- 不要伪造或跨站复用 `csrf`；Cookie 读取失败时直接按未登录/失败处理，不发送半成品请求。
- 实测页面 DOM 线索：弹幕输入容器与发送按钮带 `data-v-risk="fingerprint"`（见 §2.2），说明站点对写路径有风控/指纹校验，扩展应避免构造隐蔽的自动化写入。

---

## 5. 未关闭项 / `[待实测]` 清单

| 项目 | 当前状态 | 复测建议 |
| --- | --- | --- |
| `bwp-video`（WASM 播放器灰度） | 本轮 `bwp-video` 0 命中，`__ENABLE_WASM_PLAYER__ === false`；选择器来自 `[参考]` | 灰度命中时重新探测 `bwp-video` 的 DOM 位置、内部结构、控制器方法与 `window.player` 关系，更新 §3.1 |
| `data-screen="mini"` / `#bilibili-player.mini-player` | `[参考]`，本轮仅实测 `normal` / `full` / `web` | 触发迷你播放器后探测容器父级、属性、控制栏插槽是否仍存在 |
| 三态弹幕「精简」`.bui-danmaku-switch-new` + `indeterminate` | `[参考]`（Bilibili-Evolved `base.ts:80-100`），本轮仅见两态开关 | 灰度账号复测开关 DOM 与状态读写 |
| 登录后的 `/list/watchlater` 播放页播放器结构 | 匿名仅见 `.playlist-app` 与 `-101/-400` 错误 | 登录态下探测 `.bpx-player-container` 挂载位置、列表切换是否 SPA、`window.player` 是否一致 |
| `/list/ml*`、`/list/<mid>`、`/medialist/play/*`、`/cheese/play/*`、`/festival/*`、`/bangumi/play/ss*` | `[参考]` / HTTP 层面的部分结果 | 各取一个公开样本页实测路由与播放器容器差异 |
| 多语言前缀路由（`/ja/video/...` 等） | `[参考]` | 实测一个公开样本 URL 是否 200、播放器锚点是否一致 |
| `bili-comments` shadow root 内部结构 | 仅实测宿主存在且 open | 若后续功能涉及评论区注入，逐个探测内部自定义元素与选择器 |
| Web Audio 行为 / 单次绑定实测 | 仅 `[参考]` 源码 | 在隔离浏览器中验证重复 `createMediaElementSource` 错误与缓存实现，再更新 §4.4 |
| WBI 签名与写接口 | 仅 `[参考]` 源码 + DOM 风控线索 | 使用测试账号在可撤销的只读/测试范围验证签名与 `csrf` 错误码，不在生产批量试写 |

2026-12-17 Phase 1 已补证关闭：视频页内容锚点与 Vue DOM 挂载红线（§2.5、§4.5）、多 P 点击 SPA 切页（§1.3）、匿名字幕 WBI + `dm/view` + AI 中文字幕正文链路（§3.3）。
2026-12-17 Phase 2 已补证关闭：`playurl` DASH/`durl`/清晰度与编码/CDN 特征（§3.4）、DNR Referer 与 ISOLATED Range 206（§3.4）、Protobuf `seg.so`/兜底 `list.so` 编码与边界（§3.5）、网页全屏评论区纯 CSS 侧栏方案（§2.6）。仍待后续阶段：`bwp-video` 灰度、番剧/合集/稍后再看上下文、登录态 cookie/CDN 高阶权限样本。
2026-12-18 合集/选集批量下载已补证：view `ugc_season`、多 P `pages[]`、PGC season `episodes[]`、`/x/v1/medialist/info` 与 `/x/v2/medialist/resource/list` 游标翻页（§3.7）。仍待登录态实测：稍后再看 `/x/v2/history/toview/web` 完整链路与登录态高清/大会员样本。

---

## 6. 维护约定

1. 每次更新本文件必须保留/更新顶部探测日期、样本 URL、登录态与浏览器版本；新结论用 `[实测]` / `[参考]` / `[待实测]` 标注，禁止把未执行过的探针写成实测。
2. 遇到未记录的选择器、播放器方法或接口字段：先查 `.refs/bewlycat` 与 `.refs/bilibili-evolved`，再用 `@extension.dev/mcp` 或受控浏览器在真实页面探活，确认后同时更新本文对应章节与 §5 清单。
3. `.refs/` 仅作只读事实参考，不得整文件拷贝第三方实现到 `src/`；`.refs/` 已被 `.gitignore` 忽略。
