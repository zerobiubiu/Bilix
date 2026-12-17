export const TOOLBOX_CSS = `
:host {
  all: initial;
  display: block;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.45;
  color: var(--bilix-text);
  -webkit-font-smoothing: antialiased;
}
:host([data-bilix-theme="light"]) {
  color-scheme: light;
  --bilix-bg: #ffffff;
  --bilix-surface: #f5f7fa;
  --bilix-surface-hover: #eaeef4;
  --bilix-border: #e3e7ed;
  --bilix-border-strong: #cbd2dc;
  --bilix-text: #18191c;
  --bilix-muted: #5f6670;
  --bilix-accent: #00aeec;
  --bilix-accent-ink: #006c94;
  --bilix-accent-soft: rgba(0, 174, 236, 0.11);
  --bilix-primary: #0079b0;
  --bilix-primary-hover: #006a9c;
  --bilix-danger: #bf3a3a;
  --bilix-danger-soft: rgba(191, 58, 58, 0.08);
  --bilix-success: #176f42;
  --bilix-success-soft: rgba(23, 111, 66, 0.09);
  --bilix-shadow: 0 2px 10px rgba(15, 23, 42, 0.06);
  --bilix-backdrop: rgba(15, 23, 42, 0.32);
  --bilix-skeleton-a: #f0f2f5;
  --bilix-skeleton-b: #e6eaf0;
}
:host([data-bilix-theme="dark"]) {
  color-scheme: dark;
  --bilix-bg: #18191c;
  --bilix-surface: #23252a;
  --bilix-surface-hover: #2d3037;
  --bilix-border: #353840;
  --bilix-border-strong: #4a4e58;
  --bilix-text: #f1f2f3;
  --bilix-muted: #a3a8b0;
  --bilix-accent: #00aeec;
  --bilix-accent-ink: #4cc7f2;
  --bilix-accent-soft: rgba(0, 174, 236, 0.16);
  --bilix-primary: #127fa8;
  --bilix-primary-hover: #0f6f95;
  --bilix-danger: #f07178;
  --bilix-danger-soft: rgba(240, 113, 120, 0.12);
  --bilix-success: #5bd08d;
  --bilix-success-soft: rgba(91, 208, 141, 0.12);
  --bilix-shadow: 0 2px 12px rgba(0, 0, 0, 0.32);
  --bilix-backdrop: rgba(0, 0, 0, 0.52);
  --bilix-skeleton-a: #22252a;
  --bilix-skeleton-b: #2c3037;
}
*, *::before, *::after { box-sizing: border-box; }
button, select, input { font: inherit; }
button { cursor: pointer; }
button:disabled { cursor: not-allowed; }
::selection { background: var(--bilix-accent-soft); }

.bilix-launcher {
  position: fixed;
  display: flex; align-items: center; justify-content: center;
  padding: 0; margin: 0;
  border-radius: 13px;
  border: none;
  background: transparent;
  color: #fff;
  cursor: grab;
  pointer-events: auto;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  box-shadow: none;
  transition: transform 0.14s ease, filter 0.14s ease;
  z-index: 2;
}
.bilix-launcher-logo {
  display: block;
  flex: 0 0 auto;
  width: 44px;
  height: 44px;
  pointer-events: none;
  user-select: none;
  -webkit-user-drag: none;
  filter: drop-shadow(0 6px 14px rgba(0, 0, 0, 0.32));
  transition: filter 0.14s ease;
}
.bilix-launcher:hover .bilix-launcher-logo {
  filter: brightness(1.05) drop-shadow(0 8px 16px rgba(0, 0, 0, 0.36));
}
.bilix-launcher:active,
.bilix-launcher.is-dragging {
  cursor: grabbing;
  transform: scale(0.96);
  transition: none;
}
.bilix-launcher.is-open {
  box-shadow: 0 0 0 2px var(--bilix-bg), 0 0 0 4px var(--bilix-accent), 0 8px 22px rgba(0, 0, 0, 0.28);
}
.bilix-launcher:focus-visible {
  outline: none;
  box-shadow: 0 0 0 2px var(--bilix-bg), 0 0 0 4px var(--bilix-accent), 0 8px 22px rgba(0, 0, 0, 0.28);
}

.bilix-panel {
  position: fixed;
  display: flex;
  flex-direction: column;
  min-width: 0;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  font-size: 13px;
  line-height: 1.45;
  background: var(--bilix-bg);
  color: var(--bilix-text);
  border: 1px solid var(--bilix-border);
  border-radius: 14px;
  box-shadow: 0 14px 38px rgba(0, 0, 0, 0.22), var(--bilix-shadow);
  overflow: hidden;
  pointer-events: auto;
  animation: bilix-panel-in 0.14s ease-out;
  z-index: 1;
}
:host([data-bilix-theme="dark"]) .bilix-panel {
  box-shadow: 0 16px 44px rgba(0, 0, 0, 0.5), var(--bilix-shadow);
}
.bilix-panel.is-hidden { display: none; }
.bilix-panel.is-dragging { animation: none; }
@keyframes bilix-panel-in {
  from { opacity: 0; transform: scale(0.985); }
  to { opacity: 1; transform: scale(1); }
}

.bilix-header {
  flex: 0 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 44px;
  padding: 8px 10px 8px 12px;
  background: var(--bilix-surface);
  border-bottom: 1px solid var(--bilix-border);
}
.bilix-header-actions { display: flex; align-items: center; gap: 2px; flex: 0 0 auto; }
.bilix-title-wrap { display: flex; align-items: center; gap: 8px; min-width: 0; }
.bilix-logo {
  display: block;
  flex: 0 0 auto;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.2));
  user-select: none;
  -webkit-user-drag: none;
}
.bilix-title { font-size: 14px; font-weight: 650; letter-spacing: 0.01em; white-space: nowrap; }

.bilix-icon-btn {
  display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 28px; padding: 0;
  border: 1px solid transparent; border-radius: 7px;
  background: transparent; color: var(--bilix-muted);
  transition: background-color 0.15s ease, color 0.15s ease;
}
.bilix-icon-btn:hover:not(:disabled) { background: var(--bilix-surface-hover); color: var(--bilix-text); }
.bilix-icon-btn:disabled { opacity: 0.55; }
.bilix-section-head .bilix-icon-btn { width: 24px; height: 24px; }

.bilix-icon-btn:focus-visible,
.bilix-action:focus-visible,
.bilix-btn:focus-visible,
.bilix-chip:focus-visible,
.bilix-cover-download:focus-visible,
.bilix-link-btn:focus-visible,
.bilix-select:focus-visible,
.bilix-seg-btn:focus-visible,
.bilix-quality-btn:focus-visible,
.bilix-input:focus-visible,
.bilix-range:focus-visible {
  outline: 2px solid var(--bilix-accent);
  outline-offset: 1px;
}

.bilix-body {
  flex: 1 1 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
  gap: 0;
  padding: 0 12px 4px;
  overflow-y: auto;
  overscroll-behavior: contain;
  scroll-behavior: smooth;
  scrollbar-width: thin;
  scrollbar-color: var(--bilix-border) transparent;
  container-type: inline-size;
}
.bilix-body > * { padding: 10px 0; }
.bilix-body > * + * { border-top: 1px solid var(--bilix-border); }
.bilix-body::-webkit-scrollbar { width: 8px; }
.bilix-body::-webkit-scrollbar-thumb { background: var(--bilix-border); border-radius: 999px; border: 2px solid var(--bilix-bg); }
.bilix-body::-webkit-scrollbar-track { background: transparent; }

.bilix-section { display: flex; flex-direction: column; gap: 8px; }
.bilix-section-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 26px; }
.bilix-section-title { font-size: 13px; font-weight: 600; color: var(--bilix-text); letter-spacing: 0; }

.bilix-quick-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 2px;
  padding: 3px;
  background: var(--bilix-surface);
  border: 1px solid var(--bilix-border);
  border-radius: 10px;
}
.bilix-action {
  display: flex; align-items: center; justify-content: center; gap: 5px;
  min-height: 32px; padding: 4px 3px;
  border: none; border-radius: 7px;
  background: transparent; color: var(--bilix-text);
  font-size: 12px; white-space: nowrap; min-width: 0;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.bilix-action svg { flex: 0 0 auto; color: var(--bilix-muted); transition: color 0.15s ease; }
.bilix-action span { overflow: hidden; text-overflow: ellipsis; }
.bilix-action:hover:not(:disabled) { background: var(--bilix-bg); color: var(--bilix-accent-ink); }
.bilix-action:hover:not(:disabled) svg { color: var(--bilix-accent-ink); }
.bilix-action.is-active { background: var(--bilix-accent-soft); color: var(--bilix-accent-ink); }
.bilix-action.is-active svg { color: var(--bilix-accent-ink); }
.bilix-action:disabled { opacity: 0.55; }

.bilix-video-info { display: flex; gap: 12px; align-items: flex-start; }
.bilix-cover-col { flex: 0 0 104px; display: flex; flex-direction: column; gap: 5px; }
.bilix-cover {
  width: 104px; aspect-ratio: 16 / 9; border-radius: 8px; overflow: hidden;
  background: var(--bilix-surface); border: 1px solid var(--bilix-border);
  display: flex; align-items: center; justify-content: center; color: var(--bilix-muted);
}
.bilix-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.bilix-cover-download {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px;
  min-height: 24px; padding: 2px 6px;
  border: 1px solid var(--bilix-border); border-radius: 6px;
  background: var(--bilix-bg); color: var(--bilix-muted);
  font-size: 11px;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.bilix-cover-download:hover:not(:disabled) {
  color: var(--bilix-accent-ink); border-color: var(--bilix-accent); background: var(--bilix-surface);
}
.bilix-cover-download:disabled { opacity: 0.55; }
.bilix-info-main { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 6px; }
.bilix-video-title {
  font-size: 13px; font-weight: 600; line-height: 1.38; color: var(--bilix-text);
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
}
.bilix-chip-row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.bilix-chip {
  display: inline-flex; align-items: center; gap: 3px;
  max-width: 100%; min-height: 22px; padding: 2px 5px;
  border: 1px solid var(--bilix-border); border-radius: 5px;
  background: var(--bilix-surface); color: var(--bilix-text);
  font-family: "Cascadia Mono", Consolas, "SFMono-Regular", monospace; font-size: 10.5px; line-height: 1.2;
  transition: border-color 0.15s ease, color 0.15s ease;
}
.bilix-chip svg { flex: 0 0 auto; color: var(--bilix-muted); }
.bilix-chip:hover:not(:disabled) { border-color: var(--bilix-accent); color: var(--bilix-accent-ink); }
.bilix-chip:hover:not(:disabled) svg { color: var(--bilix-accent-ink); }
.bilix-chip span { overflow: hidden; text-overflow: ellipsis; max-width: 160px; white-space: nowrap; }

.bilix-info-skeleton { display: flex; gap: 12px; align-items: flex-start; }
.bilix-skeleton-cover {
  width: 104px; height: 58.5px; border-radius: 8px; flex: 0 0 auto;
  background: linear-gradient(90deg, var(--bilix-skeleton-a), var(--bilix-skeleton-b), var(--bilix-skeleton-a));
  background-size: 200% 100%;
  animation: bilix-shimmer 1.4s ease-in-out infinite;
}
.bilix-skeleton-lines { flex: 1 1 auto; display: flex; flex-direction: column; gap: 7px; padding-top: 1px; }
.bilix-skeleton-line {
  height: 10px; border-radius: 4px;
  background: linear-gradient(90deg, var(--bilix-skeleton-a), var(--bilix-skeleton-b), var(--bilix-skeleton-a));
  background-size: 200% 100%;
  animation: bilix-shimmer 1.4s ease-in-out infinite;
}
.bilix-skeleton-line.is-wide { width: 92%; }
.bilix-skeleton-line.is-short { width: 58%; }
@keyframes bilix-shimmer { from { background-position: 200% 0; } to { background-position: -200% 0; } }

.bilix-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 5px;
  min-height: 30px; padding: 4px 10px;
  border: 1px solid var(--bilix-border); border-radius: 7px;
  background: var(--bilix-bg); color: var(--bilix-text);
  font-size: 12px; font-weight: 500; white-space: nowrap;
  transition: background-color 0.15s ease, border-color 0.15s ease, color 0.15s ease;
}
.bilix-btn:hover:not(:disabled) { background: var(--bilix-surface-hover); }
.bilix-btn.is-primary { background: var(--bilix-primary); border-color: var(--bilix-primary); color: #fff; font-weight: 600; }
.bilix-btn.is-primary:hover:not(:disabled) { background: var(--bilix-primary-hover); border-color: var(--bilix-primary-hover); }
.bilix-btn.is-small { min-height: 25px; padding: 2px 7px; font-size: 11px; border-radius: 6px; }
.bilix-btn:disabled, .bilix-action:disabled { opacity: 0.55; cursor: not-allowed; }

.bilix-link-btn {
  display: inline-flex; align-items: center; gap: 5px;
  border: none; background: transparent; color: var(--bilix-muted);
  padding: 4px 6px; border-radius: 6px; font-size: 12px;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.bilix-link-btn:hover { background: var(--bilix-surface-hover); color: var(--bilix-text); }
.bilix-link-btn.bilix-inline-btn { display: inline; padding: 0 3px; font-size: inherit; color: var(--bilix-accent-ink); }
.bilix-link-btn.bilix-inline-btn:hover { background: transparent; color: var(--bilix-accent-ink); text-decoration: underline; }

.bilix-segmented {
  display: inline-flex; align-items: center; padding: 2px;
  border: 1px solid var(--bilix-border); border-radius: 8px; background: var(--bilix-surface);
}
.bilix-seg-btn {
  min-height: 24px; padding: 2px 9px; border: none; border-radius: 6px;
  background: transparent; color: var(--bilix-muted); font-size: 11.5px;
  transition: background-color 0.15s ease, color 0.15s ease;
}
.bilix-seg-btn:hover:not(:disabled):not(.is-active) { color: var(--bilix-text); }
.bilix-seg-btn.is-active {
  background: var(--bilix-bg); color: var(--bilix-text); font-weight: 600;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.1);
}
.bilix-seg-btn:disabled { opacity: 0.55; }

.bilix-select, .bilix-input {
  min-height: 30px; border: 1px solid var(--bilix-border); border-radius: 7px;
  background: var(--bilix-surface); color: var(--bilix-text); font-size: 12px;
  padding: 4px 8px;
  transition: border-color 0.15s ease, box-shadow 0.15s ease;
}
.bilix-select { min-width: 0; max-width: 100%; }
.bilix-select:hover:not(:disabled), .bilix-input:hover:not(:disabled) { border-color: var(--bilix-border-strong); }
.bilix-select:disabled, .bilix-input:disabled { opacity: 0.55; }
.bilix-input { flex: 1 1 140px; min-width: 0; }
.bilix-input::placeholder { color: var(--bilix-muted); opacity: 0.85; }
.bilix-field { display: flex; flex-direction: column; gap: 5px; min-width: 0; }
.bilix-field-label { font-size: 11px; color: var(--bilix-muted); font-weight: 500; line-height: 1.4; }
.bilix-field-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
.bilix-field .bilix-select, .bilix-field .bilix-input { width: 100%; }
.bilix-hint { font-size: 11px; color: var(--bilix-muted); line-height: 1.45; }
.bilix-note { font-size: 11.5px; color: var(--bilix-muted); line-height: 1.5; }
.bilix-note.is-error { color: var(--bilix-danger); }
.bilix-note.is-success { color: var(--bilix-success); }
.bilix-inline-hint {
  display: flex; align-items: flex-start; gap: 5px;
  font-size: 11.5px; color: var(--bilix-muted); line-height: 1.45;
}
.bilix-inline-hint svg { flex: 0 0 auto; margin-top: 2px; color: var(--bilix-muted); }

.bilix-status { display: inline-flex; align-items: center; gap: 6px; min-height: 20px; font-size: 11.5px; color: var(--bilix-muted); }
.bilix-spinner {
  width: 11px; height: 11px; border: 2px solid var(--bilix-border); border-top-color: var(--bilix-accent);
  border-radius: 50%; animation: bilix-spin 0.8s linear infinite;
}
@keyframes bilix-spin { to { transform: rotate(360deg); } }

.bilix-download-pane { display: flex; flex-direction: column; gap: 8px; }
.bilix-batch-block {
  display: flex; flex-direction: column; gap: 7px; padding: 10px;
  border: 1px solid var(--bilix-border); border-radius: 10px; background: var(--bilix-surface);
}
.bilix-batch-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.bilix-batch-title-wrap { display: flex; align-items: center; gap: 6px; min-width: 0; }
.bilix-batch-kind {
  flex: 0 0 auto; padding: 1px 5px; border-radius: 4px;
  background: var(--bilix-accent-soft); color: var(--bilix-accent-ink);
  font-size: 10px; font-weight: 600; line-height: 1.5;
}
.bilix-batch-count { font-size: 10.5px; color: var(--bilix-muted); white-space: nowrap; }
.bilix-batch-source {
  font-size: 12px; font-weight: 600; color: var(--bilix-text);
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.bilix-batch-controls { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }
.bilix-batch-control { display: flex; flex-direction: column; gap: 3px; min-width: 0; font-size: 10.5px; color: var(--bilix-muted); }
.bilix-batch-select { width: 100%; min-width: 0; height: 30px; padding: 3px 6px; font-size: 11.5px; }
.bilix-batch-preview {
  font-size: 10.5px; color: var(--bilix-muted); line-height: 1.4;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  font-family: "Cascadia Mono", Consolas, monospace;
}
.bilix-batch-toolbar { display: flex; align-items: center; justify-content: space-between; gap: 6px; flex-wrap: wrap; }
.bilix-batch-toolbar-actions { display: flex; flex-wrap: wrap; gap: 4px; }
.bilix-batch-selected { font-size: 10.5px; color: var(--bilix-muted); white-space: nowrap; }
.bilix-batch-list {
  display: flex; flex-direction: column; max-height: 168px; overflow-y: auto;
  border: 1px solid var(--bilix-border); border-radius: 8px; background: var(--bilix-bg);
  scrollbar-width: thin; scrollbar-color: var(--bilix-border) transparent;
}
.bilix-batch-list::-webkit-scrollbar { width: 7px; }
.bilix-batch-list::-webkit-scrollbar-thumb { background: var(--bilix-border); border-radius: 999px; }
.bilix-batch-item {
  display: grid; grid-template-columns: auto auto minmax(0, 1fr) auto auto;
  align-items: center; gap: 6px; padding: 5px 7px;
  font-size: 11.5px; cursor: pointer; border-bottom: 1px solid var(--bilix-border);
}
.bilix-batch-item:last-child { border-bottom: none; }
.bilix-batch-item:hover { background: var(--bilix-surface); }
.bilix-batch-item.is-selected { background: var(--bilix-accent-soft); }
.bilix-batch-item.is-running { background: var(--bilix-surface); }
.bilix-batch-item.is-error .bilix-batch-item-title { color: var(--bilix-danger); }
.bilix-batch-item input { width: 14px; height: 14px; margin: 0; flex: 0 0 auto; accent-color: var(--bilix-accent); }
.bilix-batch-index {
  min-width: 18px; text-align: right; font-size: 10px; color: var(--bilix-muted);
  font-family: "Cascadia Mono", Consolas, monospace; font-variant-numeric: tabular-nums;
}
.bilix-batch-item-main { min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.bilix-batch-item-title { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; line-height: 1.35; }
.bilix-batch-item-error { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 10px; color: var(--bilix-danger); }
.bilix-batch-duration {
  font-size: 10px; color: var(--bilix-muted); white-space: nowrap;
  font-family: "Cascadia Mono", Consolas, monospace; font-variant-numeric: tabular-nums;
}
.bilix-batch-status { font-size: 10px; color: var(--bilix-muted); white-space: nowrap; }
.bilix-batch-status.is-done { color: var(--bilix-success); }
.bilix-batch-status.is-error { color: var(--bilix-danger); }
.bilix-batch-block .bilix-progress-block { background: var(--bilix-bg); }
.bilix-quality-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(100px, 1fr)); gap: 6px; }
.bilix-quality-btn {
  display: inline-flex; align-items: center; justify-content: center; gap: 4px; flex-wrap: wrap;
  min-height: 34px; padding: 5px 8px;
  border: 1px solid var(--bilix-border); border-radius: 8px;
  background: var(--bilix-surface); color: var(--bilix-text); font-size: 12px;
  transition: border-color 0.15s ease, background-color 0.15s ease, color 0.15s ease;
}
.bilix-quality-btn > span:first-child { font-weight: 600; font-variant-numeric: tabular-nums; }
.bilix-quality-btn:hover:not(:disabled) { border-color: var(--bilix-accent); color: var(--bilix-accent-ink); background: var(--bilix-bg); }
.bilix-quality-btn:disabled { opacity: 0.55; }
.bilix-quality-badge {
  font-size: 9.5px; line-height: 1; padding: 2px 4px; border-radius: 4px; font-weight: 600;
  background: var(--bilix-accent-soft); color: var(--bilix-accent-ink);
}

.bilix-form-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
.bilix-field.is-wide { grid-column: 1 / -1; }
.bilix-download-row { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }

.bilix-slice-block {
  display: flex; flex-direction: column; gap: 8px; padding: 10px;
  border: 1px solid var(--bilix-border); border-radius: 10px; background: var(--bilix-surface);
}
.bilix-slice-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.bilix-slice-title { font-size: 12px; font-weight: 600; color: var(--bilix-text); }
.bilix-slice-meta { font-size: 10.5px; color: var(--bilix-muted); font-family: "Cascadia Mono", Consolas, monospace; }
.bilix-slice-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(156px, 1fr)); gap: 8px; }
.bilix-time-input-wrap { display: flex; align-items: center; gap: 4px; }
.bilix-time-input-wrap .bilix-input { flex: 1 1 auto; min-width: 0; width: auto; }
.bilix-slice-block .bilix-input { background: var(--bilix-bg); }

.bilix-progress-block {
  display: flex; flex-direction: column; gap: 7px; padding: 10px;
  border: 1px solid var(--bilix-border); border-radius: 10px; background: var(--bilix-surface);
}
.bilix-progress-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; font-size: 11.5px; }
.bilix-progress-phase { display: inline-flex; align-items: center; gap: 5px; color: var(--bilix-text); font-weight: 600; }
.bilix-progress-meta {
  color: var(--bilix-muted); font-size: 10.5px; font-family: "Cascadia Mono", Consolas, monospace;
  white-space: nowrap; font-variant-numeric: tabular-nums;
}
.bilix-progress { height: 5px; border-radius: 999px; background: var(--bilix-border); overflow: hidden; }
.bilix-progress-fill {
  height: 100%; border-radius: 999px;
  background: linear-gradient(90deg, var(--bilix-accent), var(--bilix-primary));
  transition: width 0.15s ease;
}
.bilix-progress-actions { display: flex; justify-content: flex-end; }

.bilix-error-box {
  display: flex; flex-direction: column; gap: 7px; padding: 9px 10px;
  border: 1px solid rgba(191, 58, 58, 0.3); border-radius: 9px;
  background: var(--bilix-danger-soft);
}
:host([data-bilix-theme="dark"]) .bilix-error-box { border-color: rgba(240, 113, 120, 0.35); }
.bilix-error-text { font-size: 11.5px; line-height: 1.5; color: var(--bilix-danger); word-break: break-word; }
.bilix-error-actions { display: flex; flex-wrap: wrap; gap: 6px; }

.bilix-subtitle-controls {
  display: grid; grid-template-columns: minmax(0, 1fr) 74px auto; gap: 6px; align-items: center;
}
.bilix-subtitle-controls .bilix-select { width: 100%; min-width: 0; }
.bilix-subtitle-format { padding-left: 6px; padding-right: 4px; }
.bilix-subtitle-download { min-height: 30px; padding: 4px 9px; }

.bilix-footer {
  flex: 0 0 auto;
  display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 6px 12px; border-top: 1px solid var(--bilix-border);
  background: var(--bilix-surface);
}
.bilix-footer-left { display: flex; align-items: center; gap: 4px; }
.bilix-footer .bilix-link-btn { padding: 3px 5px; font-size: 11.5px; }
.bilix-version {
  font-size: 10.5px; color: var(--bilix-muted);
  font-family: "Cascadia Mono", Consolas, monospace; font-variant-numeric: tabular-nums;
}

.bilix-toast {
  position: fixed; left: 50%; bottom: 24px; transform: translateX(-50%);
  z-index: 2147483002; max-width: min(420px, calc(100vw - 32px));
  padding: 8px 14px; border-radius: 8px;
  background: #1f2126; color: #fff; font-size: 12px; line-height: 1.45;
  box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
  border: 1px solid rgba(255, 255, 255, 0.1);
  pointer-events: none;
}
.bilix-toast.is-error { border-color: var(--bilix-danger); }

.bilix-modal-backdrop {
  position: fixed; inset: 0; z-index: 2147483001;
  display: flex; align-items: center; justify-content: center; padding: 16px;
  background: var(--bilix-backdrop);
  pointer-events: auto;
}
.bilix-modal {
  width: min(360px, 100%); max-height: min(620px, calc(100vh - 32px)); overflow: auto;
  background: var(--bilix-bg); color: var(--bilix-text);
  border: 1px solid var(--bilix-border); border-radius: 14px;
  box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
}
.bilix-modal-header {
  display: flex; align-items: center; justify-content: space-between;
  padding: 9px 10px 9px 14px; border-bottom: 1px solid var(--bilix-border);
  background: var(--bilix-surface);
}
.bilix-modal-title { font-size: 13.5px; font-weight: 650; }
.bilix-modal-body { display: flex; flex-direction: column; gap: 11px; padding: 12px 14px 14px; }
.bilix-checkbox-field { display: flex; align-items: center; gap: 8px; font-size: 12.5px; color: var(--bilix-text); cursor: pointer; }
.bilix-checkbox-field input { width: 15px; height: 15px; accent-color: var(--bilix-accent); cursor: pointer; flex: 0 0 auto; }
.bilix-range { width: 100%; accent-color: var(--bilix-accent); }

@container (max-width: 330px) {
  .bilix-quick-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .bilix-form-grid { grid-template-columns: 1fr; }
  .bilix-field.is-wide { grid-column: auto; }
  .bilix-subtitle-controls { grid-template-columns: minmax(0, 1fr) 74px; }
  .bilix-subtitle-download { grid-column: 1 / -1; }
  .bilix-batch-controls { grid-template-columns: 1fr; }
}

@media (prefers-reduced-motion: reduce) {
  .bilix-panel,
  .bilix-launcher,
  .bilix-launcher-logo,
  .bilix-action,
  .bilix-btn,
  .bilix-spinner,
  .bilix-skeleton-cover,
  .bilix-skeleton-line {
    animation: none !important;
    transition: none !important;
  }
}
`

export const LISTENING_CSS = `
:host {
  all: initial;
  display: block;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
  -webkit-font-smoothing: antialiased;
}
.bilix-listening {
  position: absolute; inset: 0; overflow: hidden;
  display: flex; align-items: center; justify-content: center;
  background: #0f1013; color: #f4f5f7;
  pointer-events: none;
  user-select: none;
}
.bilix-listening-bg {
  position: absolute; inset: -24px;
  background-position: center; background-size: cover;
  filter: blur(22px) brightness(0.35) saturate(1.1);
  transform: scale(1.08);
}
.bilix-listening-gradient {
  position: absolute; inset: 0;
  background: radial-gradient(circle at 50% 40%, rgba(0, 0, 0, 0.12), rgba(0, 0, 0, 0.55));
}
.bilix-listening-content {
  position: relative; z-index: 1;
  display: flex; flex-direction: column; align-items: center; gap: 12px;
  padding: 20px; max-width: 82%; text-align: center;
}
.bilix-listening-cover {
  width: 132px; height: 132px; border-radius: 12px; overflow: hidden;
  border: 1px solid rgba(255, 255, 255, 0.16);
  box-shadow: 0 12px 32px rgba(0, 0, 0, 0.4);
  background: rgba(255, 255, 255, 0.06);
  display: flex; align-items: center; justify-content: center;
}
.bilix-listening-cover img { width: 100%; height: 100%; object-fit: cover; display: block; }
.bilix-listening-title {
  margin: 0; font-size: 15px; font-weight: 600; line-height: 1.4;
  display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden;
  text-shadow: 0 1px 4px rgba(0, 0, 0, 0.5);
}
.bilix-listening-caption {
  display: inline-flex; align-items: center; gap: 6px;
  font-size: 12px; color: rgba(255, 255, 255, 0.72);
}
.bilix-listening-dot {
  width: 6px; height: 6px; border-radius: 50%; background: #00aeec;
  box-shadow: 0 0 0 3px rgba(0, 174, 236, 0.2);
}
.bilix-listening-exit {
  pointer-events: auto;
  display: inline-flex; align-items: center; justify-content: center; gap: 6px;
  min-height: 32px; padding: 6px 14px;
  border: 1px solid rgba(255, 255, 255, 0.24); border-radius: 8px;
  background: rgba(0, 0, 0, 0.42); color: #fff; font-size: 12px; cursor: pointer;
}
.bilix-listening-exit:hover { background: rgba(0, 174, 236, 0.28); border-color: rgba(0, 174, 236, 0.7); }
.bilix-listening-exit:focus-visible { outline: 2px solid #00aeec; outline-offset: 2px; }
`
