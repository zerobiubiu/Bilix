# 工具箱 Logo SVG 重绘

> 状态：已执行（2026-12-18）
> 影响范围：`src/ui/BilixLogo.tsx`、`src/ui/styles.ts`、`src/features/toolbox/ToolboxApp.tsx`
> 业务功能：未改动快捷操作、视频信息、视频下载/切片/流式 remux、字幕、弹幕、网页全屏评论区与底栏播放控制。

## 背景

面板头部旧 Logo 仅为 CSS 渐变小竖条，悬浮图标则使用内联手绘 `B` 路径；两处视觉不统一，且非完整矢量标识。本轮统一改为同一份 SVG 品牌图形，覆盖面板头部与页面悬浮图标显示样式。

## 方案

- 新增 `BilixLogo` 组件（`viewBox="0 0 48 48"`）：
  - 圆角渐变底板（`rect`，渐变 stop 绑定 `--bilix-accent` / `--bilix-accent-strong`，自动跟随浅色/深色主题）；
  - 白色镂空 `B` 字母路径，下部镂空为播放三角（`fill-rule="evenodd"`），形成 Bilix 识别标识；
  - 渐变 `id` 基于 React `useId()` 清理后生成，同一 Shadow DOM 内多处渲染不冲突。
- 悬浮图标：44×44 按钮背景改为透明，由 `BilixLogo` SVG 自身绘制圆角渐变底与描边；保留原有拖拽、hover/focus 环、阴影与缩放交互。
- 面板头部：22×22 同一 SVG，移除旧 `.bilix-logo` 渐变竖条 CSS。

## 实施改动文件

| 文件 | 改动 |
| --- | --- |
| `src/ui/BilixLogo.tsx` | 新增统一 SVG Logo 组件 |
| `src/features/toolbox/ToolboxApp.tsx` | 悬浮图标与面板头部替换为 `BilixLogo` |
| `src/ui/styles.ts` | 调整悬浮按钮与头部 Logo 样式，移除旧竖条/手绘图标样式 |

## 执行验证记录

- 执行环境：Windows 10.0.26300，Bun 1.4.5，Extension.js 4.5.0，Node v26.15.0。
- `bun run typecheck`：退出码 0。
- `bun test`：48 pass / 0 fail / 381 expect() calls。
- `bun run build`：成功，`dist/chromium` 709.9 KB。
- `bun run build:firefox`：成功，`dist/firefox` 709.7 KB。
- 真实页面（Chromium 159 无头，`https://www.bilibili.com/video/BV1GJ411x7h7`）：
  - 悬浮图标渲染 `svg`（`viewBox=0 0 48 48`），渐变 `id=bilix-logo-gradient-r0`，stop 计算色为 `rgb(0, 174, 236)` / `rgb(0, 153, 212)`，按钮 44×44、背景透明、保留阴影。
  - 点击展开面板后头部 `svg` 为 22×22，渐变 `id=bilix-logo-gradient-r1`（与悬浮图标不冲突），stop 计算色一致，标题为 `Bilix 工具箱`，悬浮图标 SVG 仍仅 1 个。
  - 实机截图确认头部与悬浮图标显示为同一圆角渐变底 + 白色 B/播放三角标识，面板正常展开。
- 已知限制：本轮仅重绘页面内面板头部与悬浮图标；manifest 工具栏 PNG 图标未在本轮替换。
