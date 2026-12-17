import { useEffect, useMemo, useRef, useState } from 'react'
import { describeError, isAbortError } from '../../core/api/errors'
import {
  requestMediaJobCancel,
  requestMediaJobStart,
  requestMediaJobStatus,
} from '../../core/api/transport'
import { detectCapabilities } from '../../core/capabilities'
import { buildCdnCandidates } from '../../core/media/cdn'
import { formatBytes } from '../../core/media/download'
import {
  qualityLabelFor,
  selectBestAudioTrack,
  type MediaTrack,
  type QualityOption,
} from '../../core/media/playurl'
import {
  buildBatchFileBaseName,
  type CollectionData,
  type CollectionItem,
} from '../../core/runtime/collection'
import type { FeatureContext } from '../../core/runtime/featureScope'
import type { VideoPageContext } from '../../core/runtime/pageContext'
import { getSettings, updateSettings, type DownloadNamingMode } from '../../core/storage/settings'
import { sanitizeFilename } from '../../core/utils/url'
import { Icon } from '../../ui/icons'
import { useBilixSettings } from '../../ui/useSettings'
import type { ShowToast } from '../toolbox/types'
import {
  collectionKindLabel,
  fetchPlayUrlForCollectionItem,
  loadCurrentCollection,
  loadRemainingPlaylistItems,
  parsePlaylistRouteId,
  selectBatchVideoTrack,
} from './collectionLoader'
import { isExpiredMediaError } from './jobGuards'
import { describeDownloadFailure, describeJobFailure } from './mediaErrors'

interface CollectionBatchSectionProps {
  ctx: FeatureContext
  context: VideoPageContext
  onToast: ShowToast
  disabled: boolean
  onRunningChange: (running: boolean) => void
  qualityOptions: readonly QualityOption[]
}

type CollectionLoadState =
  | { status: 'loading' }
  | { status: 'ready'; collection: CollectionData | null }
  | { status: 'error'; error: string }

type ItemRunState = 'pending' | 'running' | 'done' | 'error' | 'cancelled'

interface ItemRunProgress {
  state: ItemRunState
  phase?: string
  loadedBytes?: number
  totalBytes?: number
  speedBps?: number
  message?: string
}

interface RunStats {
  total: number
  completed: number
  failed: number
}

function formatDuration(sec: number): string {
  if (!Number.isFinite(sec) || sec <= 0) return ''
  const total = Math.round(sec)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const seconds = total % 60
  const pad = (value: number) => String(value).padStart(2, '0')
  return hours > 0 ? `${hours}:${pad(minutes)}:${pad(seconds)}` : `${minutes}:${pad(seconds)}`
}

function qualityOptionText(option: QualityOption): string {
  const label = option.label.trim() || option.shortLabel
  const superscript = option.superscript.trim()
  if (!superscript || label.includes(superscript)) return label
  return `${label} ${superscript}`
}

function phaseLabel(phase: string | undefined): string {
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
      return '等待中'
  }
}

function delayWithSignal(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new DOMException('已取消', 'AbortError'))
      return
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      window.clearTimeout(timer)
      reject(new DOMException('已取消', 'AbortError'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

function abortError(): DOMException {
  return new DOMException('已取消', 'AbortError')
}

function matchesCurrentItem(item: CollectionItem, context: VideoPageContext): boolean {
  if (context.pageKind === 'bangumi' && context.epId) {
    return item.epId === context.epId
  }
  return item.cid === context.cid
}

function itemStatusText(progress: ItemRunProgress | undefined): string {
  if (!progress) return ''
  if (progress.state === 'running') {
    const base = phaseLabel(progress.phase)
    const status = progress.phase === 'fetching' && (progress.totalBytes ?? 0) > 0
      ? `${base} ${Math.min(100, Math.round(((progress.loadedBytes ?? 0) / (progress.totalBytes ?? 1)) * 100))}%`
      : base
    return status
  }
  if (progress.state === 'pending') return '等待'
  if (progress.state === 'done') return '已完成'
  if (progress.state === 'error') return '失败'
  return '已取消'
}

export function CollectionBatchSection({
  ctx,
  context,
  onToast,
  disabled,
  onRunningChange,
  qualityOptions,
}: CollectionBatchSectionProps) {
  const settings = useBilixSettings()
  const capabilities = useMemo(() => detectCapabilities(), [])
  const [reloadToken, setReloadToken] = useState(0)
  const [loadState, setLoadState] = useState<CollectionLoadState>({ status: 'loading' })
  const [loadingMore, setLoadingMore] = useState(false)
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
  const [itemProgress, setItemProgress] = useState<Record<string, ItemRunProgress>>({})
  const [running, setRunning] = useState(false)
  const [runStats, setRunStats] = useState<RunStats | null>(null)
  const [selectedQn, setSelectedQn] = useState<number>(() => qualityOptions.find((o) => !o.disabled)?.qn ?? qualityOptions[0]?.qn ?? 127)

  const runningRef = useRef(false)
  const disabledRef = useRef(disabled)
  const queueAbortRef = useRef<AbortController | null>(null)
  const loadMoreAbortRef = useRef<AbortController | null>(null)
  const activeJobIdRef = useRef<string | null>(null)

  const identityKey = `${ctx.route.identityKey}:${context.aid}:${context.cid}:${context.epId ?? ''}:${context.page}`

  useEffect(() => {
    disabledRef.current = disabled
  }, [disabled])

  const enabledQualities = useMemo(
    () => qualityOptions.filter((option) => !option.disabled),
    [qualityOptions],
  )
  const fallbackQn = enabledQualities[0]?.qn ?? qualityOptions[0]?.qn ?? 127

  useEffect(() => {
    if (!enabledQualities.some((option) => option.qn === selectedQn)) {
      setSelectedQn(fallbackQn)
    }
  }, [enabledQualities, fallbackQn, selectedQn])

  useEffect(() => {
    const controller = new AbortController()
    runningRef.current = false
    queueAbortRef.current?.abort()
    queueAbortRef.current = null
    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = null
    if (activeJobIdRef.current) {
      void requestMediaJobCancel(activeJobIdRef.current).catch(() => {})
      activeJobIdRef.current = null
    }
    onRunningChange(false)
    setSelectedIds(new Set())
    setItemProgress({})
    setRunStats(null)
    setLoadingMore(false)
    setRunning(false)
    setLoadState({ status: 'loading' })

    let active = true
    loadCurrentCollection(ctx.api, ctx.route, context, controller.signal)
      .then((collection) => {
        if (!active || controller.signal.aborted) return
        setLoadState({ status: 'ready', collection })
        if (!collection || collection.items.length === 0) return
        const current =
          collection.items.find((item) => matchesCurrentItem(item, context)) ??
          collection.items[0]
        setSelectedIds(new Set(current ? [current.id] : []))
      })
      .catch((error: unknown) => {
        if (!active || controller.signal.aborted || isAbortError(error)) return
        setLoadState({ status: 'error', error: describeDownloadFailure(error).message })
      })

    return () => {
      active = false
      controller.abort()
      queueAbortRef.current?.abort()
      queueAbortRef.current = null
      loadMoreAbortRef.current?.abort()
      loadMoreAbortRef.current = null
      if (activeJobIdRef.current) {
        void requestMediaJobCancel(activeJobIdRef.current).catch(() => {})
        activeJobIdRef.current = null
      }
      runningRef.current = false
      onRunningChange(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [identityKey, reloadToken, ctx.api])

  const collection = loadState.status === 'ready' ? loadState.collection : null
  const items = collection?.items ?? []
  const selectedItems = useMemo(
    () => items.filter((item) => selectedIds.has(item.id)),
    [items, selectedIds],
  )
  const failedItems = useMemo(
    () => items.filter((item) => itemProgress[item.id]?.state === 'error'),
    [items, itemProgress],
  )

  const toggleItem = (id: string) => {
    if (running) return
    setSelectedIds((previous) => {
      const next = new Set(previous)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  const handleSelectAll = () => {
    if (running) return
    setSelectedIds(new Set(items.map((item) => item.id)))
  }

  const handleClearSelection = () => {
    if (running) return
    setSelectedIds(new Set())
  }

  const handleLoadMore = async () => {
    if (!collection || collection.kind !== 'playlist' || !collection.hasMore || loadingMore) return
    const playlistId = parsePlaylistRouteId(ctx.route)
    if (!playlistId) return
    const controller = new AbortController()
    loadMoreAbortRef.current?.abort()
    loadMoreAbortRef.current = controller
    setLoadingMore(true)
    try {
      const next = await loadRemainingPlaylistItems(ctx.api, playlistId, collection, controller.signal)
      if (controller.signal.aborted) return
      setLoadState({ status: 'ready', collection: next })
    } catch (error) {
      if (!controller.signal.aborted && !isAbortError(error)) {
        onToast(`加载合集列表失败：${describeError(error)}`, 'error')
      }
    } finally {
      if (loadMoreAbortRef.current === controller) {
        loadMoreAbortRef.current = null
        setLoadingMore(false)
      }
    }
  }

  const patchItem = (id: string, patch: Partial<ItemRunProgress>) => {
    setItemProgress((previous) => ({
      ...previous,
      [id]: {
        ...(previous[id] ?? (patch.state === 'error' || patch.state === 'cancelled' ? {} : { state: 'pending' })),
        ...patch,
      } as ItemRunProgress,
    }))
  }

  const downloadOneItem = async (
    item: CollectionItem,
    collectionData: CollectionData,
    selectedCount: number,
    signal: AbortSignal,
  ): Promise<string> => {
    for (let attempt = 0; attempt < 2; attempt += 1) {
      if (signal.aborted) throw abortError()
      let startedJobId: string | null = null
      let retryable = false
      try {
        const parsed = await fetchPlayUrlForCollectionItem(ctx.api, item, selectedQn)
        if (signal.aborted) throw abortError()

        let kind: 'mux' | 'direct'
        let videoTrack: MediaTrack
        let audioTrack: MediaTrack | null = null
        const chosen = selectBatchVideoTrack(parsed, selectedQn)
        if (parsed.hasDash && chosen) {
          videoTrack = chosen
          audioTrack = selectBestAudioTrack(parsed.audioTracks)
          kind = 'mux'
        } else if (!parsed.hasDash && parsed.durlTracks.length > 0 && parsed.videoTracks.length === 0) {
          videoTrack = parsed.durlTracks[0]!
          kind = 'direct'
        } else {
          throw new Error(
            `未返回可用视频流（可用清晰度：${parsed.qualityOptions.map((o) => qualityOptionText(o)).join('、') || '无'}）`,
          )
        }
        const actualLabel = kind === 'direct' ? '单文件' : qualityLabelFor(parsed, videoTrack.id)

        const latestSettings = getSettings()
        const videoCandidates = buildCdnCandidates(videoTrack.baseUrl, videoTrack.backupUrls, {
          filterPcdn: latestSettings.filterPcdn,
        })
        if (videoCandidates.length === 0) throw new Error('视频流没有可用 CDN 线路')
        const audioCandidates =
          kind === 'mux' && audioTrack
            ? buildCdnCandidates(audioTrack.baseUrl, audioTrack.backupUrls, {
                filterPcdn: latestSettings.filterPcdn,
              })
            : []
        if (kind === 'mux' && audioTrack && audioCandidates.length === 0) {
          throw new Error('音频流没有可用 CDN 线路')
        }

        const baseName = buildBatchFileBaseName({
          itemTitle: item.title,
          collectionTitle: collectionData.title,
          mode: latestSettings.downloadNamingMode,
          selectedCount,
          order: item.order,
          totalCount: collectionData.totalCount,
        })
        const filename = `${baseName}-${sanitizeFilename(actualLabel, 'video')}.mp4`
        const started = await requestMediaJobStart({
          kind,
          videoUrls: videoCandidates.map((candidate) => candidate.url),
          audioUrls:
            kind === 'mux' && audioTrack
              ? audioCandidates.map((candidate) => candidate.url)
              : undefined,
          filename,
          maxBytes: latestSettings.downloadThresholdMb * 1024 * 1024,
        })
        startedJobId = started.jobId
        activeJobIdRef.current = started.jobId

        for (;;) {
          if (signal.aborted) throw abortError()
          const status = await requestMediaJobStatus(started.jobId)
          if (signal.aborted) throw abortError()
          if (status.state === 'running') {
            patchItem(item.id, {
              state: 'running',
              phase: status.phase,
              loadedBytes: status.loadedBytes,
              totalBytes: status.totalBytes,
              speedBps: status.speedBps,
            })
            await delayWithSignal(300, signal)
            continue
          }
          if (status.state === 'done') {
            patchItem(item.id, {
              state: 'done',
              phase: 'done',
              loadedBytes: status.totalBytes,
              totalBytes: status.totalBytes,
              speedBps: 0,
              message: filename,
            })
            return filename
          }
          if (status.state === 'cancelled') {
            throw abortError()
          }
          const failure = describeJobFailure(status)
          if (attempt === 0 && isExpiredMediaError(failure.message)) {
            retryable = true
            break
          }
          throw new Error(failure.message)
        }
      } catch (error) {
        if (isAbortError(error) || signal.aborted) {
          if (startedJobId) void requestMediaJobCancel(startedJobId).catch(() => {})
          throw abortError()
        }
        const message = error instanceof Error ? error.message : String(error)
        if (attempt === 0 && isExpiredMediaError(message)) {
          retryable = true
        } else {
          if (startedJobId) void requestMediaJobCancel(startedJobId).catch(() => {})
          throw error
        }
      } finally {
        activeJobIdRef.current = null
        if (retryable && startedJobId) {
          await requestMediaJobCancel(startedJobId).catch(() => {})
        }
      }
      if (!retryable) break
      await delayWithSignal(300, signal)
    }
    throw new Error('下载失败')
  }

  const startBatch = async (targetItems: CollectionItem[]) => {
    if (!collection || runningRef.current) return
    if (targetItems.length === 0) {
      onToast('请先选择要下载的合集条目', 'error')
      return
    }
    if (!capabilities.hasOffscreenDocument) {
      onToast('当前浏览器不支持 offscreen 下载组件，无法批量下载合集', 'error')
      return
    }
    if (disabledRef.current) {
      onToast('当前有其他下载任务正在进行，请等待完成或取消后再试', 'error')
      return
    }
    const controller = new AbortController()
    queueAbortRef.current = controller
    runningRef.current = true
    setRunning(true)
    onRunningChange(true)
    setRunStats({ total: targetItems.length, completed: 0, failed: 0 })
    setItemProgress((previous) => {
      const next = { ...previous }
      for (const item of targetItems) next[item.id] = { state: 'pending' }
      return next
    })
    let completed = 0
    let failed = 0
    let cancelled = false
    const selectedCount = targetItems.length
    try {
      for (let index = 0; index < targetItems.length; index += 1) {
        if (controller.signal.aborted) {
          cancelled = true
          break
        }
        const item = targetItems[index]!
        patchItem(item.id, { state: 'running', phase: 'fetching' })
        try {
          await downloadOneItem(item, collection, selectedCount, controller.signal)
          completed += 1
          setRunStats({ total: targetItems.length, completed, failed })
        } catch (error) {
          if (controller.signal.aborted || isAbortError(error)) {
            cancelled = true
            patchItem(item.id, { state: 'cancelled', message: '已取消' })
            break
          }
          failed += 1
          const info = describeDownloadFailure(error)
          patchItem(item.id, { state: 'error', message: info.message })
          setRunStats({ total: targetItems.length, completed, failed })
        }
        if (index + 1 < targetItems.length && !controller.signal.aborted) {
          try {
            await delayWithSignal(450, controller.signal)
          } catch {
            cancelled = true
            break
          }
        }
      }
    } finally {
      const stillAborted = controller.signal.aborted
      if (stillAborted) cancelled = true
      if (cancelled) {
        setItemProgress((previous) => {
          const next = { ...previous }
          for (const item of targetItems) {
            const state = next[item.id]
            if (!state || state.state === 'pending') {
              next[item.id] = { state: 'cancelled', message: '已取消' }
            }
          }
          return next
        })
      }
      queueAbortRef.current = null
      activeJobIdRef.current = null
      runningRef.current = false
      setRunning(false)
      onRunningChange(false)
      if (cancelled) {
        onToast(`已取消合集下载（已完成 ${completed} 项）`)
      } else if (failed > 0) {
        onToast(`合集下载完成：成功 ${completed} 项，失败 ${failed} 项`, 'error')
      } else {
        onToast(`合集下载完成：共 ${completed} 项`)
      }
    }
  }

  const handleCancelBatch = () => {
    queueAbortRef.current?.abort()
    const jobId = activeJobIdRef.current
    if (jobId) void requestMediaJobCancel(jobId).catch(() => {})
  }

  const handleRetryFailed = () => {
    if (failedItems.length === 0) return
    void startBatch(failedItems)
  }

  if (loadState.status === 'loading') {
    return null
  }

  if (loadState.status === 'error') {
    const showError =
      ctx.route.pageKind !== 'video' || context.pageCount > 1
    if (!showError) return null
    return (
      <div className="bilix-batch-block" aria-label="合集下载">
        <div className="bilix-batch-head">
          <span className="bilix-section-title">合集下载</span>
        </div>
        <div className="bilix-note is-error">
          {`合集列表加载失败：${loadState.error}`}
          <button
            type="button"
            className="bilix-link-btn bilix-inline-btn"
            onClick={() => setReloadToken((value) => value + 1)}
          >
            重试
          </button>
        </div>
      </div>
    )
  }

  if (!collection) return null
  if (collection.items.length === 0) {
    if (collection.kind === 'watchlater') {
      return (
        <div className="bilix-batch-block" aria-label="合集下载">
          <div className="bilix-batch-head">
            <span className="bilix-section-title">稍后再看</span>
          </div>
          <div className="bilix-note">稍后再看列表为空。</div>
        </div>
      )
    }
    return null
  }

  const completedInRun = runStats?.completed ?? 0
  const failedInRun = runStats?.failed ?? 0
  const totalInRun = runStats?.total ?? 0
  const processedInRun = completedInRun + failedInRun
  const progressPercent = totalInRun > 0 ? Math.min(100, Math.round((processedInRun / totalInRun) * 100)) : 0
  const namingMode: DownloadNamingMode = settings.downloadNamingMode
  const selectedQuality = qualityOptions.find((option) => option.qn === selectedQn)
  const previewItem = selectedItems[0] ?? items[0]
  const previewQualityLabel = selectedQuality?.label || selectedQuality?.shortLabel || '清晰度'
  const previewFilename = previewItem
    ? `${buildBatchFileBaseName({
        itemTitle: previewItem.title,
        collectionTitle: collection.title,
        mode: namingMode,
        selectedCount: Math.max(1, selectedItems.length),
        order: previewItem.order,
        totalCount: collection.totalCount,
      })}-${sanitizeFilename(previewQualityLabel, 'video')}.mp4`
    : ''
  const canStart =
    !running &&
    !disabled &&
    capabilities.hasOffscreenDocument &&
    selectedItems.length > 0 &&
    enabledQualities.length > 0
  const showLoadMore =
    collection.kind === 'playlist' &&
    collection.hasMore &&
    collection.items.length < collection.totalCount

  return (
    <div className="bilix-batch-block" aria-label="合集下载">
      <div className="bilix-batch-head">
        <div className="bilix-batch-title-wrap">
          <span className="bilix-section-title">合集下载</span>
          <span className="bilix-batch-kind">{collectionKindLabel(collection.kind)}</span>
        </div>
        <span className="bilix-batch-count" title={collection.title}>
          {`${collection.items.length}${collection.totalCount > collection.items.length ? ` / ${collection.totalCount}` : ''} 项`}
        </span>
      </div>
      <div className="bilix-batch-source" title={collection.title}>{collection.title}</div>

      <div className="bilix-batch-controls">
        <label className="bilix-batch-control">
          <span>命名</span>
          <select
            className="bilix-select bilix-batch-select"
            value={namingMode}
            onChange={(event) => {
              const value = event.target.value
              if (value === 'video' || value === 'collection') {
                void updateSettings({ downloadNamingMode: value })
              }
            }}
            disabled={running}
            aria-label="合集下载文件命名方式"
          >
            <option value="video">视频标题</option>
            <option value="collection">合集名称</option>
          </select>
        </label>
        <label className="bilix-batch-control">
          <span>清晰度</span>
          <select
            className="bilix-select bilix-batch-select"
            value={String(selectedQn)}
            onChange={(event) => {
              const value = Number(event.target.value)
              if (Number.isFinite(value)) setSelectedQn(value)
            }}
            disabled={running || qualityOptions.length === 0}
            aria-label="合集下载清晰度"
          >
            {qualityOptions.map((option) => (
              <option key={option.qn} value={String(option.qn)} disabled={option.disabled}>
                {qualityOptionText(option)}
              </option>
            ))}
          </select>
        </label>
      </div>
      <div className="bilix-hint">
        {namingMode === 'collection'
          ? '使用合集名称：单项下载用合集名，多项下载自动追加序号（如 合集名-01）。'
          : '使用视频标题：每个条目按自身标题命名。'}
      </div>
      {previewFilename ? (
        <div
          className="bilix-batch-preview"
          title="示例按当前所选清晰度生成；实际文件名会随条目可用清晰度自动调整"
        >
          {`示例文件名：${previewFilename}`}
        </div>
      ) : null}

      <div className="bilix-batch-toolbar">
        <div className="bilix-batch-toolbar-actions">
          <button
            type="button"
            className="bilix-btn is-small"
            onClick={handleSelectAll}
            disabled={running || items.length === 0}
          >
            全选
          </button>
          <button
            type="button"
            className="bilix-btn is-small"
            onClick={handleClearSelection}
            disabled={running || selectedIds.size === 0}
          >
            取消全选
          </button>
          {showLoadMore ? (
            <button
              type="button"
              className="bilix-btn is-small"
              onClick={() => void handleLoadMore()}
              disabled={running || loadingMore || disabled}
            >
              {loadingMore ? '加载中…' : `加载全部（${collection.totalCount - collection.items.length}）`}
            </button>
          ) : null}
        </div>
        <span className="bilix-batch-selected">{`已选 ${selectedItems.length}`}</span>
      </div>

      <div className="bilix-batch-list" role="group" aria-label="合集条目">
        {items.map((item) => {
          const progress = itemProgress[item.id]
          const checked = selectedIds.has(item.id)
          const statusText = itemStatusText(progress)
          const durationText = formatDuration(item.durationSec)
          const isError = progress?.state === 'error'
          return (
            <label
              key={item.id}
              className={`bilix-batch-item${checked ? ' is-selected' : ''}${progress?.state === 'running' ? ' is-running' : ''}${isError ? ' is-error' : ''}`}
              title={progress?.message || item.title}
            >
              <input
                type="checkbox"
                checked={checked}
                onChange={() => toggleItem(item.id)}
                disabled={running}
                aria-label={`选择第 ${item.order} 项 ${item.title}`}
              />
              <span className="bilix-batch-index">{String(item.order)}</span>
              <span className="bilix-batch-item-main">
                <span className="bilix-batch-item-title">{item.title}</span>
                {progress?.message && progress.state === 'error' ? (
                  <span className="bilix-batch-item-error">{progress.message}</span>
                ) : null}
              </span>
              {durationText ? <span className="bilix-batch-duration">{durationText}</span> : null}
              {statusText ? (
                <span className={`bilix-batch-status${isError ? ' is-error' : progress?.state === 'done' ? ' is-done' : ''}`}>
                  {statusText}
                </span>
              ) : null}
            </label>
          )
        })}
      </div>
      {!loadingMore && !collection.hasMore && collection.totalCount > collection.items.length ? (
        <div className="bilix-hint">
          {`已过滤 ${collection.totalCount - collection.items.length} 个不可用条目（接口未返回或已失效）。`}
        </div>
      ) : null}

      {runStats && totalInRun > 0 ? (
        <div className="bilix-progress-block" aria-live="polite">
          <div className="bilix-progress-head">
            <span className="bilix-progress-phase">
              {running ? (
                <>
                  <span className="bilix-spinner" />
                  <span>{`正在下载合集（${processedInRun}/${totalInRun}）`}</span>
                </>
              ) : (
                <span>{`本次合集任务：成功 ${completedInRun} 项，失败 ${failedInRun} 项`}</span>
              )}
            </span>
            <span className="bilix-progress-meta">{`${progressPercent}%`}</span>
          </div>
          <div className="bilix-progress">
            <div className="bilix-progress-fill" style={{ width: `${progressPercent}%` }} />
          </div>
        </div>
      ) : null}

      <div className="bilix-download-row">
        <button
          type="button"
          className="bilix-btn is-primary"
          onClick={() => void startBatch(selectedItems)}
          disabled={!canStart}
          title={
            enabledQualities.length === 0
              ? '当前没有可用清晰度'
              : selectedItems.length === 0
                ? '请选择条目'
                : `使用 ${selectedQuality ? qualityOptionText(selectedQuality) : '当前清晰度'} 下载 ${selectedItems.length} 项`
          }
        >
          <Icon name="download" size={14} />
          <span>{`下载选中（${selectedItems.length}）`}</span>
        </button>
        {running ? (
          <button
            type="button"
            className="bilix-btn"
            onClick={handleCancelBatch}
            aria-label="取消合集下载任务"
          >
            取消任务
          </button>
        ) : null}
        {!running && failedItems.length > 0 ? (
          <button
            type="button"
            className="bilix-btn"
            onClick={handleRetryFailed}
            disabled={disabled}
          >
            {`重试失败项（${failedItems.length}）`}
          </button>
        ) : null}
      </div>
      <div className="bilix-hint">
        {capabilities.hasOffscreenDocument
          ? `依次下载所选条目（简单模式自动混流；单文件超过 ${formatBytes(settings.downloadThresholdMb * 1024 * 1024)} 时会按失败提示单独处理）。`
          : '当前浏览器不支持 offscreen 下载组件（Firefox 降级），合集批量下载不可用；请使用高级模式或命令回退。'}
      </div>
    </div>
  )
}
