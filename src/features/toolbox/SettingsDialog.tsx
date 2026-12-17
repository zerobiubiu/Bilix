import { useEffect } from 'react'
import type { SubtitleFormat } from '../../core/api/subtitleFormat'
import {
  COMMENTS_WIDTH_MAX,
  COMMENTS_WIDTH_MIN,
  DOWNLOAD_THRESHOLD_DEFAULT_MB,
  DOWNLOAD_THRESHOLD_MAX_MB,
  DOWNLOAD_THRESHOLD_MIN_MB,
  type BilixSettings,
  type DownloadNamingMode,
  type ThemePreference,
} from '../../core/storage/settings'
import { Icon } from '../../ui/icons'

interface SettingsDialogProps {
  settings: BilixSettings
  version: string
  onChange: (patch: Partial<BilixSettings>) => void
  onClose: () => void
}

function parseTheme(value: string): ThemePreference | null {
  return value === 'auto' || value === 'light' || value === 'dark' ? value : null
}

function parseFormat(value: string): SubtitleFormat | null {
  return value === 'SRT' || value === 'VTT' || value === 'TXT' || value === 'JSON'
    ? value
    : null
}

function parseNamingMode(value: string): DownloadNamingMode | null {
  return value === 'video' || value === 'collection' ? value : null
}

export function SettingsDialog({
  settings,
  version,
  onChange,
  onClose,
}: SettingsDialogProps) {
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      onClose()
    }
    window.addEventListener('keydown', handleKeyDown, { capture: true })
    return () => {
      window.removeEventListener('keydown', handleKeyDown, { capture: true })
    }
  }, [onClose])

  return (
    <div
      className="bilix-modal-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
    >
      <div className="bilix-modal" role="dialog" aria-modal="true" aria-label="Bilix 工具箱设置">
        <div className="bilix-modal-header">
          <span className="bilix-modal-title">设置</span>
          <button
            type="button"
            className="bilix-icon-btn"
            onClick={onClose}
            aria-label="关闭设置"
            title="关闭"
          >
            <Icon name="close" />
          </button>
        </div>
        <div className="bilix-modal-body">
          <label className="bilix-field">
            <span className="bilix-field-label">外观主题</span>
            <select
              className="bilix-select"
              value={settings.theme}
              onChange={(event) => {
                const theme = parseTheme(event.target.value)
                if (theme) onChange({ theme })
              }}
              aria-label="外观主题"
            >
              <option value="auto">跟随 B 站深色模式</option>
              <option value="light">浅色</option>
              <option value="dark">深色</option>
            </select>
            <span className="bilix-hint">默认读取 B 站页面的 bili_dark 主题状态。</span>
          </label>

          <div className="bilix-field">
            <span className="bilix-field-label">悬浮图标位置</span>
            <div className="bilix-field-row">
              <span className="bilix-hint">拖动页面上的 Bilix 图标可调整位置，位置会自动保存。</span>
              <button
                type="button"
                className="bilix-btn is-small"
                onClick={() => onChange({ launcherPosition: null })}
                aria-label="重置悬浮图标位置"
              >
                重置位置
              </button>
            </div>
          </div>

          <label className="bilix-field">
            <span className="bilix-field-label">字幕默认格式</span>
            <select
              className="bilix-select"
              value={settings.subtitleFormat}
              onChange={(event) => {
                const format = parseFormat(event.target.value)
                if (format) onChange({ subtitleFormat: format })
              }}
              aria-label="字幕默认格式"
            >
              <option value="SRT">SRT</option>
              <option value="VTT">VTT</option>
              <option value="TXT">TXT</option>
              <option value="JSON">JSON</option>
            </select>
          </label>

          <label className="bilix-checkbox-field">
            <input
              type="checkbox"
              checked={settings.filterPcdn}
              onChange={(event) => onChange({ filterPcdn: event.target.checked })}
              aria-label="默认过滤 PCDN 线路"
            />
            <span>默认过滤 PCDN 线路（mcdn）</span>
          </label>

          <label className="bilix-field">
            <span className="bilix-field-label">简单模式混流体积上限</span>
            <select
              className="bilix-select"
              value={String(settings.downloadThresholdMb)}
              onChange={(event) => {
                const value = Number(event.target.value)
                if (Number.isFinite(value)) onChange({ downloadThresholdMb: value })
              }}
              aria-label="简单模式混流体积上限"
            >
              {Array.from(
                { length: (DOWNLOAD_THRESHOLD_MAX_MB - DOWNLOAD_THRESHOLD_MIN_MB) / 50 + 1 },
                (_, index) => DOWNLOAD_THRESHOLD_MIN_MB + index * 50,
              ).map((mb) => (
                <option key={mb} value={String(mb)}>
                  {`${mb} MB${mb === DOWNLOAD_THRESHOLD_DEFAULT_MB ? '（默认）' : ''}`}
                </option>
              ))}
            </select>
            <span className="bilix-hint">超过该体积时优先走单文件流式保存；浏览器不支持时引导切换高级模式。</span>
          </label>

          <label className="bilix-field">
            <span className="bilix-field-label">合集下载命名方式</span>
            <select
              className="bilix-select"
              value={settings.downloadNamingMode}
              onChange={(event) => {
                const mode = parseNamingMode(event.target.value)
                if (mode) onChange({ downloadNamingMode: mode })
              }}
              aria-label="合集下载命名方式"
            >
              <option value="video">视频标题</option>
              <option value="collection">合集名称</option>
            </select>
            <span className="bilix-hint">
              合集批量下载时生效：视频标题使用条目自身标题；合集名称在单项下载时使用合集名，多项下载自动追加序号。
            </span>
          </label>

          <label className="bilix-field">
            <span className="bilix-field-label">
              {`网页全屏评论区侧栏宽度：${settings.commentsWidth}px`}
            </span>
            <input
              type="range"
              className="bilix-range"
              min={COMMENTS_WIDTH_MIN}
              max={COMMENTS_WIDTH_MAX}
              step={10}
              value={settings.commentsWidth}
              onChange={(event) => {
                const value = Number(event.target.value)
                if (Number.isFinite(value)) onChange({ commentsWidth: value })
              }}
              aria-label="网页全屏评论区侧栏宽度"
            />
          </label>

          <div className="bilix-hint">
            点击悬浮图标展开或收起工具箱面板，Esc 可关闭面板；面板外点击不会收起，方便同时操作播放器。
          </div>
          <div className="bilix-hint">{`Bilix v${version}`}</div>
        </div>
      </div>
    </div>
  )
}
