import { isAbortError } from '../../core/api/errors'
import {
  requestMediaJobCancel,
  requestMediaJobStart,
  requestMediaJobStatus,
} from '../../core/api/transport'
import {
  errorMessageOf,
  fetchRangeBytes,
  MEDIA_CHUNK_SIZE,
  MediaDownloadError,
  type MediaErrorCode,
} from '../../core/media/download'

export type AdvancedProgressPhase = 'fetching' | 'saving' | 'done' | 'cancelled'

export interface AdvancedDownloadProgress {
  phase: AdvancedProgressPhase
  loadedBytes: number
  totalBytes: number
  speedBps: number
}

export interface AdvancedDownloadOptions {
  trackUrls: string[]
  filename: string
  extension: 'mp4' | 'm4a'
  handle: FileSystemFileHandle | null
  signal: AbortSignal
  maxBytes: number
  onProgress?: (progress: AdvancedDownloadProgress) => void
}

export interface AdvancedDownloadResult {
  method: 'fsa' | 'direct' | 'offscreen'
  downloadId?: number
  cancelled?: boolean
  fallbackReason?: string
}

interface SaveFilePickerOptionsLike {
  suggestedName?: string
  types?: Array<{ description?: string; accept: Record<string, string[]> }>
  excludeAcceptAllOption?: boolean
}

type SaveFilePickerFn = (options?: SaveFilePickerOptionsLike) => Promise<FileSystemFileHandle>

export function getSaveFilePicker(): SaveFilePickerFn | null {
  const picker = (window as unknown as { showSaveFilePicker?: SaveFilePickerFn }).showSaveFilePicker
  if (typeof picker !== 'function') return null
  return picker.bind(window)
}

export function buildPickerOptions(filename: string, extension: 'mp4' | 'm4a'): SaveFilePickerOptionsLike {
  if (extension === 'm4a') {
    return {
      suggestedName: filename,
      types: [{ description: 'M4A 音频', accept: { 'audio/mp4': ['.m4a'] } }],
    }
  }
  return {
    suggestedName: filename,
    types: [{ description: 'MP4 视频', accept: { 'video/mp4': ['.mp4'] } }],
  }
}

function speedOf(loaded: number, startedAt: number): number {
  const elapsed = (performance.now() - startedAt) / 1000
  return elapsed > 0.05 ? loaded / elapsed : 0
}

/**
 * 小/中体积单轨降级：由 offscreen 直接 Range 拉流（带 DNR Referer）并生成 blobUrl，
 * 再交给 background 的 chrome.downloads.download 保存。
 * 超过阈值或缺少 offscreen 时不再发起必然 403 的裸 URL 直下，改为明确提示并提供命令回退。
 */
async function runOffscreenFallbackDownload(
  options: AdvancedDownloadOptions,
  urls: string[],
): Promise<AdvancedDownloadResult> {
  const mimeType = options.extension === 'm4a' ? 'audio/mp4' : 'video/mp4'
  let jobId: string | null = null
  try {
    const started = await requestMediaJobStart({
      kind: 'direct',
      videoUrls: urls,
      filename: options.filename,
      maxBytes: options.maxBytes,
      mimeType,
    })
    jobId = started.jobId
  } catch (error) {
    if (isAbortError(error) || options.signal.aborted) {
      throw new DOMException('已取消', 'AbortError')
    }
    throw new MediaDownloadError(
      'UNSUPPORTED',
      `当前环境无法使用 offscreen 下载组件（${errorMessageOf(error)}）；浏览器直链下载不携带 Referer 会触发 403，请复制 curl / aria2c 命令外部下载。`,
      { urls, filename: options.filename },
    )
  }

  const onAbort = () => {
    if (jobId) void requestMediaJobCancel(jobId).catch(() => {})
  }
  options.signal.addEventListener('abort', onAbort, { once: true })
  try {
    for (;;) {
      if (options.signal.aborted) {
        throw new DOMException('已取消', 'AbortError')
      }
      const status = await requestMediaJobStatus(jobId)
      if (options.signal.aborted) {
        throw new DOMException('已取消', 'AbortError')
      }
      if (status.state === 'running') {
        options.onProgress?.({
          phase: status.phase === 'saving' ? 'saving' : 'fetching',
          loadedBytes: status.loadedBytes,
          totalBytes: status.totalBytes,
          speedBps: status.speedBps,
        })
        await new Promise<void>((resolve) => {
          window.setTimeout(resolve, 250)
        })
        continue
      }
      if (status.state === 'cancelled') {
        throw new DOMException('已取消', 'AbortError')
      }
      if (status.state === 'error') {
        if (status.errorCode === 'TOO_LARGE') {
          throw new MediaDownloadError(
            'TOO_LARGE',
            '媒体体积超过单轨中转保存上限，当前环境不支持文件系统直写（FSA）；请复制 curl / aria2c 命令在外部下载，或在 Chromium 窗口环境使用 FSA 流式保存。',
            { urls, filename: options.filename, details: status.errorDetails },
          )
        }
        const code = (status.errorCode || 'FETCH_FAILED') as MediaErrorCode
        throw new MediaDownloadError(code, status.error || '单轨下载失败', status.errorDetails)
      }
      options.onProgress?.({
        phase: 'done',
        loadedBytes: status.totalBytes,
        totalBytes: status.totalBytes,
        speedBps: 0,
      })
      return { method: 'offscreen', downloadId: status.downloadId }
    }
  } catch (error) {
    if (jobId && (isAbortError(error) || options.signal.aborted)) {
      void requestMediaJobCancel(jobId).catch(() => {})
    }
    if (isAbortError(error) || options.signal.aborted) {
      throw new DOMException('已取消', 'AbortError')
    }
    throw error
  } finally {
    options.signal.removeEventListener('abort', onAbort)
  }
}

export async function runAdvancedTrackDownload(
  options: AdvancedDownloadOptions,
): Promise<AdvancedDownloadResult> {
  const urls = options.trackUrls.filter((url) => typeof url === 'string' && url.startsWith('https://'))
  if (urls.length === 0) {
    throw new MediaDownloadError('FETCH_FAILED', '没有可用的媒体线路')
  }
  if (!options.handle) {
    return runOffscreenFallbackDownload(options, urls)
  }

  const writable = await options.handle.createWritable()
  let offset = 0
  let totalBytes = 0
  let probed = false
  let candidateIndex = 0
  const startedAt = performance.now()

  try {
    while (!probed || offset < totalBytes) {
      const requestedEnd = probed
        ? Math.min(offset + MEDIA_CHUNK_SIZE - 1, totalBytes - 1)
        : offset + MEDIA_CHUNK_SIZE - 1
      let chunk: Uint8Array | null = null
      let lastError: unknown = null
      let attempts = 0
      while (attempts < urls.length) {
        const index = (candidateIndex + attempts) % urls.length
        try {
          const result = await fetchRangeBytes(urls[index]!, offset, requestedEnd, options.signal)
          if (!probed) {
            const total = result.contentRange.total
            if (!total || total <= 0) {
              throw new MediaDownloadError('EMPTY_MEDIA', '媒体文件为空')
            }
            totalBytes = total
            probed = true
          }
          candidateIndex = index
          chunk = result.bytes
          break
        } catch (error) {
          if (isAbortError(error) || options.signal.aborted) throw error
          lastError = error
          attempts += 1
        }
      }
      if (!chunk) {
        throw new MediaDownloadError(
          'FETCH_FAILED',
          `流式拉取失败（位置 ${offset}，已尝试 ${urls.length} 条线路）：${errorMessageOf(lastError)}`,
        )
      }
      await writable.write(chunk as unknown as FileSystemWriteChunkType)
      offset += chunk.byteLength
      options.onProgress?.({
        phase: 'fetching',
        loadedBytes: offset,
        totalBytes,
        speedBps: speedOf(offset, startedAt),
      })
      if (options.signal.aborted) throw new DOMException('已取消', 'AbortError')
    }

    options.onProgress?.({
      phase: 'saving',
      loadedBytes: totalBytes,
      totalBytes,
      speedBps: 0,
    })
    await writable.close()
    options.onProgress?.({
      phase: 'done',
      loadedBytes: totalBytes,
      totalBytes,
      speedBps: 0,
    })
    return { method: 'fsa' }
  } catch (error) {
    try {
      await writable.abort()
    } catch {
      // 已经关闭或无法 abort 时忽略。
    }
    if (isAbortError(error) || options.signal.aborted) {
      if (offset === 0) {
        throw new DOMException('已取消', 'AbortError')
      }
      options.onProgress?.({
        phase: 'cancelled',
        loadedBytes: offset,
        totalBytes,
        speedBps: 0,
      })
      return { method: 'fsa', cancelled: true }
    }
    if (offset === 0) {
      return runOffscreenFallbackDownload(options, urls)
    }
    throw error instanceof MediaDownloadError
      ? error
      : new MediaDownloadError('FETCH_FAILED', errorMessageOf(error))
  }
}
