import { useEffect, useState } from 'react'
import { describeError, isAbortError } from '../../core/api/errors'
import type { SubtitleFormat } from '../../core/api/subtitleFormat'
import { detectCapabilities } from '../../core/capabilities'
import type { FeatureContext } from '../../core/runtime/featureScope'
import type { VideoPageContext } from '../../core/runtime/pageContext'
import { Icon } from '../../ui/icons'
import { useBilixSettings } from '../../ui/useSettings'
import type { ShowToast } from '../toolbox/types'
import {
  discoverSubtitleTracks,
  downloadSubtitle,
  type DiscoveredSubtitleTrack,
} from './subtitles'

interface SubtitleSectionProps {
  ctx: FeatureContext
  context: VideoPageContext
  onToast: ShowToast
}

interface SubtitleState {
  status: 'loading' | 'ready' | 'error'
  tracks: DiscoveredSubtitleTrack[]
  notice: string | null
}

function isSubtitleFormat(value: string): value is SubtitleFormat {
  return value === 'SRT' || value === 'VTT' || value === 'TXT' || value === 'JSON'
}

export function SubtitleSection({ ctx, context, onToast }: SubtitleSectionProps) {
  const settings = useBilixSettings()
  const [reloadToken, setReloadToken] = useState(0)
  const [state, setState] = useState<SubtitleState>({
    status: 'loading',
    tracks: [],
    notice: null,
  })
  const [selectedLan, setSelectedLan] = useState('')
  const [format, setFormat] = useState<SubtitleFormat>(settings.subtitleFormat)
  const [downloading, setDownloading] = useState(false)
  const capabilities = detectCapabilities()
  const canDownload = capabilities.hasOffscreenDocument

  useEffect(() => {
    setFormat(settings.subtitleFormat)
  }, [settings.subtitleFormat])

  useEffect(() => {
    let active = true
    setState({ status: 'loading', tracks: [], notice: null })
    setDownloading(false)

    discoverSubtitleTracks(context, ctx.api, ctx.signal).then(
      (result) => {
        if (!active || ctx.signal.aborted) return
        setState({ status: 'ready', tracks: result.tracks, notice: result.notice })
        setSelectedLan((previous) => {
          if (result.tracks.some((track) => track.lan === previous)) return previous
          const preferred =
            result.tracks.find((track) => track.lan === 'ai-zh') ?? result.tracks[0]
          return preferred?.lan ?? ''
        })
      },
      (error: unknown) => {
        if (!active || ctx.signal.aborted || isAbortError(error)) return
        setState({
          status: 'error',
          tracks: [],
          notice: `字幕列表获取失败：${describeError(error)}`,
        })
      },
    )

    return () => {
      active = false
    }
  }, [context.bvid, context.cid, context.epId, context.page, ctx.api, ctx.signal, reloadToken])

  const selectedTrack =
    state.tracks.find((track) => track.lan === selectedLan) ?? null

  const handleDownload = async () => {
    if (!selectedTrack || downloading) return
    if (!canDownload) {
      onToast('当前浏览器不支持 offscreen 下载组件（Firefox 降级），字幕下载不可用', 'error')
      return
    }
    setDownloading(true)
    try {
      await downloadSubtitle(context, selectedTrack, format, ctx.api, ctx.signal)
      onToast(`字幕下载已开始（${selectedTrack.lanDoc} · ${format}）`)
    } catch (error) {
      if (isAbortError(error)) return
      onToast(`字幕下载失败：${describeError(error)}`, 'error')
    } finally {
      if (!ctx.signal.aborted) setDownloading(false)
    }
  }

  const hasTracks = state.tracks.length > 0

  return (
    <section className="bilix-section" aria-label="字幕下载">
      <div className="bilix-section-head">
        <span className="bilix-section-title">字幕下载</span>
        <button
          type="button"
          className="bilix-icon-btn"
          onClick={() => setReloadToken((value) => value + 1)}
          disabled={state.status === 'loading' || downloading}
          aria-label="重新检测字幕"
          title="重新检测字幕"
        >
          <Icon name="refresh" size={13} />
        </button>
      </div>

      {state.status === 'loading' ? (
        <div className="bilix-status">
          <span className="bilix-spinner" />
          <span>正在检测字幕轨道…</span>
        </div>
      ) : !hasTracks ? (
        <div className={`bilix-note${state.status === 'error' ? ' is-error' : ''}`}>
          {state.notice || '当前视频没有可用的字幕轨道'}
        </div>
      ) : (
        <>
          <div className="bilix-subtitle-controls">
            <select
              className="bilix-select bilix-subtitle-lang"
              value={selectedLan}
              onChange={(event) => setSelectedLan(event.target.value)}
              disabled={downloading}
              aria-label="字幕语言"
            >
              {state.tracks.map((track) => (
                <option key={track.lan} value={track.lan}>
                  {`${track.lanDoc}（${track.lan}${track.verifiedBy === 'verified' ? ' · 已校验' : ''}）`}
                </option>
              ))}
            </select>
            <select
              className="bilix-select bilix-subtitle-format"
              value={format}
              onChange={(event) => {
                const value = event.target.value
                if (isSubtitleFormat(value)) setFormat(value)
              }}
              disabled={downloading}
              aria-label="字幕格式"
            >
              <option value="SRT">SRT</option>
              <option value="VTT">VTT</option>
              <option value="TXT">TXT</option>
              <option value="JSON">JSON</option>
            </select>
            <button
              type="button"
              className="bilix-btn is-primary bilix-subtitle-download"
              onClick={() => void handleDownload()}
              disabled={!selectedTrack || downloading || !canDownload}
              title={
                canDownload
                  ? `下载字幕（${state.tracks.length} 条可用轨道）`
                  : '当前浏览器不支持 offscreen 下载组件（Firefox 降级）'
              }
              aria-label="下载字幕"
            >
              <Icon name="download" size={13} />
              <span>{downloading ? '准备中…' : '下载'}</span>
            </button>
          </div>
          {!canDownload ? (
            <div className="bilix-note">
              当前浏览器不支持 offscreen 下载组件（Firefox 降级），字幕列表仅可查看。
            </div>
          ) : null}
          {state.notice ? <div className="bilix-note">{state.notice}</div> : null}
        </>
      )}
    </section>
  )
}
