/**
 * 页面级样式：只作用于挂载后的 Bilix 播放器底栏，用于把 B 站原生控制区
 * 重排进独立黑底区域，同时保留原生按钮与弹层功能。
 */
export const PLAYER_BAR_PAGE_CSS = `
[data-bilix-player-bar] {
  --bilix-uosc-scale: 1;
  box-sizing: border-box !important;
  flex: 0 0 auto !important;
  width: 100% !important;
  height: calc(71px * var(--bilix-uosc-scale)) !important;
  min-height: calc(71px * var(--bilix-uosc-scale)) !important;
  background: #000 !important;
  position: relative !important;
  display: block !important;
  overflow: visible !important;
  z-index: 30 !important;
  user-select: none !important;
  -webkit-user-select: none !important;
}
.bpx-player-container[data-screen="full"] [data-bilix-player-bar] {
  --bilix-uosc-scale: 1.3;
}
[data-bilix-player-bar] .bpx-player-control-wrap,
[data-bilix-player-bar] .bpx-player-control-entity {
  position: relative !important;
  inset: auto !important;
  width: 100% !important;
  height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  opacity: 1 !important;
  visibility: visible !important;
  transform: none !important;
  display: block !important;
  pointer-events: auto !important;
  z-index: 1 !important;
  overflow: visible !important;
}
[data-bilix-player-bar] .bpx-player-control-entity {
  position: static !important;
}
[data-bilix-player-bar] .bpx-player-control-mask,
[data-bilix-player-bar] .bpx-player-control-top,
[data-bilix-player-bar] .bpx-player-shadow-progress-area,
[data-bilix-player-bar] .bpx-player-pbp,
[data-bilix-player-bar] .bpx-player-control-bottom-center,
[data-bilix-player-bar] .bpx-player-ctrl-time,
[data-bilix-player-bar] .bpx-player-ctrl-playbackrate,
[data-bilix-player-bar] .bpx-player-ctrl-subtitle,
[data-bilix-player-bar] .bpx-player-ctrl-subtitle-ogv,
[data-bilix-player-bar] .bpx-player-control-bottom-right > :has(.bpx-player-ctrl-subtitle-ogv) {
  display: none !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom {
  position: absolute !important;
  top: 0 !important;
  left: 0 !important;
  right: 0 !important;
  height: calc(32px * var(--bilix-uosc-scale)) !important;
  margin: 0 !important;
  padding: 0 calc(8px * var(--bilix-uosc-scale)) !important;
  display: flex !important;
  align-items: center !important;
  justify-content: space-between !important;
  opacity: 1 !important;
  visibility: visible !important;
  transform: none !important;
  pointer-events: auto !important;
  background: transparent !important;
  z-index: 1 !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom-left,
[data-bilix-player-bar] .bpx-player-control-bottom-right {
  display: flex !important;
  align-items: center !important;
  gap: calc(2px * var(--bilix-uosc-scale)) !important;
  height: 100% !important;
  margin: 0 !important;
  padding: 0 !important;
  opacity: 1 !important;
  visibility: visible !important;
  transform: none !important;
  pointer-events: auto !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom-left {
  flex: 0 0 auto !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom-right {
  flex: 0 0 auto !important;
  margin-left: auto !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom-left .bpx-player-ctrl-btn,
[data-bilix-player-bar] .bpx-player-control-bottom-right .bpx-player-ctrl-btn {
  height: calc(32px * var(--bilix-uosc-scale)) !important;
  border-radius: calc(6px * var(--bilix-uosc-scale)) !important;
  transition: background-color 0.15s ease, opacity 0.15s ease !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom-left .bpx-player-ctrl-btn:hover,
[data-bilix-player-bar] .bpx-player-control-bottom-right .bpx-player-ctrl-btn:hover {
  background-color: rgba(255, 255, 255, 0.12) !important;
}
[data-bilix-player-bar] .bpx-player-control-bottom-left .bpx-player-ctrl-time {
  display: none !important;
}
`;

/**
 * Shadow DOM 内样式：uosc 风格时间线、时间文字与居中倍速表。
 * 尺寸比例来自用户的 uosc.conf：timeline_size=30、timeline_line_width=2、
 * controls_size=32、controls_margin=8、scale=1、scale_fullscreen=1.3。
 */
export const PLAYER_OVERLAY_CSS = `
:host {
  all: initial;
}
.bilix-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  color: #fff;
  font-family: "Maple Mono NF CN", "Cascadia Mono", Consolas, monospace;
  --scale: var(--bilix-uosc-scale, 1);
  -webkit-font-smoothing: antialiased;
  user-select: none;
  -webkit-user-select: none;
}
.bilix-overlay *,
.bilix-overlay *::before,
.bilix-overlay *::after {
  box-sizing: border-box;
}
.bilix-timeline {
  position: absolute;
  left: 0;
  right: 0;
  top: calc(40px * var(--scale));
  bottom: 0;
  height: calc(31px * var(--scale));
  background: rgba(0, 0, 0, 0.9);
  pointer-events: auto;
  cursor: pointer;
  touch-action: none;
  overflow: visible;
}
.bilix-timeline-border {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
  height: calc(1px * var(--scale));
  background: rgba(0, 0, 0, 0.9);
  pointer-events: none;
}
.bilix-timeline-progress {
  position: absolute;
  top: calc(1px * var(--scale));
  bottom: 0;
  width: calc(2px * var(--scale));
  background: #fff;
  pointer-events: none;
  will-change: left, transform;
}
.bilix-time {
  position: absolute;
  top: 50%;
  transform: translateY(-50%);
  font-size: calc(18px * var(--scale));
  line-height: 1;
  color: #fff;
  text-shadow: 0 0 2px #000, 1px 0 0 #000, -1px 0 0 #000, 0 1px 0 #000, 0 -1px 0 #000;
  pointer-events: none;
  white-space: nowrap;
}
.bilix-time-current {
  left: calc(6px * var(--scale));
}
.bilix-time-remaining {
  right: calc(6px * var(--scale));
}
.bilix-preview {
  position: absolute;
  bottom: calc(100% + 44px * var(--scale));
  transform: translateX(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: calc(4px * var(--scale));
  pointer-events: none;
  z-index: 4;
}
.bilix-preview-frame {
  width: calc(160px * var(--scale));
  background-color: #000;
  background-repeat: no-repeat;
  border: 1px solid rgba(255, 255, 255, 0.18);
  border-radius: calc(6px * var(--scale));
  box-shadow: 0 6px 20px rgba(0, 0, 0, 0.45);
}
.bilix-preview-time {
  padding: calc(2px * var(--scale)) calc(7px * var(--scale));
  border-radius: calc(4px * var(--scale));
  background: rgba(0, 0, 0, 0.85);
  border: 1px solid rgba(255, 255, 255, 0.16);
  color: #fff;
  font-size: calc(13px * var(--scale));
  line-height: 1.2;
  white-space: nowrap;
}
.bilix-speed {
  position: absolute;
  top: 0;
  height: calc(32px * var(--scale));
  transform: translateX(-50%);
  pointer-events: auto;
  cursor: ew-resize;
  touch-action: none;
  z-index: 3;
}
.bilix-speed svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: hidden;
}
`; 
