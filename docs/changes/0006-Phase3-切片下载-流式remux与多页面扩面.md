# Phase 3：sidx 区间切片、流式 remux、多页面扩面与 Firefox 显式降级

> 状态：已执行（2026-12-17）
> 影响范围：`src/core/media/`、`src/core/runtime/`、`src/core/bridge/`、`src/core/api/`、`src/core/rpc/`、`src/background/`、`pages/offscreen.ts`、`src/offscreen/workers/`、`src/features/{media-downloader,danmaku,subtitle-downloader,video-info,quick-actions,toolbox}/`、`src/ui/styles.ts`、`tests/`、`docs/`
> 事实基线：[`docs/bilibili-surface.md`](../bilibili-surface.md)（2026-12-17 Phase 3 探活补证）

## 背景

Phase 3 按 `docs/toolbox-design.md` 补齐三项能力并收口已知边界：高级模式 `SegmentBase`/`sidx` 区间切片下载、4K/8K 超长视频单文件流式 remux（`SeekableSink` + 64 位 `mdat` 回填 + `v1` 时长/`co64`）、番剧/合集/稍后再看多页面扩面，以及 Firefox/受限环境的显式能力降级与裸直链回退收口。

## 方案

- **sidx 区间切片**：新增 `src/core/media/sidx.ts` 解析 v0/v1 `sidx`（`earliest_presentation_time`、`first_offset`、`references` SAP 位域），按请求区间向后对齐关键帧分片、音频取重叠分片覆盖视频区间；B 站分片边界实测有约 0.021s `ept` 偏移，下载路径使用 0.25s SAP 容差避免多拉整个 5 秒分片。`pages/offscreen.ts` 新增 `media.sidx.inspect`（仅拉 `indexRange`）与 `kind:'slice'` 任务：只拉取 `Initialization`、`indexRange` 与对齐后的目标分片 Range（校验 206，多 CDN failover），输出经 `mp4Mux.ts` 的 `slice` 窗口裁剪：按视频首帧呈现时间为公共原点重排 `dts/cts`、裁剪超出窗口的尾部样本，消除首帧 CTS 偏移（必要时写有符号 `ctts v1`），产出独立短 MP4 后仍走 `blobUrl + downloads.download` 与回收监听。
- **流式 remux（`SeekableSink`）**：新增 `src/core/media/streamingMp4.ts`。`SeekableSink` 抽象 `write/seek/close/abort`，生产实现 `FileSystemSeekableSink` 包装 `FileSystemWritableFileStream`，测试使用真实本地临时文件 Sink。引擎顺序解析输入 fMP4 的 `ftyp`/`moov`（`trak` 的 `tkhd/mdhd/hdlr/stsd/mvex/trex`）与 `moof`（`tfhd/tfdt/trun`，支持多 `trun`、`trun v1` 有符号 CTS、默认样本时长来自 `trex`），用 `Range` 2 MiB 分片流式读取（校验 206 + failover），把裸样本载荷直接写入 16 字节 64 位 `mdat` 占位头后的 `mdat`，内存只保留样本索引表（时长/CTS 偏移/大小/同步标志/块偏移）与当前缓冲；结束后 `seek` 回填 64 位 `mdat` 长度，转到文件末尾写入统一 `v1` 时长的 `mvhd/tkhd/mdhd` 与 `co64` 的完整 `moov`。取消/异常中止所有 `fetch` 并调用 `sink.abort()` 清理半成品。
- **简单模式超阈值衔接**：简单模式超过内存阈值时在错误框提供「流式保存单文件（FSA）」（点击手势内同步调用 `showSaveFilePicker()`）与 `curl`/`aria2c` 命令回退；`durl` 单文件则复用 FSA 分片直写。无 FSA 或缺少 offscreen 时不再调用 `chrome.downloads.download(https CDN URL)` 裸直下，改为明确提示 + 复制带 `Referer`/`User-Agent` 的命令（`src/core/media/downloadCommands.ts`）。
- **多页面扩面**：`routeWatcher.ts` 保留番剧 `ep/ss` 与合集 `bvid/oid` 身份键；新增 MAIN 桥 `player.getManifest` 白名单命令；`pageContext.ts` 为番剧新增 `/pgc/view/web/season` + manifest 元数据解析（优先 `long_title` 作为分集标题，校验 `is_login`/`real_vip`/`is_preview`），为合集/稍后再看复用 view/playurl 链路；后台代理新增 `/pgc/player/web/v2/playurl` 与 `/pgc/view/web/season`；`playurl.ts` 解析 `SegmentBase`（大小写兼容）与 PGC 响应（试看/登录/大会员状态、`need_login`/`need_vip` 清晰度禁用、`durls` 兜底）。番剧/合集页因缺少 Vue 树外稳定内容锚点统一回退到紧凑可折叠浮动层，普通视频页保留内联锚点挂载。
- **CDN 重定向域收口**：实测部分视频首选 CDN 线路 `upos-sz-mirrorhwo1.bilivideo.com` 会 302 到 `zz13.yirujs.com`，直接请求因缺少 `Referer` 返回 403，携带 `Referer` 后返回 206。将 `yirujs.com` 加入 `manifest.json` 的 `host_permissions`、DNR `MEDIA_REQUEST_DOMAINS`、offscreen/background 媒体域白名单后，默认首选线路可直接带 Referer 拉流成功，不再留下失败请求 error 日志。
- **Firefox/受限环境降级**：新增 `src/core/capabilities.ts` 集中探测 `hasFileSystemAccess`/`hasOffscreenDocument`/`hasDnrSessionRules`/`hasDownloadsApi` 与浏览器家族。运行态发现内容脚本无法看到 `chrome.offscreen`/`getContexts` 与 DNR API，因此内容脚本侧结合浏览器家族与 `chrome.runtime.getManifest().permissions` 判断（Firefox 构建会移除 `offscreen` 权限）。缺 offscreen 时简单模式、区间切片、封面/字幕/弹幕依赖项显式禁用并给出原因；缺 FSA 且缺 offscreen 时高级模式显示命令回退。字幕列出/video 信息/番剧清晰度权限仍可查看。
- **交互修复**：`VideoDownloadSection` 增加切片起止时间校验（`mm:ss`/`hh:mm:ss`/秒）、「当前」按钮经 MAIN 桥读取播放时间、预览实际关键帧覆盖与预计字节数、切片任务进度/取消/错误重试；CDN 手动选择会作为切片任务首选线路；清除共享 `copyText` 到 `core/utils/clipboard.ts`。

## 实施（改动文件清单）

- 核心媒体：`src/core/media/{sidx.ts,sliceTime.ts,streamingMp4.ts,downloadCommands.ts,playurl.ts,mp4Mux.ts,download.ts}`、`src/core/media/mp4Mux.ts` 导出 `RawBox` 并支持 `slice` 选项
- 运行时/桥接/API：`src/core/runtime/{pageContext.ts,routeWatcher.ts}`、`src/core/bridge/{protocol.ts,mainHost.ts}`、`src/core/api/{client.ts,transport.ts}`、`src/core/rpc/protocol.ts`、`src/background/{proxy.ts,dnr.ts,index.ts}`、`src/manifest.json`、`src/core/capabilities.ts`、`src/core/utils/clipboard.ts`
- Offscreen/Worker：`pages/offscreen.ts`（`sidx.inspect`、`slice` 任务、进度/取消/failover、媒体域白名单）、`src/offscreen/workers/mux.worker.ts`、`src/core/media/mp4Mux.ts`
- 功能/UI：`src/features/media-downloader/{VideoDownloadSection.tsx,advancedDownload.ts}`、`src/features/toolbox/{index.tsx,ToolboxApp.tsx}`、`src/features/{quick-actions,actions.ts,QuickActions.tsx}`、`src/features/video-info/VideoInfoSection.tsx`、`src/features/subtitle-downloader/SubtitleSection.tsx`、`src/features/danmaku/DanmakuSection.tsx`、`src/ui/styles.ts`
- 测试/类型：`tests/{sidx.test.ts,streamingMp4.test.ts,multipage.test.ts,node-fs.d.ts}`、`src/types/bun-test.d.ts`
- 文档：`docs/bilibili-surface.md`、`docs/toolbox-design.md`、`docs/README.md`、`docs/changes/README.md`、本文件

## 执行验证记录

### 环境

- 日期：2026-12-17；Windows x64；Bun 1.4.5；Extension.js 4.5.0；Node v26.15.0；TypeScript 7.0.2；`ffprobe` 本机可用
- 受控浏览器：Playwright Chromium（`C:\Users\root\AppData\Local\ms-playwright\chromium-1254\chrome-win64\chrome.exe`），无头模式，`@extension.dev/mcp`（`extension_dev --headless --allowEval`）

### 静态与自动化

| 命令 | 实际结果 | 结论 |
| --- | --- | --- |
| `bun run typecheck` | `tsc --noEmit` 退出码 0 | 通过 |
| `bun test` | `39 pass / 0 fail / 338 expect()`，覆盖 sidx v0/v1 解析与 SAP 对齐、B 站 ept 容差、音频覆盖、时间输入、co64 >4GB 编解码、真实本地临时文件流式 remux（64 位 mdat 回填、v1 时长/co64、样本载荷与块偏移）、abort 清理、切片时间戳归零、多页面路由、PGC playurl/season、能力探测与 curl/aria2c 命令 | 通过 |
| `bun run build` | Extension.js 4.5.0 产出 `dist/chromium`（content-1 459.81KB、content-0 8.95KB、offscreen 29.95KB、mux-worker 157.02KB、service_worker 10.86KB 等，总计约 704.7KB） | 通过 |
| `bun run build:firefox` | 产出 `dist/firefox`；构建器提示 Firefox 无 `offscreen` 权限并自动剔除，背景转为 event page；约 704.5KB | 通过（降级构建） |

### 真实页面与真实数据运行态

| 检查项 | 实际观测 | 结论 |
| --- | --- | --- |
| 真实 `sidx` 切片纯数据验证（`BV1GJ411x7h7` aid=80433022 cid=137649199，qn=32，区间 5–10s） | 视频只取 ref 1（520,144B）、音频取 ref 1–2（266,342B），输出 637,152B；MP4Box 解析 `duration=4886ms`、视频 122 样本/音频 229 样本；`ffprobe` 报 `format.duration=4.885333`、`codec_type=video/audio` 均有效 | 通过 |
| 真实 B 站 fMP4 轨流式 remux（Bun 脚本 + Referer，`BV1GJ411x7h7` qn=32 完整视频/音频轨写入真实临时文件） | 1.67s 完成；输出 26,292,615B，`ftyp:36 / mdat:26184547 / moov:108032`；64 位 `mdat largesize=26184547`（= 16 + payload 26,184,531）；`ffprobe`：video h264 852×480、212.24s、5306 帧，audio aac 双声道、212.308833s、9952 帧，容器时长 212.36s，`format_name=mov,mp4,m4a` | 通过 |
| 默认首选 CDN 线路（hwo1 302 → yirujs） | 带 Referer 直连重定向目标返回 `206 Partial Content`；补充 host permissions + DNR `MEDIA_REQUEST_DOMAINS` 后，默认首选线路切片预览成功且 `extension_logs_read --level error` 为 0 | 通过 |
| 普通视频页切片 UI（`/video/BV1GJ411x7h7`，高级模式，选择可用边缘线路后输入 `00:05`–`00:10`） | `media.sidx.inspect` 预览显示「预计覆盖 00:05 – 00:10（视频起点已对齐关键帧 00:05，音频自动对齐；需拉取约 768.1 KB）」；「当前」按钮经 MAIN 桥读取 `61.173s` 填入 `01:01`；受控点击「下载切片 MP4」得到任务 `#5`，`downloads.search` 显示 `fileSize=637152`、`state=interrupted`、`error=USER_CANCELED`（无头环境无法弹出保存对话框）；offscreen `download.stats` 返回 `activeBlobUrls=0, releasedBlobUrls=1, pendingMediaJobs=0` | 通过（无头保存限制已说明） |
| 普通视频 SPA 回归 | 受控点击推荐视频 `BV1GJ411x7h7 → BV1eS4y157Ey`：`timeOrigin` 不变（1797520901173.5）、URL 更新、工具箱根节点保持 1 个且 inline 挂载、标题/`bvid`/`aid`/`cid` 更新 | 通过 |
| 番剧页（`/bangumi/play/ep323085`） | 工具箱根节点 1 个、`data-bilix-placement="floating"`（360px 紧凑浮层）；标题「名侦探柯南（中配） · 云霄飞车杀人事件」、chips `BV1wi4y1b7rM / ep323085 / av540491915 / cid 184593713`；匿名清晰度 1080P/720P 禁用（需要登录后可用），480P/360P 可用；受控点击 `.bpx-player-ctrl-next` 后 URL 到 `ep323086`、`timeOrigin` 不变、根节点仍 1 个、标题/chips/cid 同步更新，`data-bilix-placement` 保持 floating | 通过 |
| 合集页（`/list/5294454?bvid=BV1fcmfzYEoR`） | URL 自动补 `oid`，工具箱根节点 1 个、floating；标题/chips 正确；受控点击播放器下一集后 URL 到 `bvid=BV11AyUz6E6h&oid=117682053584983`、`timeOrigin` 不变、根节点仍 1 个、标题/chips 同步更新 | 通过 |
| 稍后再看匿名页（`/list/watchlater`） | 无 `.bpx-player-container`，工具箱不挂载（roots=0），页面显示 -101 登录提示；无扩展报错 | 通过 |
| 扩展运行态断言 | `extension_assert`：`background-worker-booted`、`content-script-injected`、`console-errors-empty` 均 `pass`，`outcome=pass` | 通过 |
| 扩展错误日志 | 最终干净会话执行切片 + 普通视频 SPA + 番剧切集 + 合集切集后 `extension_logs_read --level error` 为 `matched=0` | 通过 |

## 已知限制与后续验证建议

- 无头 Chromium 无真实窗口保存流程：`chrome.downloads.download` 返回 `USER_CANCELED`，但 `fileSize=637152` 与纯数据切片产物一致，且 `blobReleased`/`activeBlobUrls=0` 已证明产物生成与回收；`showSaveFilePicker()` 的真实落盘路径需在有窗口的桌面 Chromium 中手工抽检。
- 部分 CDN 线路会 302 到 `*.yirujs.com` 等重定向域；已通过 DNR + host permissions 补齐 `Referer` 并验证默认首选线路可用。若后续出现新的第三方重定向域，需要按同样方式补充域名或由 failover 切到备用线路。
- 推荐视频/合集匿名态右侧卡片会出现 B 站登录 hover 提示层；自动化验收时使用受控选择器点击或关闭登录弹窗后操作，不影响真实用户交互。
- 建议本人用日常桌面登录账号手工抽检：1）番剧/影视大会员 1080P+/4K 清晰度与试看边界；2）简单模式超过阈值时「流式保存单文件（FSA）」真实落盘与取消后文件清理；3）Firefox 实机打开扩展确认简单模式/切片/弹幕按提示收起、命令回退可复制；4）手动切换多条 CDN 线路的切片下载与长视频进度/取消。
