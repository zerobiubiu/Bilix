import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { describeError, isAbortError } from '../../core/api/errors'
import {
  requestMediaJobCancel,
  requestMediaJobStart,
  requestMediaJobStatus,
  requestSidxInspect,
} from '../../core/api/transport'
import { capabilityNotice, detectCapabilities } from '../../core/capabilities'
import { buildCdnCandidates } from '../../core/media/cdn'
import {
  formatBytes,
  formatSpeed,
  SIMPLE_MUX_MAX_LIMIT_BYTES,
} from '../../core/media/download'
import {
  buildAria2cCommand,
  buildCurlCommand,
} from '../../core/media/downloadCommands'
import {
  audioKindLabel,
  codecKindLabel,
  listAvailableVideoQualities,
  parsePgcPlayUrlResponse,
  parsePlayUrlResponse,
  qualityLabelFor,
  selectBestAudioTrack,
  selectBestVideoTrack,
  type MediaTrack,
  type PlayUrlData,
} from '../../core/media/playurl'
import { planSlice, type SlicePlan } from '../../core/media/sidx'
import { formatSliceTime, parseSliceTimeInput } from '../../core/media/sliceTime'
import {
  FileSystemSeekableSink,
  streamRemuxToSink,
} from '../../core/media/streamingMp4'
import type { FeatureContext } from '../../core/runtime/featureScope'
import type { VideoPageContext } from '../../core/runtime/pageContext'
import type { MediaJobStatus } from '../../core/rpc/protocol'
import { getSettings } from '../../core/storage/settings'
import { copyText } from '../../core/utils/clipboard'
import { sanitizeFilename } from '../../core/utils/url'
import { Icon } from '../../ui/icons'
import { useBilixSettings } from '../../ui/useSettings'
import type { ShowToast } from '../toolbox/types'
import {
  buildPickerOptions,
  getSaveFilePicker,
  runAdvancedTrackDownload,
} from './advancedDownload'
import { CollectionBatchSection } from './CollectionBatchSection'
import {
  canStartDownload,
  isExpiredMediaError,
  isSimpleJobBusy,
  shouldRefreshRetryOnError,
} from './jobGuards'
import {
  describeDownloadFailure,
  describeJobFailure,
  type DownloadErrorInfo,
} from './mediaErrors'

interface VideoDownloadSectionProps {
  ctx: FeatureContext
  context: VideoPageContext
  onToast: ShowToast
}

type DownloadMode = 'simple' | 'advanced'
type AdvancedKind = 'video' | 'audio' | 'direct'

interface PlayUrlState {
  status: 'loading' | 'ready' | 'error'
  data?: PlayUrlData
  error?: string
}

interface SimpleJobState {
  jobId: string
  qualityQn: number
  qualityLabel: string
  starting: boolean
  status: MediaJobStatus | null
  error: DownloadErrorInfo | null
}

interface AdvancedJobState {
  running: boolean
  loadedBytes: number
  totalBytes: number
  speedBps: number
  phase: string
  error: DownloadErrorInfo | null
  cancelled?: boolean
  filename?: string
  method?: 'fsa' | 'direct' | 'offscreen'
  trackLabel?: string
  fallbackNote?: string
}

interface SliceJobState {
  jobId: string
  starting: boolean
  status: MediaJobStatus | null
  error: DownloadErrorInfo | null
}

interface SlicePreviewState {
  status: 'idle' | 'loading' | 'ready' | 'error'
  plan?: SlicePlan
  error?: string
}

interface StreamFileJobState {
  running: boolean
  loadedBytes: number
  totalBytes: number
  speedBps: number
  phase: string
  error: DownloadErrorInfo | null
  cancelled?: boolean
  filename?: string
  qualityQn?: number
  qualityLabel?: string
}

async function fetchPlayUrlForContext(
  ctx: FeatureContext,
  context: VideoPageContext,
  qn: number,
): Promise<PlayUrlData> {
  if (context.pageKind === 'bangumi' && context.epId) {
    const raw = await ctx.api.getPgcPlayUrl({
      epId: context.epId,
      cid: context.cid,
      qn,
    })
    return parsePgcPlayUrlResponse(raw)
  }
  const raw = await ctx.api.getPlayUrl({ avid: context.aid, cid: context.cid, qn })
  return parsePlayUrlResponse(raw)
}

function buildMediaBaseName(context: VideoPageContext): string {
  const pageSuffix = context.pageCount > 1 ? ` P${context.page}` : ''
  return sanitizeFilename(`${context.title}${pageSuffix}`, 'bilibili')
}

function codecRank(track: MediaTrack): number {
  if (track.codecKind === 'AVC') return 0
  if (track.codecKind === 'HEVC') return 1
  if (track.codecKind === 'AV1') return 2
  return 3
}

function sortVideoTracks(tracks: readonly MediaTrack[]): MediaTrack[] {
  return [...tracks].sort(
    (a, b) =>
      b.id - a.id ||
      codecRank(a) - codecRank(b) ||
      b.bandwidth - a.bandwidth,
  )
}

function sortAudioTracks(tracks: readonly MediaTrack[]): MediaTrack[] {
  const kindRank = (track: MediaTrack): number => {
    if ((track.audioKind ?? 'standard') === 'standard') return 0
    if (track.audioKind === 'dolby') return 1
    return 2
  }
  return [...tracks].sort(
    (a, b) => kindRank(a) - kindRank(b) || b.bandwidth - a.bandwidth,
  )
}

function trackLabel(track: MediaTrack, data: PlayUrlData): string {
  if (track.codecKind === 'DIRECT') return '单文件 MP4（durl）'
  if (track.codecKind === 'AUDIO') {
    const kbps = track.bandwidth > 0 ? ` · ${Math.round(track.bandwidth / 1000)} kbps` : ''
    return `${audioKindLabel(track.audioKind)} · ${track.codecs || track.codec}${kbps}`
  }
  const kbps = track.bandwidth > 0 ? ` · ${Math.round(track.bandwidth / 1000)} kbps` : ''
  const resolution = track.width > 0 && track.height > 0 ? ` · ${track.width}×${track.height}` : ''
  return `${qualityLabelFor(data, track.id)} · ${codecKindLabel(track.codecKind)}${resolution}${kbps}`
}

function trackKey(track: MediaTrack): string {
  return `${track.id}|${track.codec}|${track.bandwidth}|${track.baseUrl}`
}

function phaseText(phase: string): string {
  switch (phase) {
    case 'fetching':
      return '拉流中'
    case 'muxing':
      return '混流中'
    case 'saving':
      return '保存中'
    case 'done':
      return '已完成'
    case 'cancelled':
      return '已取消'
    case 'error':
      return '失败'
    default:
      return '准备中'
  }
}

function progressPercent(loadedBytes: number, totalBytes: number, phase: string): number {
  if (phase === 'saving' || phase === 'done') return 100
  if (phase === 'muxing') return 100
  if (totalBytes > 0) return Math.max(0, Math.min(100, Math.round((loadedBytes / totalBytes) * 100)))
  return 0
}

interface ProgressRowProps {
  phase: string
  loadedBytes: number
  totalBytes: number
  speedBps: number
  onCancel?: () => void
  showCancel: boolean
}

function ProgressRow({
  phase,
  loadedBytes,
  totalBytes,
  speedBps,
  onCancel,
  showCancel,
}: ProgressRowProps) {
  const percent = progressPercent(loadedBytes, totalBytes, phase)
  const hasTotal = totalBytes > 0
  return (
    <div className="bilix-progress-block">
      <div className="bilix-progress-head">
        <span className="bilix-progress-phase">
          {phase === 'muxing' || phase === 'saving' ? <span className="bilix-spinner" /> : null}
          <span>{phaseText(phase)}</span>
        </span>
        <span className="bilix-progress-meta">
          {hasTotal ? `${formatBytes(loadedBytes)} / ${formatBytes(totalBytes)}` : ''}
          {speedBps > 0 ? ` · ${formatSpeed(speedBps)}` : ''}
          {hasTotal || phase === 'muxing' ? ` · ${percent}%` : ''}
        </span>
      </div>
      <div
        className="bilix-progress"
        role="progressbar"
        aria-label="下载进度"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
      >
        <div className="bilix-progress-fill" style={{ width: `${percent}%` }} />
      </div>
      {showCancel && onCancel ? (
        <div className="bilix-progress-actions">
          <button type="button" className="bilix-btn is-small" onClick={onCancel}>
            取消下载
          </button>
        </div>
      ) : null}
    </div>
  )
}

interface ErrorBoxProps {
  info: DownloadErrorInfo
  onRetry: () => void
  retryLabel?: string
  onSwitchCdn?: () => void
  onSwitchAdvanced?: () => void
  extraActions?: ReactNode
}

function ErrorBox({
  info,
  onRetry,
  retryLabel = '重试',
  onSwitchCdn,
  onSwitchAdvanced,
  extraActions,
}: ErrorBoxProps) {
  return (
    <div className="bilix-error-box" role="alert">
      <div className="bilix-error-text">{info.message}</div>
      <div className="bilix-error-actions">
        <button type="button" className="bilix-btn is-small" onClick={onRetry}>
          {retryLabel}
        </button>
        {onSwitchCdn ? (
          <button type="button" className="bilix-btn is-small" onClick={onSwitchCdn}>
            切换线路重试
          </button>
        ) : null}
        {onSwitchAdvanced ? (
          <button type="button" className="bilix-btn is-small" onClick={onSwitchAdvanced}>
            切换高级模式
          </button>
        ) : null}
        {extraActions}
      </div>
    </div>
  )
}

export function VideoDownloadSection({ ctx, context, onToast }: VideoDownloadSectionProps) {
  const settings = useBilixSettings()
  const [reloadToken, setReloadToken] = useState(0)
  const [playUrlState, setPlayUrlState] = useState<PlayUrlState>({ status: 'loading' })
  const [mode, setMode] = useState<DownloadMode>('simple')
  const [simpleJob, setSimpleJob] = useState<SimpleJobState | null>(null)
  const [advancedJob, setAdvancedJob] = useState<AdvancedJobState | null>(null)
  const [advancedKind, setAdvancedKind] = useState<AdvancedKind>('video')
  const [selectedVideoKey, setSelectedVideoKey] = useState('')
  const [selectedAudioKey, setSelectedAudioKey] = useState('')
  const [selectedCdnUrl, setSelectedCdnUrl] = useState('')
  const [sliceStartInput, setSliceStartInput] = useState('')
  const [sliceEndInput, setSliceEndInput] = useState('')
  const [slicePreview, setSlicePreview] = useState<SlicePreviewState>({ status: 'idle' })
  const [sliceJob, setSliceJob] = useState<SliceJobState | null>(null)
  const [streamJob, setStreamJob] = useState<StreamFileJobState | null>(null)
  const [batchRunning, setBatchRunning] = useState(false)
  const capabilities = useMemo(() => detectCapabilities(), [])
  const capabilityHint = useMemo(() => capabilityNotice(capabilities), [capabilities])

  const simpleJobRef = useRef<SimpleJobState | null>(null)
  const simpleRunIdRef = useRef(0)
  const simplePollTimerRef = useRef<number | null>(null)
  const advancedAbortRef = useRef<AbortController | null>(null)
  const advancedRunningRef = useRef(false)
  const batchRunningRef = useRef(false)
  const sliceJobRef = useRef<SliceJobState | null>(null)
  const sliceRunIdRef = useRef(0)
  const slicePollTimerRef = useRef<number | null>(null)
  const slicePreviewSeqRef = useRef(0)
  const streamAbortRef = useRef<AbortController | null>(null)
  const streamRunningRef = useRef(false)
  const startSimpleDownloadRef = useRef<
    (qn: number, label: string, allowRefreshRetry?: boolean) => void
  >(() => {})
  const startAdvancedDownloadRef = useRef<
    (
      overrideCdnUrl?: string,
      retryContext?: {
        track: MediaTrack
        kind: AdvancedKind
        label: string
        allowRefresh: boolean
        skipPicker?: boolean
      },
    ) => void
  >(() => {})

  const data = playUrlState.status === 'ready' ? playUrlState.data : undefined
  const videoTracks = useMemo(() => sortVideoTracks(data?.videoTracks ?? []), [data])
  const audioTracks = useMemo(() => sortAudioTracks(data?.audioTracks ?? []), [data])
  const directTracks = data?.durlTracks ?? []
  const hasDash = Boolean(data?.hasDash && videoTracks.length > 0)

  const selectedVideo =
    videoTracks.find((track) => trackKey(track) === selectedVideoKey) ?? videoTracks[0] ?? null
  const selectedAudio =
    audioTracks.find((track) => trackKey(track) === selectedAudioKey) ?? audioTracks[0] ?? null
  const selectedAdvancedTrack: MediaTrack | null =
    advancedKind === 'direct'
      ? (directTracks[0] ?? null)
      : advancedKind === 'audio'
        ? selectedAudio
        : selectedVideo

  const cdnCandidates = useMemo(
    () =>
      selectedAdvancedTrack
        ? buildCdnCandidates(selectedAdvancedTrack.baseUrl, selectedAdvancedTrack.backupUrls, {
            filterPcdn: settings.filterPcdn,
          })
        : [],
    [selectedAdvancedTrack, settings.filterPcdn],
  )
  const activeCdnUrl =
    cdnCandidates.find((candidate) => candidate.url === selectedCdnUrl)?.url ??
    cdnCandidates[0]?.url ??
    ''

  const sliceTrackPayload = useMemo(() => {
    if (!selectedVideo?.segmentBase) return null
    const videoUrls = buildCdnCandidates(selectedVideo.baseUrl, selectedVideo.backupUrls, {
      filterPcdn: settings.filterPcdn,
      preferredUrl: advancedKind === 'video' ? activeCdnUrl : undefined,
    }).map((candidate) => candidate.url)
    if (videoUrls.length === 0) return null
    let audio: {
      urls: string[]
      initRange: string
      indexRange: string
    } | null = null
    if (selectedAudio) {
      if (!selectedAudio.segmentBase) return null
      const audioUrls = buildCdnCandidates(selectedAudio.baseUrl, selectedAudio.backupUrls, {
        filterPcdn: settings.filterPcdn,
        preferredUrl: advancedKind === 'audio' ? activeCdnUrl : undefined,
      }).map((candidate) => candidate.url)
      if (audioUrls.length === 0) return null
      audio = {
        urls: audioUrls,
        initRange: selectedAudio.segmentBase.initialization,
        indexRange: selectedAudio.segmentBase.indexRange,
      }
    }
    return {
      video: {
        urls: videoUrls,
        initRange: selectedVideo.segmentBase.initialization,
        indexRange: selectedVideo.segmentBase.indexRange,
      },
      audio,
    }
  }, [
    selectedVideo,
    selectedAudio,
    settings.filterPcdn,
    activeCdnUrl,
    advancedKind,
  ])

  const sliceUnavailableReason = !capabilities.hasOffscreenDocument
    ? '当前浏览器不支持 offscreen 下载组件（Firefox 降级），区间切片不可用。'
    : !hasDash
      ? '当前视频仅返回单文件 MP4（durl），无法区间切片，请使用完整下载。'
      : !selectedVideo?.segmentBase
      ? '当前所选视频轨缺少 SegmentBase/sidx 索引，无法区间切片，请使用完整下载。'
      : selectedAudio && !selectedAudio.segmentBase
        ? '当前所选音频轨缺少 SegmentBase/sidx 索引，无法区间切片，请使用完整下载。'
        : !sliceTrackPayload
          ? '当前所选轨道没有可用 CDN 线路，无法区间切片。'
          : null

  const videoDurationSec =
    context.duration > 0
      ? context.duration
      : data && data.timelength > 0
        ? data.timelength / 1000
        : 0
  const sliceParsedStart = parseSliceTimeInput(sliceStartInput)
  const sliceParsedEnd = parseSliceTimeInput(sliceEndInput)
  let sliceInputError: string | null = null
  if (!sliceUnavailableReason && hasDash) {
    if (!sliceStartInput.trim() || !sliceEndInput.trim()) {
      sliceInputError = '请输入起止时间（支持 mm:ss、hh:mm:ss 或秒数）'
    } else if (sliceParsedStart === null) {
      sliceInputError = '起点时间格式无效'
    } else if (sliceParsedEnd === null) {
      sliceInputError = '终点时间格式无效'
    } else if (sliceParsedEnd <= sliceParsedStart) {
      sliceInputError = '终点必须大于起点'
    } else if (videoDurationSec > 0 && sliceParsedEnd > videoDurationSec + 1) {
      sliceInputError = `终点超出视频时长（约 ${formatSliceTime(videoDurationSec)}）`
    }
  }

  const isSimpleBusy = isSimpleJobBusy(simpleJob)
  const isAdvancedBusy = Boolean(advancedJob?.running) || Boolean(streamJob?.running)
  const isSliceBusy = Boolean(
    sliceJob &&
      !sliceJob.error &&
      (sliceJob.starting || !sliceJob.status || sliceJob.status.state === 'running'),
  )
  const anyBusy = isSimpleBusy || isAdvancedBusy || isSliceBusy || batchRunning
  const advancedUnavailable =
    !capabilities.hasFileSystemAccess && !capabilities.hasOffscreenDocument
  const pgcNote = data?.pgc
    ? data.pgc.isPreview
      ? `当前番剧为试看片段${data.pgc.playCheck ? `（${data.pgc.playCheck}）` : ''}，下载内容可能受播放权限限制。`
      : !data.pgc.loggedIn || !data.pgc.vip
        ? '当前账号未登录或非大会员，受限清晰度已禁用；实际可用清晰度以播放流返回为准。'
        : null
    : null

  const hasSliceJobBusy = () => {
    const job = sliceJobRef.current
    return Boolean(
      job &&
        !job.error &&
        (job.starting || !job.status || job.status.state === 'running'),
    )
  }
  const hasOtherBusy = () =>
    advancedRunningRef.current ||
    streamRunningRef.current ||
    batchRunningRef.current ||
    hasSliceJobBusy()

  const handleBatchRunningChange = useCallback((isRunning: boolean) => {
    batchRunningRef.current = isRunning
    setBatchRunning(isRunning)
  }, [])

  const stopSimplePolling = () => {
    if (simplePollTimerRef.current !== null) {
      window.clearTimeout(simplePollTimerRef.current)
      simplePollTimerRef.current = null
    }
  }
  const stopSlicePolling = () => {
    if (slicePollTimerRef.current !== null) {
      window.clearTimeout(slicePollTimerRef.current)
      slicePollTimerRef.current = null
    }
  }

  useEffect(() => {
    let active = true
    setPlayUrlState({ status: 'loading' })
    fetchPlayUrlForContext(ctx, context, 127)
      .then((parsed) => {
        if (!active || ctx.signal.aborted) return
        setPlayUrlState({ status: 'ready', data: parsed })
      })
      .catch((error: unknown) => {
        if (!active || ctx.signal.aborted || isAbortError(error)) return
        setPlayUrlState({
          status: 'error',
          error: describeDownloadFailure(error).message,
        })
      })
    return () => {
      active = false
    }
  }, [
    ctx.api,
    ctx.signal,
    context.aid,
    context.cid,
    context.epId,
    context.page,
    context.pageKind,
    reloadToken,
  ])

  useEffect(() => {
    if (!data) return
    setSelectedVideoKey((previous) =>
      videoTracks.some((track) => trackKey(track) === previous)
        ? previous
        : (videoTracks[0] ? trackKey(videoTracks[0]) : ''),
    )
    setSelectedAudioKey((previous) =>
      audioTracks.some((track) => trackKey(track) === previous)
        ? previous
        : (audioTracks[0] ? trackKey(audioTracks[0]) : ''),
    )
    setAdvancedKind((previous) => {
      if (hasDash) return previous === 'audio' && audioTracks.length > 0 ? 'audio' : 'video'
      return directTracks.length > 0 ? 'direct' : previous
    })
  }, [data, videoTracks, audioTracks, hasDash, directTracks.length])

  useEffect(() => {
    if (!cdnCandidates.some((candidate) => candidate.url === selectedCdnUrl)) {
      setSelectedCdnUrl(cdnCandidates[0]?.url ?? '')
    }
  }, [cdnCandidates, selectedCdnUrl])

  useEffect(() => {
    stopSimplePolling()
    stopSlicePolling()
    simpleRunIdRef.current += 1
    sliceRunIdRef.current += 1
    slicePreviewSeqRef.current += 1
    const currentSimple = simpleJobRef.current
    if (currentSimple?.jobId && (!currentSimple.status || currentSimple.status.state === 'running')) {
      void requestMediaJobCancel(currentSimple.jobId).catch(() => {})
    }
    const currentSlice = sliceJobRef.current
    if (currentSlice?.jobId && (!currentSlice.status || currentSlice.status.state === 'running')) {
      void requestMediaJobCancel(currentSlice.jobId).catch(() => {})
    }
    simpleJobRef.current = null
    setSimpleJob(null)
    sliceJobRef.current = null
    setSliceJob(null)
    setSliceStartInput('')
    setSliceEndInput('')
    setSlicePreview({ status: 'idle' })
    stopSlicePolling()
    advancedAbortRef.current?.abort()
    advancedAbortRef.current = null
    advancedRunningRef.current = false
    setAdvancedJob(null)
    streamAbortRef.current?.abort()
    streamAbortRef.current = null
    streamRunningRef.current = false
    setStreamJob(null)
    setMode('simple')
    setSelectedCdnUrl('')
    setAdvancedKind('video')

    return () => {
      stopSimplePolling()
      stopSlicePolling()
      simpleRunIdRef.current += 1
      sliceRunIdRef.current += 1
      slicePreviewSeqRef.current += 1
      const job = simpleJobRef.current
      if (job?.jobId && (!job.status || job.status.state === 'running')) {
        void requestMediaJobCancel(job.jobId).catch(() => {})
      }
      const slice = sliceJobRef.current
      if (slice?.jobId && (!slice.status || slice.status.state === 'running')) {
        void requestMediaJobCancel(slice.jobId).catch(() => {})
      }
      advancedAbortRef.current?.abort()
      advancedAbortRef.current = null
      advancedRunningRef.current = false
      streamAbortRef.current?.abort()
      streamAbortRef.current = null
      streamRunningRef.current = false
    }
  }, [context.bvid, context.cid, context.epId, context.page])

  const scheduleSimplePoll = (
    runId: number,
    jobId: string,
    label: string,
    allowRefreshRetry: boolean,
  ) => {
    const poll = async () => {
      if (runId !== simpleRunIdRef.current || ctx.signal.aborted) return
      try {
        const status = await requestMediaJobStatus(jobId)
        if (runId !== simpleRunIdRef.current) return
        const current = simpleJobRef.current
        if (!current || current.jobId !== jobId) return
        if (shouldRefreshRetryOnError(status, allowRefreshRetry)) {
          simplePollTimerRef.current = null
          simpleJobRef.current = null
          setSimpleJob(null)
          startSimpleDownloadRef.current(current.qualityQn, current.qualityLabel, false)
          return
        }
        const next: SimpleJobState = {
          ...current,
          starting: false,
          status,
          error: status.state === 'error' ? describeJobFailure(status) : null,
        }
        simpleJobRef.current = next
        setSimpleJob(next)
        if (status.state === 'done') {
          onToast(`视频下载已开始：${label}`)
        }
        if (status.state === 'running') {
          simplePollTimerRef.current = window.setTimeout(() => {
            void poll()
          }, 300)
        } else {
          simplePollTimerRef.current = null
        }
      } catch (error) {
        if (runId !== simpleRunIdRef.current) return
        const current = simpleJobRef.current
        if (!current || current.jobId !== jobId) return
        const info = describeDownloadFailure(error)
        const next: SimpleJobState = {
          ...current,
          starting: false,
          error: info,
          status: current.status
            ? {
                ...current.status,
                state: 'error',
                phase: 'error',
                error: info.message,
                errorCode: info.code,
                errorDetails: info.details,
                speedBps: 0,
              }
            : null,
        }
        simpleJobRef.current = next
        setSimpleJob(next)
        simplePollTimerRef.current = null
      }
    }
    simplePollTimerRef.current = window.setTimeout(() => {
      void poll()
    }, 250)
  }

  const startSimpleDownload = async (
    qn: number,
    label: string,
    allowRefreshRetry = true,
  ) => {
    if (!canStartDownload(simpleJobRef.current, hasOtherBusy())) return
    stopSimplePolling()
    simpleRunIdRef.current += 1
    const runId = simpleRunIdRef.current
    const initial: SimpleJobState = {
      jobId: '',
      qualityQn: qn,
      qualityLabel: label,
      starting: true,
      status: null,
      error: null,
    }
    simpleJobRef.current = initial
    setSimpleJob(initial)
    try {
      const fresh = await fetchPlayUrlForContext(ctx, context, qn)
      if (runId !== simpleRunIdRef.current || ctx.signal.aborted) return
      let kind: 'mux' | 'direct'
      let videoTrack: MediaTrack
      let audioTrack: MediaTrack | null = null

      if (fresh.hasDash && fresh.videoTracks.some((track) => track.id === qn)) {
        const matched = fresh.videoTracks.filter((track) => track.id === qn)
        const bestVideo = selectBestVideoTrack(matched)
        if (!bestVideo) throw new Error(`请求清晰度「${label}」未返回可用视频流`)
        videoTrack = bestVideo
        audioTrack = selectBestAudioTrack(fresh.audioTracks)
        kind = 'mux'
      } else if (!fresh.hasDash && fresh.durlTracks.length > 0 && fresh.videoTracks.length === 0) {
        videoTrack = fresh.durlTracks[0]!
        kind = 'direct'
      } else {
        const actual = listAvailableVideoQualities(fresh).join('、') || '无可用画面流'
        throw new Error(
          `请求清晰度「${label}」未返回可用视频流；实际返回：${actual}（可能需要登录 / 大会员，或该清晰度受限）。`,
        )
      }

      const filterPcdn = getSettings().filterPcdn
      const videoCandidates = buildCdnCandidates(videoTrack.baseUrl, videoTrack.backupUrls, {
        filterPcdn,
      })
      if (videoCandidates.length === 0) throw new Error('视频流没有可用 CDN 线路')
      const audioCandidates =
        kind === 'mux' && audioTrack
          ? buildCdnCandidates(audioTrack.baseUrl, audioTrack.backupUrls, { filterPcdn })
          : []
      if (kind === 'mux' && audioTrack && audioCandidates.length === 0) {
        throw new Error('音频流没有可用 CDN 线路')
      }
      const baseName = buildMediaBaseName(context)
      const filename = `${baseName}-${sanitizeFilename(label, 'video')}.mp4`
      const started = await requestMediaJobStart({
        kind,
        videoUrls: videoCandidates.map((candidate) => candidate.url),
        audioUrls:
          kind === 'mux' && audioTrack
            ? audioCandidates.map((candidate) => candidate.url)
            : undefined,
        filename,
        maxBytes: getSettings().downloadThresholdMb * 1024 * 1024,
      })
      if (runId !== simpleRunIdRef.current || ctx.signal.aborted) {
        void requestMediaJobCancel(started.jobId).catch(() => {})
        return
      }
      const running: SimpleJobState = {
        jobId: started.jobId,
        qualityQn: qn,
        qualityLabel: label,
        starting: false,
        status: null,
        error: null,
      }
      simpleJobRef.current = running
      setSimpleJob(running)
      scheduleSimplePoll(runId, started.jobId, label, allowRefreshRetry)
    } catch (error) {
      if (runId !== simpleRunIdRef.current || ctx.signal.aborted || isAbortError(error)) return
      const info = describeDownloadFailure(error)
      const failed: SimpleJobState = {
        jobId: '',
        qualityQn: qn,
        qualityLabel: label,
        starting: false,
        status: null,
        error: info,
      }
      simpleJobRef.current = failed
      setSimpleJob(failed)
    }
  }
  startSimpleDownloadRef.current = startSimpleDownload

  const handleCancelSimple = () => {
    const job = simpleJobRef.current
    if (!job) return
    stopSimplePolling()
    simpleRunIdRef.current += 1
    if (job.jobId) {
      void requestMediaJobCancel(job.jobId).catch(() => {})
    }
    const cancelledStatus: MediaJobStatus = job.status
      ? {
          ...job.status,
          state: 'cancelled',
          phase: 'cancelled',
          speedBps: 0,
          error: '已取消',
          errorCode: 'CANCELLED',
        }
      : {
          jobId: job.jobId,
          state: 'cancelled',
          phase: 'cancelled',
          loadedBytes: 0,
          totalBytes: 0,
          speedBps: 0,
          error: '已取消',
          errorCode: 'CANCELLED',
        }
    const next: SimpleJobState = { ...job, starting: false, status: cancelledStatus, error: null }
    simpleJobRef.current = next
    setSimpleJob(next)
  }

  const startAdvancedDownload = async (
    overrideCdnUrl?: string,
    retryContext?: {
      track: MediaTrack
      kind: AdvancedKind
      label: string
      allowRefresh: boolean
      skipPicker?: boolean
    },
  ) => {
    if (!canStartDownload(simpleJobRef.current, hasOtherBusy())) return
    const track = retryContext?.track ?? selectedAdvancedTrack
    const kindForDownload = retryContext?.kind ?? advancedKind
    if (!track) {
      setAdvancedJob({
        running: false,
        loadedBytes: 0,
        totalBytes: 0,
        speedBps: 0,
        phase: 'error',
        error: { message: '当前没有可用的媒体轨道' },
      })
      return
    }
    const candidates = buildCdnCandidates(track.baseUrl, track.backupUrls, {
      filterPcdn: getSettings().filterPcdn,
    })
    if (candidates.length === 0) {
      setAdvancedJob({
        running: false,
        loadedBytes: 0,
        totalBytes: 0,
        speedBps: 0,
        phase: 'error',
        error: { message: '当前轨道没有可用 CDN 线路' },
      })
      return
    }
    const preferredUrl = overrideCdnUrl ?? activeCdnUrl
    const ordered = [...candidates]
    const preferredIndex = ordered.findIndex((candidate) => candidate.url === preferredUrl)
    if (preferredIndex > 0) {
      const [picked] = ordered.splice(preferredIndex, 1)
      if (picked) ordered.unshift(picked)
    }
    const urls = ordered.map((candidate) => candidate.url)
    const extension: 'mp4' | 'm4a' = kindForDownload === 'audio' ? 'm4a' : 'mp4'
    const baseName = buildMediaBaseName(context)
    const label =
      retryContext?.label ??
      (kindForDownload === 'direct'
        ? '单文件'
        : kindForDownload === 'video'
          ? `画面-${qualityLabelFor(data!, track.id)}-${codecKindLabel(track.codecKind).split('/')[0]}`
          : `音频-${audioKindLabel(track.audioKind)}`)
    const filename = `${baseName}-${sanitizeFilename(label, 'track')}.${extension}`

    advancedRunningRef.current = true
    let handle: FileSystemFileHandle | null = null
    if (!retryContext?.skipPicker) {
      const picker = getSaveFilePicker()
      if (picker) {
        try {
          handle = await picker(buildPickerOptions(filename, extension))
        } catch (error) {
          if (isAbortError(error) || (error instanceof DOMException && error.name === 'AbortError')) {
            advancedRunningRef.current = false
            onToast('已取消保存')
            return
          }
          handle = null
        }
      }
    }
    if (ctx.signal.aborted) {
      advancedRunningRef.current = false
      return
    }

    const controller = new AbortController()
    advancedAbortRef.current?.abort()
    advancedAbortRef.current = controller
    const initial: AdvancedJobState = {
      running: true,
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      phase: 'fetching',
      error: null,
      filename,
      trackLabel: label,
    }
    setAdvancedJob(initial)
    let refreshRetryPlan: { track: MediaTrack; kind: AdvancedKind; label: string } | null = null
    try {
      const result = await runAdvancedTrackDownload({
        trackUrls: urls,
        filename,
        extension,
        handle,
        signal: controller.signal,
        maxBytes: getSettings().downloadThresholdMb * 1024 * 1024,
        onProgress: (progress) => {
          if (advancedAbortRef.current !== controller) return
          setAdvancedJob((previous) => {
            if (!previous) return previous
            return {
              ...previous,
              running: progress.phase !== 'done' && progress.phase !== 'cancelled',
              loadedBytes: progress.loadedBytes,
              totalBytes: progress.totalBytes,
              speedBps: progress.speedBps,
              phase: progress.phase,
              cancelled: progress.phase === 'cancelled' ? true : previous.cancelled,
            }
          })
        },
      })
      if (advancedAbortRef.current !== controller || ctx.signal.aborted) return
      advancedAbortRef.current = null
      if (result.cancelled) {
        setAdvancedJob((previous) =>
          previous
            ? { ...previous, running: false, phase: 'cancelled', cancelled: true, error: null }
            : previous,
        )
        onToast('已取消下载，目标位置可能残留未完成文件')
        return
      }
      const fallbackNote = result.fallbackReason
        ? `已切换浏览器 URL 直下：${result.fallbackReason}`
        : result.method === 'offscreen'
          ? '当前环境无法直写文件，已由下载组件分片拉取后交浏览器保存。'
          : undefined
      setAdvancedJob((previous) =>
        previous
          ? {
              ...previous,
              running: false,
              phase: 'done',
              error: null,
              method: result.method,
              fallbackNote,
            }
          : previous,
      )
      onToast(
        result.method === 'direct'
          ? `已交给浏览器直下：${filename}`
          : result.method === 'offscreen'
            ? `已开始保存：${filename}`
            : `已保存：${filename}`,
      )
    } catch (error) {
      if (advancedAbortRef.current !== controller) return
      advancedAbortRef.current = null
      if (ctx.signal.aborted) return
      if (isAbortError(error) || controller.signal.aborted) {
        setAdvancedJob((previous) =>
          previous
            ? { ...previous, running: false, phase: 'cancelled', cancelled: true, error: null }
            : previous,
        )
        onToast('已取消下载，目标位置可能残留未完成文件')
      } else {
        const info = describeDownloadFailure(error)
        if (
          (retryContext?.allowRefresh ?? true) &&
          kindForDownload !== 'direct' &&
          isExpiredMediaError(info.message)
        ) {
          try {
            const fresh = await fetchPlayUrlForContext(ctx, context, track.id)
            if (ctx.signal.aborted) return
            const freshTrack =
              kindForDownload === 'audio'
                ? (fresh.audioTracks.find(
                    (item) => item.id === track.id && item.codec === track.codec,
                  ) ?? selectBestAudioTrack(fresh.audioTracks))
                : (fresh.videoTracks.find(
                    (item) => item.id === track.id && item.codec === track.codec,
                  ) ??
                  selectBestVideoTrack(
                    fresh.videoTracks.filter((item) => item.id === track.id),
                  ))
            if (freshTrack) {
              setPlayUrlState({ status: 'ready', data: fresh })
              setSelectedCdnUrl('')
              refreshRetryPlan = { track: freshTrack, kind: kindForDownload, label }
            }
          } catch {
            // 刷新播放流失败时展示原始错误。
          }
        }
        if (refreshRetryPlan) {
          setAdvancedJob((previous) =>
            previous
              ? { ...previous, running: true, phase: 'fetching', error: null, speedBps: 0 }
              : previous,
          )
        } else {
          setAdvancedJob((previous) =>
            previous
              ? { ...previous, running: false, phase: 'error', error: info, speedBps: 0 }
              : previous,
          )
        }
      }
    } finally {
      const isCurrent = advancedAbortRef.current === controller
      if (isCurrent) advancedAbortRef.current = null
      if (isCurrent || advancedAbortRef.current === null) {
        advancedRunningRef.current = false
      }
      if (refreshRetryPlan) {
        const plan = refreshRetryPlan
        window.setTimeout(() => {
          startAdvancedDownloadRef.current(undefined, {
            track: plan.track,
            kind: plan.kind,
            label: plan.label,
            allowRefresh: false,
            skipPicker: true,
          })
        }, 0)
      }
    }
  }
  startAdvancedDownloadRef.current = startAdvancedDownload

  const handleCancelAdvanced = () => {
    advancedAbortRef.current?.abort()
  }

  const cycleCdnAndRetry = () => {
    if (cdnCandidates.length === 0) return
    const index = cdnCandidates.findIndex((candidate) => candidate.url === activeCdnUrl)
    const next = cdnCandidates[(index + 1) % cdnCandidates.length]!
    setSelectedCdnUrl(next.url)
    void startAdvancedDownload(next.url)
  }

  useEffect(() => {
    const seq = slicePreviewSeqRef.current + 1
    slicePreviewSeqRef.current = seq
    if (
      mode !== 'advanced' ||
      !data ||
      !hasDash ||
      sliceUnavailableReason ||
      !sliceTrackPayload ||
      sliceInputError ||
      sliceParsedStart === null ||
      sliceParsedEnd === null
    ) {
      setSlicePreview({ status: 'idle' })
      return
    }
    setSlicePreview({ status: 'loading' })
    const timer = window.setTimeout(() => {
      const payload = sliceTrackPayload
      if (!payload) return
      Promise.all([
        requestSidxInspect({ urls: payload.video.urls, indexRange: payload.video.indexRange }),
        payload.audio
          ? requestSidxInspect({ urls: payload.audio.urls, indexRange: payload.audio.indexRange })
          : Promise.resolve(null),
      ]).then(
        ([videoSidx, audioSidx]) => {
          if (seq !== slicePreviewSeqRef.current || ctx.signal.aborted) return
          try {
            const plan = planSlice(videoSidx, audioSidx, sliceParsedStart, sliceParsedEnd, {
              sapToleranceSec: 0.25,
            })
            setSlicePreview({ status: 'ready', plan })
          } catch (error) {
            setSlicePreview({ status: 'error', error: describeDownloadFailure(error).message })
          }
        },
        (error: unknown) => {
          if (seq !== slicePreviewSeqRef.current || ctx.signal.aborted) return
          setSlicePreview({ status: 'error', error: describeDownloadFailure(error).message })
        },
      )
    }, 420)
    return () => {
      window.clearTimeout(timer)
    }
  }, [
    mode,
    data,
    hasDash,
    sliceUnavailableReason,
    sliceTrackPayload,
    sliceInputError,
    sliceParsedStart,
    sliceParsedEnd,
    ctx.signal,
  ])

  const fillSliceTime = async (target: 'start' | 'end') => {
    try {
      const state = await ctx.bridge.request('player.getState', undefined, ctx.signal)
      if (ctx.signal.aborted) return
      const value = formatSliceTime(state.currentTime)
      if (target === 'start') setSliceStartInput(value)
      else setSliceEndInput(value)
    } catch (error) {
      if (isAbortError(error) || ctx.signal.aborted) return
      onToast(`读取当前播放时间失败：${describeError(error)}`, 'error')
    }
  }

  const copySimpleFallbackCommand = async (
    qn: number,
    label: string,
    tool: 'curl' | 'aria2c',
  ) => {
    try {
      const fresh = await fetchPlayUrlForContext(ctx, context, qn)
      const entries: Array<{ url: string; filename: string }> = []
      const baseName = buildMediaBaseName(context)
      if (fresh.hasDash && fresh.videoTracks.some((track) => track.id === qn)) {
        const video = selectBestVideoTrack(fresh.videoTracks.filter((track) => track.id === qn))
        const audio = selectBestAudioTrack(fresh.audioTracks)
        if (video) {
          const videoCandidates = buildCdnCandidates(video.baseUrl, video.backupUrls, {
            filterPcdn: getSettings().filterPcdn,
          })
          if (videoCandidates[0]) {
            entries.push({
              url: videoCandidates[0].url,
              filename: `${baseName}-${sanitizeFilename(label, 'video')}-video.mp4`,
            })
          }
        }
        if (audio) {
          const audioCandidates = buildCdnCandidates(audio.baseUrl, audio.backupUrls, {
            filterPcdn: getSettings().filterPcdn,
          })
          if (audioCandidates[0]) {
            entries.push({
              url: audioCandidates[0].url,
              filename: `${baseName}-${sanitizeFilename(label, 'video')}-audio.m4a`,
            })
          }
        }
      } else if (fresh.durlTracks[0]) {
        const direct = fresh.durlTracks[0]
        const candidates = buildCdnCandidates(direct.baseUrl, direct.backupUrls, {
          filterPcdn: getSettings().filterPcdn,
        })
        if (candidates[0]) {
          entries.push({
            url: candidates[0].url,
            filename: `${baseName}-${sanitizeFilename(label, 'video')}.mp4`,
          })
        }
      }
      if (entries.length === 0) throw new Error('没有得到可用于生成命令的媒体线路')
      const commands = entries.map((entry) =>
        tool === 'curl'
          ? buildCurlCommand({ url: entry.url, filename: entry.filename })
          : buildAria2cCommand({ url: entry.url, filename: entry.filename }),
      )
      const ok = await copyText(commands.join('\n'))
      if (ok) {
        onToast(
          entries.length > 1
            ? `已复制 ${tool} 命令（${entries.length} 条轨道，音视频需外部合并）`
            : `已复制 ${tool} 命令`,
        )
      } else {
        onToast('复制命令失败，请检查剪贴板权限', 'error')
      }
    } catch (error) {
      onToast(`生成 ${tool} 命令失败：${describeDownloadFailure(error).message}`, 'error')
    }
  }

  const copyAdvancedFallbackCommand = async (tool: 'curl' | 'aria2c') => {
    const track = selectedAdvancedTrack
    if (!track) return
    const preferred = activeCdnUrl
    const candidates = buildCdnCandidates(track.baseUrl, track.backupUrls, {
      filterPcdn: getSettings().filterPcdn,
      preferredUrl: preferred,
    })
    const url = candidates[0]?.url
    if (!url) {
      onToast('当前轨道没有可用线路', 'error')
      return
    }
    const extension = advancedKind === 'audio' ? 'm4a' : 'mp4'
    const filename = advancedJob?.filename ?? `${buildMediaBaseName(context)}-track.${extension}`
    const command =
      tool === 'curl'
        ? buildCurlCommand({ url, filename })
        : buildAria2cCommand({ url, filename })
    const ok = await copyText(command)
    if (ok) onToast(`已复制 ${tool} 命令`)
    else onToast('复制命令失败，请检查剪贴板权限', 'error')
  }

  const scheduleSlicePoll = (runId: number, jobId: string) => {
    const poll = async () => {
      if (runId !== sliceRunIdRef.current || ctx.signal.aborted) return
      try {
        const status = await requestMediaJobStatus(jobId)
        if (runId !== sliceRunIdRef.current) return
        const current = sliceJobRef.current
        if (!current || current.jobId !== jobId) return
        const next: SliceJobState = {
          ...current,
          starting: false,
          status,
          error: status.state === 'error' ? describeJobFailure(status) : null,
        }
        sliceJobRef.current = next
        setSliceJob(next)
        if (status.state === 'done') onToast('区间切片下载已开始')
        if (status.state === 'running') {
          slicePollTimerRef.current = window.setTimeout(() => {
            void poll()
          }, 300)
        } else {
          slicePollTimerRef.current = null
        }
      } catch (error) {
        if (runId !== sliceRunIdRef.current) return
        const current = sliceJobRef.current
        if (!current || current.jobId !== jobId) return
        const info = describeDownloadFailure(error)
        const next: SliceJobState = {
          ...current,
          starting: false,
          error: info,
          status: current.status
            ? {
                ...current.status,
                state: 'error',
                phase: 'error',
                error: info.message,
                errorCode: info.code,
                errorDetails: info.details,
                speedBps: 0,
              }
            : null,
        }
        sliceJobRef.current = next
        setSliceJob(next)
        slicePollTimerRef.current = null
      }
    }
    slicePollTimerRef.current = window.setTimeout(() => {
      void poll()
    }, 250)
  }

  const startSliceDownload = async () => {
    if (hasOtherBusy() || isSimpleJobBusy(simpleJobRef.current)) return
    const plan = slicePreview.plan
    const payload = sliceTrackPayload
    if (
      slicePreview.status !== 'ready' ||
      !plan ||
      !payload ||
      sliceInputError ||
      sliceParsedStart === null ||
      sliceParsedEnd === null
    ) {
      return
    }
    stopSlicePolling()
    sliceRunIdRef.current += 1
    const runId = sliceRunIdRef.current
    const initial: SliceJobState = { jobId: '', starting: true, status: null, error: null }
    sliceJobRef.current = initial
    setSliceJob(initial)
    const filename = `${buildMediaBaseName(context)}-slice-${formatSliceTime(plan.windowStart).replace(/:/g, '-')}-${formatSliceTime(plan.windowEnd).replace(/:/g, '-')}.mp4`
    try {
      const started = await requestMediaJobStart({
        kind: 'slice',
        video: payload.video,
        audio: payload.audio,
        startSec: sliceParsedStart,
        endSec: sliceParsedEnd,
        filename: sanitizeFilename(filename, 'slice.mp4'),
        maxBytes: SIMPLE_MUX_MAX_LIMIT_BYTES,
      })
      if (runId !== sliceRunIdRef.current || ctx.signal.aborted) {
        void requestMediaJobCancel(started.jobId).catch(() => {})
        return
      }
      const running: SliceJobState = {
        jobId: started.jobId,
        starting: false,
        status: null,
        error: null,
      }
      sliceJobRef.current = running
      setSliceJob(running)
      scheduleSlicePoll(runId, started.jobId)
    } catch (error) {
      if (runId !== sliceRunIdRef.current || ctx.signal.aborted || isAbortError(error)) return
      const failed: SliceJobState = {
        jobId: '',
        starting: false,
        status: null,
        error: describeDownloadFailure(error),
      }
      sliceJobRef.current = failed
      setSliceJob(failed)
    }
  }

  const handleCancelSlice = () => {
    const job = sliceJobRef.current
    if (!job) return
    stopSlicePolling()
    sliceRunIdRef.current += 1
    if (job.jobId) void requestMediaJobCancel(job.jobId).catch(() => {})
    const cancelledStatus: MediaJobStatus = job.status
      ? {
          ...job.status,
          state: 'cancelled',
          phase: 'cancelled',
          speedBps: 0,
          error: '已取消',
          errorCode: 'CANCELLED',
        }
      : {
          jobId: job.jobId,
          state: 'cancelled',
          phase: 'cancelled',
          loadedBytes: 0,
          totalBytes: 0,
          speedBps: 0,
          error: '已取消',
          errorCode: 'CANCELLED',
        }
    const next: SliceJobState = { ...job, starting: false, status: cancelledStatus, error: null }
    sliceJobRef.current = next
    setSliceJob(next)
  }

  const handleCancelStream = () => {
    streamAbortRef.current?.abort()
  }

  const startStreamingRemux = async (qn: number, label: string) => {
    if (
      streamRunningRef.current ||
      advancedRunningRef.current ||
      batchRunningRef.current ||
      hasSliceJobBusy() ||
      isSimpleJobBusy(simpleJobRef.current)
    ) {
      return
    }
    const picker = getSaveFilePicker()
    if (!picker || !capabilities.hasFileSystemAccess) {
      onToast(
        '当前环境不支持 File System Access 流式保存；请复制 curl / aria2c 命令外部下载',
        'error',
      )
      return
    }
    const filename = `${buildMediaBaseName(context)}-${sanitizeFilename(label, 'video')}.mp4`
    let handle: FileSystemFileHandle
    try {
      handle = await picker(buildPickerOptions(filename, 'mp4'))
    } catch (error) {
      if (
        isAbortError(error) ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        onToast('已取消保存')
        return
      }
      onToast(`无法创建目标文件：${describeError(error)}`, 'error')
      return
    }
    if (ctx.signal.aborted) return
    streamRunningRef.current = true
    const controller = new AbortController()
    streamAbortRef.current = controller
    const initial: StreamFileJobState = {
      running: true,
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      phase: 'fetching',
      error: null,
      filename,
      qualityQn: qn,
      qualityLabel: label,
    }
    setStreamJob(initial)
    try {
      const fresh = await fetchPlayUrlForContext(ctx, context, qn)
      if (controller.signal.aborted || ctx.signal.aborted) {
        throw new DOMException('已取消', 'AbortError')
      }
      let videoTrack: MediaTrack
      let audioTrack: MediaTrack | null = null
      let direct = false
      if (fresh.hasDash && fresh.videoTracks.some((track) => track.id === qn)) {
        const bestVideo = selectBestVideoTrack(
          fresh.videoTracks.filter((track) => track.id === qn),
        )
        if (!bestVideo) throw new Error(`请求清晰度「${label}」未返回可用视频流`)
        videoTrack = bestVideo
        audioTrack = selectBestAudioTrack(fresh.audioTracks)
      } else if (!fresh.hasDash && fresh.durlTracks.length > 0) {
        videoTrack = fresh.durlTracks[0]!
        direct = true
      } else {
        const actual = listAvailableVideoQualities(fresh).join('、') || '无可用画面流'
        throw new Error(`请求清晰度「${label}」未返回可用视频流；实际返回：${actual}`)
      }
      const filterPcdn = getSettings().filterPcdn
      const videoUrls = buildCdnCandidates(videoTrack.baseUrl, videoTrack.backupUrls, {
        filterPcdn,
      }).map((candidate) => candidate.url)
      if (videoUrls.length === 0) throw new Error('视频流没有可用 CDN 线路')
      const audioUrls = audioTrack
        ? buildCdnCandidates(audioTrack.baseUrl, audioTrack.backupUrls, { filterPcdn }).map(
            (candidate) => candidate.url,
          )
        : []
      if (audioTrack && audioUrls.length === 0) throw new Error('音频流没有可用 CDN 线路')

      if (direct) {
        const result = await runAdvancedTrackDownload({
          trackUrls: videoUrls,
          filename,
          extension: 'mp4',
          handle,
          signal: controller.signal,
          maxBytes: SIMPLE_MUX_MAX_LIMIT_BYTES,
          onProgress: (progress) => {
            if (streamAbortRef.current !== controller) return
            setStreamJob((previous) =>
              previous
                ? {
                    ...previous,
                    loadedBytes: progress.loadedBytes,
                    totalBytes: progress.totalBytes,
                    speedBps: progress.speedBps,
                    phase: progress.phase,
                  }
                : previous,
            )
          },
        })
        if (streamAbortRef.current !== controller || ctx.signal.aborted) return
        if (result.cancelled) {
          setStreamJob((previous) =>
            previous
              ? { ...previous, running: false, phase: 'cancelled', cancelled: true, error: null }
              : previous,
          )
          onToast('已取消保存，未完成文件已清理')
          return
        }
        setStreamJob((previous) =>
          previous
            ? {
                ...previous,
                running: false,
                phase: 'done',
                error: null,
                loadedBytes: previous.totalBytes,
                totalBytes: previous.totalBytes,
                speedBps: 0,
              }
            : previous,
        )
        onToast(`已保存：${filename}`)
        return
      }

      const writable = await handle.createWritable()
      const sink = new FileSystemSeekableSink(writable)
      await streamRemuxToSink({
        video: { urls: videoUrls },
        audio: audioTrack ? { urls: audioUrls } : null,
        sink,
        signal: controller.signal,
        onProgress: (progress) => {
          if (streamAbortRef.current !== controller) return
          setStreamJob((previous) =>
            previous
              ? {
                  ...previous,
                  loadedBytes: progress.loadedBytes,
                  totalBytes: progress.totalBytes,
                  speedBps: progress.speedBps,
                  phase: progress.phase,
                }
              : previous,
          )
        },
      })
      if (streamAbortRef.current !== controller || ctx.signal.aborted) return
      setStreamJob((previous) =>
        previous
          ? {
              ...previous,
              running: false,
              phase: 'done',
              error: null,
              loadedBytes: previous.totalBytes,
              totalBytes: previous.totalBytes,
              speedBps: 0,
            }
          : previous,
      )
      onToast(`已流式保存：${filename}`)
    } catch (error) {
      if (streamAbortRef.current === controller) streamAbortRef.current = null
      if (ctx.signal.aborted || isAbortError(error) || controller.signal.aborted) {
        setStreamJob((previous) =>
          previous
            ? { ...previous, running: false, phase: 'cancelled', cancelled: true, error: null, speedBps: 0 }
            : previous,
        )
        onToast('已取消保存，未完成文件已清理')
        return
      }
      const info = describeDownloadFailure(error)
      setStreamJob((previous) =>
        previous ? { ...previous, running: false, phase: 'error', error: info, speedBps: 0 } : previous,
      )
      onToast(`流式保存失败：${info.message}`, 'error')
    } finally {
      if (streamAbortRef.current === controller) streamAbortRef.current = null
      streamRunningRef.current = false
    }
  }

  const renderSliceStatus = () => {
    if (!sliceJob) return null
    if (sliceJob.error) {
      return (
        <ErrorBox
          info={sliceJob.error}
          onRetry={() => void startSliceDownload()}
        />
      )
    }
    if (sliceJob.starting || !sliceJob.status) {
      return (
        <div className="bilix-status">
          <span className="bilix-spinner" />
          <span>正在解析区间并启动切片任务…</span>
        </div>
      )
    }
    const status = sliceJob.status
    if (status.state === 'running') {
      return (
        <ProgressRow
          phase={status.phase}
          loadedBytes={status.loadedBytes}
          totalBytes={status.totalBytes}
          speedBps={status.speedBps}
          onCancel={handleCancelSlice}
          showCancel
        />
      )
    }
    if (status.state === 'cancelled') {
      return (
        <div className="bilix-note">
          已取消切片下载。
          <button
            type="button"
            className="bilix-link-btn bilix-inline-btn"
            onClick={() => void startSliceDownload()}
          >
            重试
          </button>
        </div>
      )
    }
    if (status.state === 'error') {
      return (
        <ErrorBox
          info={describeJobFailure(status)}
          onRetry={() => void startSliceDownload()}
        />
      )
    }
    return (
      <div className="bilix-note is-success">
        {`区间切片保存已开始${status.downloadId ? `（任务 #${status.downloadId}）` : ''}。`}
      </div>
    )
  }

  const renderSimpleStatus = () => {
    if (streamJob) {
      if (streamJob.running) {
        return (
          <ProgressRow
            phase={streamJob.phase}
            loadedBytes={streamJob.loadedBytes}
            totalBytes={streamJob.totalBytes}
            speedBps={streamJob.speedBps}
            onCancel={handleCancelStream}
            showCancel
          />
        )
      }
      if (streamJob.cancelled) {
        return (
          <div className="bilix-note">
            已取消保存，未完成文件已清理。
            {streamJob.qualityQn != null ? (
              <button
                type="button"
                className="bilix-link-btn bilix-inline-btn"
                onClick={() =>
                  void startStreamingRemux(
                    streamJob.qualityQn!,
                    streamJob.qualityLabel || 'video',
                  )
                }
              >
                重试
              </button>
            ) : null}
          </div>
        )
      }
      if (streamJob.error) {
        return (
          <ErrorBox
            info={streamJob.error}
            onRetry={() => {
              if (streamJob.qualityQn != null) {
                void startStreamingRemux(
                  streamJob.qualityQn,
                  streamJob.qualityLabel || 'video',
                )
              }
            }}
            onSwitchAdvanced={() => setMode('advanced')}
          />
        )
      }
      return (
        <div className="bilix-note is-success">
          {`已流式保存：${streamJob.filename || '大文件'}。`}
        </div>
      )
    }
    if (!simpleJob) return null
    if (simpleJob.error) {
      const isTooLarge = simpleJob.error.code === 'TOO_LARGE'
      return (
        <ErrorBox
          info={simpleJob.error}
          onRetry={() => void startSimpleDownload(simpleJob.qualityQn, simpleJob.qualityLabel)}
          onSwitchAdvanced={() => setMode('advanced')}
          extraActions={
            isTooLarge ? (
              <>
                {capabilities.hasFileSystemAccess ? (
                  <button
                    type="button"
                    className="bilix-btn is-small is-primary"
                    onClick={() =>
                      void startStreamingRemux(simpleJob.qualityQn, simpleJob.qualityLabel)
                    }
                  >
                    流式保存单文件（FSA）
                  </button>
                ) : null}
                <button
                  type="button"
                  className="bilix-btn is-small"
                  onClick={() =>
                    void copySimpleFallbackCommand(
                      simpleJob.qualityQn,
                      simpleJob.qualityLabel,
                      'curl',
                    )
                  }
                >
                  复制 curl 命令
                </button>
                <button
                  type="button"
                  className="bilix-btn is-small"
                  onClick={() =>
                    void copySimpleFallbackCommand(
                      simpleJob.qualityQn,
                      simpleJob.qualityLabel,
                      'aria2c',
                    )
                  }
                >
                  复制 aria2c 命令
                </button>
              </>
            ) : undefined
          }
        />
      )
    }
    if (simpleJob.starting || !simpleJob.status) {
      return (
        <div className="bilix-status">
          <span className="bilix-spinner" />
          <span>{`正在获取「${simpleJob.qualityLabel}」播放流并探测线路…`}</span>
        </div>
      )
    }
    const status = simpleJob.status
    if (status.state === 'running') {
      return (
        <ProgressRow
          phase={status.phase}
          loadedBytes={status.loadedBytes}
          totalBytes={status.totalBytes}
          speedBps={status.speedBps}
          onCancel={handleCancelSimple}
          showCancel
        />
      )
    }
    if (status.state === 'cancelled') {
      return (
        <div className="bilix-note">
          已取消下载。
          <button
            type="button"
            className="bilix-link-btn bilix-inline-btn"
            onClick={() => void startSimpleDownload(simpleJob.qualityQn, simpleJob.qualityLabel)}
          >
            重试
          </button>
        </div>
      )
    }
    if (status.state === 'error' || simpleJob.error) {
      const info = simpleJob.error ?? describeJobFailure(status)
      const isTooLarge = info.code === 'TOO_LARGE'
      return (
        <ErrorBox
          info={info}
          onRetry={() => void startSimpleDownload(simpleJob.qualityQn, simpleJob.qualityLabel)}
          onSwitchAdvanced={() => setMode('advanced')}
          extraActions={
            isTooLarge ? (
              <>
                {capabilities.hasFileSystemAccess ? (
                  <button
                    type="button"
                    className="bilix-btn is-small is-primary"
                    onClick={() =>
                      void startStreamingRemux(simpleJob.qualityQn, simpleJob.qualityLabel)
                    }
                  >
                    流式保存单文件（FSA）
                  </button>
                ) : null}
                <button
                  type="button"
                  className="bilix-btn is-small"
                  onClick={() =>
                    void copySimpleFallbackCommand(
                      simpleJob.qualityQn,
                      simpleJob.qualityLabel,
                      'curl',
                    )
                  }
                >
                  复制 curl 命令
                </button>
                <button
                  type="button"
                  className="bilix-btn is-small"
                  onClick={() =>
                    void copySimpleFallbackCommand(
                      simpleJob.qualityQn,
                      simpleJob.qualityLabel,
                      'aria2c',
                    )
                  }
                >
                  复制 aria2c 命令
                </button>
              </>
            ) : undefined
          }
        />
      )
    }
    return (
      <div className="bilix-note is-success">
        {`「${simpleJob.qualityLabel}」保存已开始${status.downloadId ? `（任务 #${status.downloadId}）` : ''}。`}
      </div>
    )
  }

  const renderAdvancedStatus = () => {
    if (!advancedJob) return null
    if (advancedJob.running) {
      return (
        <ProgressRow
          phase={advancedJob.phase}
          loadedBytes={advancedJob.loadedBytes}
          totalBytes={advancedJob.totalBytes}
          speedBps={advancedJob.speedBps}
          onCancel={handleCancelAdvanced}
          showCancel
        />
      )
    }
    if (advancedJob.cancelled) {
      return (
        <div className="bilix-note">
          已取消下载，目标位置可能残留未完成文件。
          <button
            type="button"
            className="bilix-link-btn bilix-inline-btn"
            onClick={() => void startAdvancedDownload()}
          >
            重试
          </button>
        </div>
      )
    }
    if (advancedJob.phase === 'error' && advancedJob.error) {
      const needsCommand =
        advancedJob.error.code === 'TOO_LARGE' || advancedJob.error.code === 'UNSUPPORTED'
      return (
        <ErrorBox
          info={advancedJob.error}
          onRetry={() => void startAdvancedDownload()}
          onSwitchCdn={cdnCandidates.length > 1 ? cycleCdnAndRetry : undefined}
          extraActions={
            needsCommand ? (
              <>
                <button
                  type="button"
                  className="bilix-btn is-small"
                  onClick={() => void copyAdvancedFallbackCommand('curl')}
                >
                  复制 curl 命令
                </button>
                <button
                  type="button"
                  className="bilix-btn is-small"
                  onClick={() => void copyAdvancedFallbackCommand('aria2c')}
                >
                  复制 aria2c 命令
                </button>
              </>
            ) : undefined
          }
        />
      )
    }
    if (advancedJob.phase === 'done') {
      return (
        <div className="bilix-note is-success">
          {advancedJob.method === 'direct'
            ? `已交给浏览器直下：${advancedJob.filename || '下载任务'}。`
            : advancedJob.method === 'offscreen'
              ? `已交给浏览器保存：${advancedJob.filename || '下载任务'}。`
              : `文件已保存：${advancedJob.filename || '下载任务'}。`}
          {advancedJob.fallbackNote ? ` ${advancedJob.fallbackNote}` : ''}
        </div>
      )
    }
    return null
  }

  return (
    <section className="bilix-section" aria-label="视频下载">
      <div className="bilix-section-head">
        <span className="bilix-section-title">视频下载</span>
        <div className="bilix-segmented" role="group" aria-label="下载模式">
          <button
            type="button"
            className={`bilix-seg-btn${mode === 'simple' ? ' is-active' : ''}`}
            onClick={() => setMode('simple')}
            aria-pressed={mode === 'simple'}
            disabled={anyBusy}
          >
            简单模式
          </button>
          <button
            type="button"
            className={`bilix-seg-btn${mode === 'advanced' ? ' is-active' : ''}`}
            onClick={() => setMode('advanced')}
            aria-pressed={mode === 'advanced'}
            disabled={anyBusy}
          >
            高级模式
          </button>
        </div>
      </div>
      {capabilityHint ? <div className="bilix-note">{capabilityHint}</div> : null}

      {playUrlState.status === 'loading' ? (
        <div className="bilix-status">
          <span className="bilix-spinner" />
          <span>正在获取可用清晰度与音视频轨…</span>
        </div>
      ) : playUrlState.status === 'error' ? (
        <div className="bilix-error-box" role="alert">
          <div className="bilix-error-text">
            {`播放流获取失败：${playUrlState.error || '未知错误'}`}
          </div>
          <div className="bilix-error-actions">
            <button
              type="button"
              className="bilix-btn is-small"
              onClick={() => setReloadToken((value) => value + 1)}
            >
              重试
            </button>
          </div>
        </div>
      ) : data ? (
        <>
          {pgcNote ? <div className="bilix-note">{pgcNote}</div> : null}
          <CollectionBatchSection
            key={`${context.pageKind}:${context.bvid}:${context.aid}:${context.cid}:${context.epId ?? ''}:${context.page}`}
            ctx={ctx}
            context={context}
            onToast={onToast}
            disabled={isSimpleBusy || isAdvancedBusy || isSliceBusy}
            onRunningChange={handleBatchRunningChange}
            qualityOptions={data.qualityOptions}
          />
          {mode === 'simple' ? (
            <div className="bilix-download-pane">
            {data.qualityOptions.length === 0 ? (
              <div className="bilix-note">当前视频未返回可用的清晰度选项。</div>
            ) : (
              <>
                <div
                  className="bilix-inline-hint"
                  title="点击清晰度自动匹配最佳画面与音频并在下载组件内无损混流；超过上限且浏览器支持 File System Access 时自动走单文件流式保存。"
                >
                  <Icon name="info" size={12} />
                  <span>{`自动混流最佳音视频 · 单文件上限 ${formatBytes(settings.downloadThresholdMb * 1024 * 1024)}`}</span>
                </div>
                <div className="bilix-quality-grid" role="group" aria-label="清晰度下载">
                  {data.qualityOptions.map((option) => {
                    const disabled =
                      option.disabled || anyBusy || !capabilities.hasOffscreenDocument
                    const title = option.disabled
                      ? option.disabledReason || '当前清晰度不可用'
                      : !capabilities.hasOffscreenDocument
                        ? '当前浏览器不支持 offscreen 混流下载（Firefox 降级），请使用高级模式或命令回退'
                        : `下载 ${option.label}`
                    return (
                      <button
                        key={option.qn}
                        type="button"
                        className="bilix-quality-btn"
                        disabled={disabled}
                        title={title}
                        aria-label={`下载清晰度 ${option.label}`}
                        onClick={() => void startSimpleDownload(option.qn, option.label)}
                      >
                        <span>{option.shortLabel}</span>
                        {option.superscript ? (
                          <span className="bilix-quality-badge">{option.superscript}</span>
                        ) : null}
                      </button>
                    )
                  })}
                </div>
              </>
            )}
            {renderSimpleStatus()}
            </div>
          ) : (
            <div className="bilix-download-pane">
            {hasDash ? (
              <>
                <div className="bilix-form-grid">
                  <label className="bilix-field">
                    <span className="bilix-field-label">下载内容</span>
                    <select
                      className="bilix-select"
                      value={advancedKind === 'audio' ? 'audio' : 'video'}
                      onChange={(event) =>
                        setAdvancedKind(event.target.value === 'audio' ? 'audio' : 'video')
                      }
                      disabled={anyBusy}
                      aria-label="下载内容"
                    >
                      <option value="video">仅画面（.mp4）</option>
                      <option value="audio" disabled={audioTracks.length === 0}>
                        仅音频（.m4a）
                      </option>
                    </select>
                  </label>
                  <label className="bilix-field">
                    <span className="bilix-field-label">
                      {advancedKind === 'audio' ? '音频轨' : '视频编码轨'}
                    </span>
                    <select
                      className="bilix-select"
                      value={
                        advancedKind === 'audio'
                          ? selectedAudio
                            ? trackKey(selectedAudio)
                            : ''
                          : selectedVideo
                            ? trackKey(selectedVideo)
                            : ''
                      }
                      onChange={(event) => {
                        const nextKey = event.target.value
                        if (advancedKind === 'audio') setSelectedAudioKey(nextKey)
                        else setSelectedVideoKey(nextKey)
                        setSelectedCdnUrl('')
                      }}
                      disabled={anyBusy}
                      aria-label={advancedKind === 'audio' ? '音频轨' : '视频编码轨'}
                    >
                      {(advancedKind === 'audio' ? audioTracks : videoTracks).map((track) => (
                        <option key={trackKey(track)} value={trackKey(track)}>
                          {trackLabel(track, data)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="bilix-field is-wide">
                    <span className="bilix-field-label">CDN 线路</span>
                    <select
                      className="bilix-select"
                      value={activeCdnUrl}
                      onChange={(event) => setSelectedCdnUrl(event.target.value)}
                      disabled={anyBusy || cdnCandidates.length === 0}
                      aria-label="CDN 线路"
                    >
                      {cdnCandidates.map((candidate) => (
                        <option key={candidate.url} value={candidate.url}>
                          {`${candidate.label} · ${candidate.host}`}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="bilix-download-row">
                  <button
                    type="button"
                    className="bilix-btn is-primary"
                    onClick={() => void startAdvancedDownload()}
                    disabled={
                      anyBusy ||
                      advancedUnavailable ||
                      !selectedAdvancedTrack ||
                      cdnCandidates.length === 0
                    }
                  >
                    <Icon name="download" size={14} />
                    <span>
                      {advancedJob?.running
                        ? '下载中…'
                        : advancedKind === 'audio'
                          ? '下载仅音频'
                          : '下载仅画面'}
                    </span>
                  </button>
                  <span className="bilix-hint">
                    {cdnCandidates.length > 0
                      ? `候选 ${cdnCandidates.length} 条${settings.filterPcdn ? '（已过滤 PCDN）' : '（含 PCDN）'}`
                      : '当前轨道没有可用线路'}
                  </span>
                </div>
                {advancedUnavailable ? (
                  <div className="bilix-download-row">
                    <span className="bilix-hint">当前环境缺少 FSA/offscreen，请复制带 Referer 的命令外部下载：</span>
                    <button
                      type="button"
                      className="bilix-btn is-small"
                      onClick={() => void copyAdvancedFallbackCommand('curl')}
                    >
                      复制 curl 命令
                    </button>
                    <button
                      type="button"
                      className="bilix-btn is-small"
                      onClick={() => void copyAdvancedFallbackCommand('aria2c')}
                    >
                      复制 aria2c 命令
                    </button>
                  </div>
                ) : null}
                <div className="bilix-slice-block">
                  <div className="bilix-slice-head">
                    <span className="bilix-slice-title">区间切片</span>
                    <span className="bilix-slice-meta">SegmentBase · sidx</span>
                  </div>
                  {sliceUnavailableReason ? (
                    <div className="bilix-note">{sliceUnavailableReason}</div>
                  ) : (
                    <>
                      <div className="bilix-slice-row">
                        <label className="bilix-field">
                          <span className="bilix-field-label" title="支持 mm:ss、hh:mm:ss 或秒数">起点时间</span>
                          <div className="bilix-time-input-wrap">
                            <input
                              type="text"
                              className="bilix-input"
                              value={sliceStartInput}
                              onChange={(event) => setSliceStartInput(event.target.value)}
                              placeholder="00:10 / 1:05"
                              disabled={anyBusy}
                              aria-label="切片起点时间"
                            />
                            <button
                              type="button"
                              className="bilix-btn is-small"
                              onClick={() => void fillSliceTime('start')}
                              disabled={anyBusy}
                              title="填入当前播放时间"
                            >
                              当前
                            </button>
                          </div>
                        </label>
                        <label className="bilix-field">
                          <span className="bilix-field-label" title="支持 mm:ss、hh:mm:ss 或秒数">终点时间</span>
                          <div className="bilix-time-input-wrap">
                            <input
                              type="text"
                              className="bilix-input"
                              value={sliceEndInput}
                              onChange={(event) => setSliceEndInput(event.target.value)}
                              placeholder="00:20 / 1:15"
                              disabled={anyBusy}
                              aria-label="切片终点时间"
                            />
                            <button
                              type="button"
                              className="bilix-btn is-small"
                              onClick={() => void fillSliceTime('end')}
                              disabled={anyBusy}
                              title="填入当前播放时间"
                            >
                              当前
                            </button>
                          </div>
                        </label>
                      </div>
                      {sliceInputError ? (
                        !sliceStartInput.trim() && !sliceEndInput.trim() ? (
                          <div className="bilix-hint">输入起止时间后解析 sidx，并显示关键帧对齐后的覆盖区间。</div>
                        ) : (
                          <div className="bilix-note is-error">{sliceInputError}</div>
                        )
                      ) : slicePreview.status === 'loading' ? (
                        <div className="bilix-status">
                          <span className="bilix-spinner" />
                          <span>正在解析 sidx 索引并校验关键帧区间…</span>
                        </div>
                      ) : slicePreview.status === 'error' ? (
                        <div className="bilix-note is-error">
                          {`切片索引解析失败：${slicePreview.error || '未知错误'}`}
                        </div>
                      ) : slicePreview.status === 'ready' && slicePreview.plan ? (
                        <div className="bilix-note">
                          {`预计覆盖 ${formatSliceTime(slicePreview.plan.video.startTime)} – ${formatSliceTime(slicePreview.plan.windowEnd)}（视频起点已对齐关键帧 ${formatSliceTime(slicePreview.plan.video.startTime)}，音频自动对齐；需拉取约 ${formatBytes(slicePreview.plan.video.totalBytes + (slicePreview.plan.audio?.totalBytes ?? 0))}）。`}
                        </div>
                      ) : (
                        <div className="bilix-hint">输入起止时间后解析 sidx 并显示关键帧对齐后的真实覆盖区间。</div>
                      )}
                      <div className="bilix-download-row">
                        <button
                          type="button"
                          className="bilix-btn is-primary"
                          onClick={() => void startSliceDownload()}
                          disabled={
                            anyBusy ||
                            slicePreview.status !== 'ready' ||
                            !slicePreview.plan
                          }
                        >
                          <Icon name="download" size={14} />
                          <span>下载切片 MP4</span>
                        </button>
                        <span className="bilix-hint">仅拉取对齐后的分片字节区间并归零时间戳</span>
                      </div>
                      {renderSliceStatus()}
                    </>
                  )}
                </div>
              </>
            ) : directTracks.length > 0 ? (
              <>
                <div className="bilix-note">
                  当前视频仅返回单文件 MP4（durl），可直接下载完整文件（支持 FSA 流式写入；无 FSA 时由下载组件中转，超限时提供命令回退）。
                </div>
                <div className="bilix-download-row">
                  <button
                    type="button"
                    className="bilix-btn is-primary"
                    onClick={() => void startAdvancedDownload()}
                    disabled={anyBusy || advancedUnavailable}
                  >
                    <Icon name="download" size={14} />
                    <span>{advancedJob?.running ? '下载中…' : '下载单文件 MP4'}</span>
                  </button>
                  <span className="bilix-hint">仅音视频混流在此视频不可用</span>
                </div>
                {advancedUnavailable ? (
                  <div className="bilix-download-row">
                    <span className="bilix-hint">当前环境缺少 FSA/offscreen，请复制带 Referer 的命令外部下载：</span>
                    <button
                      type="button"
                      className="bilix-btn is-small"
                      onClick={() => void copyAdvancedFallbackCommand('curl')}
                    >
                      复制 curl 命令
                    </button>
                    <button
                      type="button"
                      className="bilix-btn is-small"
                      onClick={() => void copyAdvancedFallbackCommand('aria2c')}
                    >
                      复制 aria2c 命令
                    </button>
                  </div>
                ) : null}
                <div className="bilix-slice-block">
                  <div className="bilix-note">
                    区间切片不可用：当前视频仅返回 durl 单文件，缺少 SegmentBase/sidx 索引；请使用上方完整下载。
                  </div>
                </div>
              </>
            ) : (
              <div className="bilix-note is-error">当前视频未返回可下载的媒体流。</div>
            )}
            {renderAdvancedStatus()}
            </div>
          )}
        </>
      ) : null}
    </section>
  )
}
