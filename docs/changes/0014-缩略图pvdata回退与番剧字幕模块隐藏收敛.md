# 缩略图 pvdata 回退与番剧字幕模块隐藏收敛

> 状态：已执行（2026-12-18）
> 影响范围：`src/features/player-bar/storyboard.ts`、`src/features/player-bar/PlayerOverlay.tsx`、`src/features/player-bar/playerStyles.ts`、`tests/playerStoryboard.test.ts`
> 前置：`0013-播放器底栏模块融合与时间线缩略图预览.md`

## 背景

代码审查指出两项边界：`/x/player/videoshot` 的 `index` 偶发为空时需回退解析二进制 `pvdata`（大端 uint16 时间点）；番剧页字幕按钮可能带 `.bpx-player-ctrl-subtitle-ogv` 标记，隐藏原生字幕模块时需覆盖其父级。原生倍速/字幕隐藏后倍速表 ResizeObserver 重居中与其余原生模块弹层保留已在前轮运行态验证。

## 改动

- `storyboard.ts`：
  - `VideoStoryboard` 增加 `pvdataUrl`；`parseVideoShotResponse` 在 `index` 为空但存在 `pvdata` 时返回可回退对象；新增 `parsePvDataIndex(ArrayBuffer)` 解析大端 uint16 时间点序列。
- `PlayerOverlay.tsx`：当 `index` 为空且有 `pvdataUrl` 时，以 `fetch(..., { credentials:'omit', signal })` 拉取二进制并回填 `index`；失败/无图仍静默降级为时间提示；首张雪碧图仍预加载。
- `playerStyles.ts`：空值隐藏列表补充 `.bpx-player-ctrl-subtitle-ogv` 以及 `.bpx-player-control-bottom-right > :has(.bpx-player-ctrl-subtitle-ogv)` 父级选择器（保留其余模块）。
- `tests/playerStoryboard.test.ts`：补充 `pvdata` URL 解析、大端 uint16 解码断言，并修正非法响应用例。

## 验证记录

- 环境：Windows 10.0.26300，Bun 1.4.5，Extension.js 4.5.0，Node v26.15.1。
- 实测：`GET https://i0.hdslb.com/bfs/videoshot/137649199.bin` 返回 66 字节、`Access-Control-Allow-Origin: *`，与接口 `index` 序列一致。
- `bun run typecheck`：退出码 0。
- `bun test`：48 pass / 0 fail / 335 expect() calls。
- `bun run build`：成功，`dist/chromium` 677.8 KB。
- `bun run build:chrome`：成功，`dist/chrome` 677.8 KB。
- `bun run build:firefox`：成功，`dist/firefox` 677.6 KB。
- 已知限制：`pvdata` 回退仅由单测与真实响应头验证，未单独构造 `index` 为空的线上视频样本做端到端复测；其他原有预览与底栏交互保持 `0013` 的实机验证结果。
