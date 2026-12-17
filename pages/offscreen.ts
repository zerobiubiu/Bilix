import {
  formatSubtitles,
  mimeForFormat,
  parserSubtitleCues,
} from '../src/core/api/subtitleFormat'
import { isAbortError } from '../src/core/api/errors'
import {
  errorMessageOf,
  fetchAllBytesWithFailover,
  fetchByteRangeWithFailover,
  fetchRangeWithFailover,
  fetchSourceSizeWithFailover,
  formatBytes,
  MediaDownloadError,
  SIMPLE_MUX_MAX_BYTES,
  SIMPLE_MUX_MAX_LIMIT_BYTES,
} from '../src/core/media/download'
import { parseSidxBox, planSlice, type SidxInfo } from '../src/core/media/sidx'
import {
  BILIX_NS,
  isOffscreenReleaseMessage,
  isOffscreenRequest,
  type MediaJobPhase,
  type MediaJobStatus,
  type OffscreenCoverDownloadPayload,
  type OffscreenDownloadMessage,
  type OffscreenDownloadResponse,
  type OffscreenMediaJobStartPayload,
  type OffscreenMediaJobStartResult,
  type OffscreenRequestMessage,
  type OffscreenResponse,
  type OffscreenSidxInspectPayload,
  type OffscreenStats,
  type OffscreenSubtitleDownloadPayload,
  type OffscreenSliceJobStartPayload,
} from '../src/core/rpc/protocol'
import { normalizeHttpsUrl } from '../src/core/utils/url'

const DOWNLOAD_URL_TTL_MS = 20 * 60 * 1000

let downloadSequence = 0
let releasedBlobCount = 0

interface ActiveBlobEntry {
  timer: number
  jobId?: string
}

interface ByteRange {
  start: number
  end: number
  text: string
}

interface ValidatedSliceTrack {
  urls: string[]
  initialization: ByteRange
  index: ByteRange
}

interface SliceJobConfig {
  video: ValidatedSliceTrack
  audio: ValidatedSliceTrack | null
  startSec: number
  endSec: number
}

interface MediaJobInternal {
  jobId: string
  filename: string
  kind: 'mux' | 'direct' | 'slice'
  maxBytes: number
  mimeType: 'video/mp4' | 'audio/mp4'
  videoUrls: string[]
  audioUrls: string[]
  slice?: SliceJobConfig
  state: MediaJobStatus['state']
  phase: MediaJobPhase
  loadedBytes: number
  totalBytes: number
  speedBps: number
  error?: string
  errorCode?: string
  errorDetails?: unknown
  downloadId?: number
  blobReleased?: boolean
  controller: AbortController
  fetchStartedAt: number
  blobUrl?: string
}

class RequestError extends Error {
  readonly code?: string
  readonly status?: number
  readonly details?: unknown

  constructor(message: string, code?: string, status?: number, details?: unknown) {
    super(message)
    this.name = 'RequestError'
    this.code = code
    this.status = status
    this.details = details
  }
}

const mediaJobs = new Map<string, MediaJobInternal>()
const activeBlobs = new Map<string, ActiveBlobEntry>()

function isAllowedHost(url: URL, allowedHosts: readonly string[]): boolean {
  return allowedHosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
}

function validateSubtitleUrl(raw: string): string | null {
  const normalized = normalizeHttpsUrl(raw)
  if (!normalized) return null
  try {
    const url = new URL(normalized)
    return isAllowedHost(url, ['hdslb.com', 'subtitle.bilibili.com']) ? normalized : null
  } catch {
    return null
  }
}

function validateCoverUrl(raw: string): string | null {
  const normalized = normalizeHttpsUrl(raw)
  if (!normalized) return null
  try {
    const url = new URL(normalized)
    return isAllowedHost(url, ['hdslb.com']) ? normalized : null
  } catch {
    return null
  }
}

const MEDIA_HOSTS = [
  'bilivideo.com',
  'bilivideo.cn',
  'mountaintoys.cn',
  'akamaized.net',
  'fastly.net',
  'yirujs.com',
] as const

function validateMediaUrlList(raw: unknown, allowEmpty: boolean): string[] {
  if (!Array.isArray(raw)) {
    if (allowEmpty) return []
    throw new RequestError('媒体线路参数缺失', 'INVALID')
  }
  const urls: string[] = []
  for (const value of raw) {
    if (typeof value !== 'string' || value.length > 2048) {
      throw new RequestError('媒体线路地址不合法', 'INVALID')
    }
    let parsed: URL
    try {
      parsed = new URL(value)
    } catch {
      throw new RequestError('媒体线路地址不合法', 'INVALID')
    }
    if (parsed.protocol !== 'https:' || !isAllowedHost(parsed, MEDIA_HOSTS)) {
      throw new RequestError('媒体线路不在允许的域名范围内', 'INVALID')
    }
    if (!urls.includes(parsed.toString())) urls.push(parsed.toString())
  }
  if (urls.length === 0 && !allowEmpty) {
    throw new RequestError('媒体线路参数为空', 'INVALID')
  }
  if (urls.length > 12) {
    throw new RequestError('媒体线路数量过多', 'INVALID')
  }
  return urls
}

function validateFilename(raw: unknown, fallback = 'bilibili-download'): string {
  const value = String(raw ?? '').trim()
  const cleaned = value.replace(/[\\/]/g, '_').slice(0, 180)
  return cleaned || fallback
}

const SLICE_MAX_INDEX_RANGE_BYTES = 8 * 1024 * 1024
const SLICE_MAX_INIT_RANGE_BYTES = 16 * 1024 * 1024
const SLICE_SAP_TOLERANCE_SEC = 0.25

function parseTrackRange(raw: unknown, maxBytes: number, label: string): ByteRange {
  if (typeof raw !== 'string') throw new RequestError(`${label}区间参数缺失`, 'INVALID')
  const match = /^(\d+)-(\d+)$/.exec(raw.trim())
  if (!match) throw new RequestError(`${label}区间格式无效`, 'INVALID')
  const start = Number(match[1])
  const end = Number(match[2])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start ||
    end - start + 1 > maxBytes
  ) {
    throw new RequestError(`${label}区间超出允许范围`, 'INVALID')
  }
  return { start, end, text: `${start}-${end}` }
}

function validateSliceTrackSpec(raw: unknown, label: string): ValidatedSliceTrack {
  if (!raw || typeof raw !== 'object') throw new RequestError(`${label}轨道参数缺失`, 'INVALID')
  const record = raw as { urls?: unknown; initRange?: unknown; indexRange?: unknown }
  const urls = validateMediaUrlList(record.urls, false)
  const initialization = parseTrackRange(
    record.initRange,
    SLICE_MAX_INIT_RANGE_BYTES,
    `${label}初始化`,
  )
  const index = parseTrackRange(record.indexRange, SLICE_MAX_INDEX_RANGE_BYTES, `${label}索引`)
  return { urls, initialization, index }
}

function sendRuntimeMessage<T>(message: unknown): Promise<T> {
  const { promise, resolve, reject } = Promise.withResolvers<T>()
  try {
    chrome.runtime.sendMessage(message, (response: T) => {
      const lastError = chrome.runtime.lastError
      if (lastError) {
        reject(new Error(lastError.message || '扩展消息发送失败'))
        return
      }
      resolve(response)
    })
  } catch (error) {
    reject(error instanceof Error ? error : new Error('扩展消息发送失败'))
  }
  return promise
}

async function downloadBlobUrl(url: string, filename: string): Promise<number> {
  downloadSequence += 1
  const message: OffscreenDownloadMessage = {
    ns: BILIX_NS,
    target: 'background',
    type: 'downloads.download',
    requestId: `offscreen-${Date.now().toString(36)}-${downloadSequence}`,
    url,
    filename,
  }
  const response = await sendRuntimeMessage<OffscreenDownloadResponse>(message)
  if (!response || !response.ok) {
    throw new Error(response && 'error' in response ? response.error : '浏览器下载失败')
  }
  return response.downloadId
}

function releaseBlobUrl(url: string): boolean {
  const entry = activeBlobs.get(url)
  if (!entry) return false
  window.clearTimeout(entry.timer)
  activeBlobs.delete(url)
  try {
    URL.revokeObjectURL(url)
  } catch {
    // URL 已被浏览器释放时忽略。
  }
  releasedBlobCount += 1
  if (entry.jobId) {
    const job = mediaJobs.get(entry.jobId)
    if (job) {
      job.blobReleased = true
      job.blobUrl = undefined
    }
  }
  return true
}

function trackBlobUrl(blob: Blob, jobId?: string): string {
  const url = URL.createObjectURL(blob)
  const timer = window.setTimeout(() => {
    releaseBlobUrl(url)
  }, DOWNLOAD_URL_TTL_MS)
  activeBlobs.set(url, { timer, jobId })
  return url
}

async function downloadBlobWithTracking(
  blob: Blob,
  filename: string,
  jobId?: string,
): Promise<{ downloadId: number; blobUrl: string }> {
  const blobUrl = trackBlobUrl(blob, jobId)
  try {
    const downloadId = await downloadBlobUrl(blobUrl, filename)
    return { downloadId, blobUrl }
  } catch (error) {
    releaseBlobUrl(blobUrl)
    throw error
  }
}

async function fetchAllowed(url: string): Promise<Response> {
  return fetch(url, {
    method: 'GET',
    credentials: 'omit',
    cache: 'no-store',
    referrerPolicy: 'no-referrer',
  })
}

async function handleSubtitleDownload(
  payload: OffscreenSubtitleDownloadPayload,
): Promise<OffscreenResponse> {
  const url = validateSubtitleUrl(payload.url)
  if (!url) return { ok: false, error: '字幕地址不在允许的域名范围内' }
  if (
    payload.format !== 'SRT' &&
    payload.format !== 'VTT' &&
    payload.format !== 'TXT' &&
    payload.format !== 'JSON'
  ) {
    return { ok: false, error: '不支持的字幕格式' }
  }

  const response = await fetchAllowed(url)
  if (!response.ok) {
    return { ok: false, error: `字幕下载失败（HTTP ${response.status}）`, status: response.status }
  }
  let json: unknown
  try {
    json = await response.json()
  } catch {
    return { ok: false, error: '字幕正文格式异常' }
  }
  const cues = parserSubtitleCues(json)
  if (cues.length === 0) {
    return { ok: false, error: '字幕正文为空' }
  }

  const text = formatSubtitles(cues, payload.format, payload.video, payload.track)
  const blob = new Blob([text], { type: mimeForFormat(payload.format) })
  try {
    const result = await downloadBlobWithTracking(blob, validateFilename(payload.filename))
    return { ok: true, data: { downloadId: result.downloadId } }
  } catch (error) {
    return { ok: false, error: errorMessageOf(error) }
  }
}

async function handleCoverDownload(
  payload: OffscreenCoverDownloadPayload,
): Promise<OffscreenResponse> {
  const url = validateCoverUrl(payload.url)
  if (!url) return { ok: false, error: '封面地址不在允许的域名范围内' }

  const response = await fetchAllowed(url)
  if (!response.ok) {
    return { ok: false, error: `封面下载失败（HTTP ${response.status}）`, status: response.status }
  }
  const blob = await response.blob()
  if (blob.size === 0) return { ok: false, error: '封面内容为空' }
  try {
    const result = await downloadBlobWithTracking(blob, validateFilename(payload.filename))
    return { ok: true, data: { downloadId: result.downloadId } }
  } catch (error) {
    return { ok: false, error: errorMessageOf(error) }
  }
}

function toTransferableBuffer(bytes: Uint8Array): ArrayBuffer {
  if (bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength) {
    return bytes.buffer as ArrayBuffer
  }
  return bytes.slice().buffer
}

function mediaStatusSnapshot(job: MediaJobInternal): MediaJobStatus {
  return {
    jobId: job.jobId,
    state: job.state,
    phase: job.phase,
    loadedBytes: job.loadedBytes,
    totalBytes: job.totalBytes,
    speedBps: job.speedBps,
    error: job.error,
    errorCode: job.errorCode,
    errorDetails: job.errorDetails,
    downloadId: job.downloadId,
    blobReleased: job.blobReleased,
  }
}

function markMediaProgress(job: MediaJobInternal, loadedBytes: number): void {
  job.loadedBytes = Math.max(0, Math.min(job.totalBytes, loadedBytes))
  const elapsed = (performance.now() - job.fetchStartedAt) / 1000
  job.speedBps = elapsed > 0.05 ? job.loadedBytes / elapsed : 0
}

function runMuxWorker(
  job: MediaJobInternal,
  videoBuffer: ArrayBuffer,
  audioBuffer: ArrayBuffer | null,
  slice?: { startSec: number; endSec: number },
): Promise<ArrayBuffer> {
  return new Promise((resolve, reject) => {
    if (job.controller.signal.aborted) {
      reject(new DOMException('已取消', 'AbortError'))
      return
    }
    const worker = new Worker(
      new URL('../src/offscreen/workers/mux.worker.ts', import.meta.url),
      { type: 'module' },
    )
    let settled = false
    const onAbort = () => {
      finish(() => reject(new DOMException('已取消', 'AbortError')))
    }
    const finish = (callback: () => void) => {
      if (settled) return
      settled = true
      job.controller.signal.removeEventListener('abort', onAbort)
      worker.terminate()
      callback()
    }
    job.controller.signal.addEventListener('abort', onAbort, { once: true })
    worker.onmessage = (event: MessageEvent) => {
      const data = event.data as {
        type?: string
        buffer?: ArrayBuffer
        message?: string
      }
      if (data?.type === 'result' && data.buffer instanceof ArrayBuffer) {
        const result = data.buffer
        finish(() => resolve(result))
      } else if (data?.type === 'error') {
        finish(() => reject(new Error(data.message || 'MP4 混流失败')))
      }
    }
    worker.onerror = (event) => {
      finish(() => reject(new Error(event.message || 'MP4 混流 Worker 运行失败')))
    }
    try {
      const transfer: Transferable[] = [videoBuffer]
      if (audioBuffer) transfer.push(audioBuffer)
      worker.postMessage(
        {
          type: 'mux',
          video: videoBuffer,
          audio: audioBuffer,
          ...(slice ? { slice } : {}),
        },
        transfer,
      )
    } catch (error) {
      finish(() => reject(error instanceof Error ? error : new Error('无法启动混流 Worker')))
    }
  })
}

async function finalizeMediaJob(job: MediaJobInternal, blob: Blob): Promise<void> {
  job.phase = 'saving'
  job.speedBps = 0
  try {
    const result = await downloadBlobWithTracking(blob, job.filename, job.jobId)
    if (!job.blobReleased) job.blobUrl = result.blobUrl
    job.downloadId = result.downloadId
    job.state = 'done'
    job.phase = 'done'
  } catch (error) {
    throw new MediaDownloadError('DOWNLOAD_FAILED', `浏览器保存失败：${errorMessageOf(error)}`)
  }
}

async function runSliceJob(job: MediaJobInternal): Promise<void> {
  const config = job.slice
  if (!config) throw new MediaDownloadError('MUX_FAILED', '切片任务参数缺失')
  const signal = job.controller.signal
  job.fetchStartedAt = performance.now()

  const fetchIndexAndInit = async (
    track: ValidatedSliceTrack,
  ): Promise<{ initBytes: Uint8Array; sidx: SidxInfo; candidateIndex: number }> => {
    const initResult = await fetchRangeWithFailover(
      track.urls,
      track.initialization.start,
      track.initialization.end,
      signal,
    )
    job.loadedBytes += initResult.bytes.byteLength
    const indexResult = await fetchRangeWithFailover(
      track.urls,
      track.index.start,
      track.index.end,
      signal,
    )
    job.loadedBytes += indexResult.bytes.byteLength
    const sidx = parseSidxBox(indexResult.bytes, track.index.end)
    return {
      initBytes: initResult.bytes,
      sidx,
      candidateIndex: indexResult.candidateIndex,
    }
  }

  const videoMeta = await fetchIndexAndInit(config.video)
  const audioMeta = config.audio ? await fetchIndexAndInit(config.audio) : null
  const plan = planSlice(videoMeta.sidx, audioMeta?.sidx ?? null, config.startSec, config.endSec, {
    sapToleranceSec: SLICE_SAP_TOLERANCE_SEC,
  })
  const metadataBytes = job.loadedBytes
  const expectedBytes = metadataBytes + plan.video.totalBytes + (plan.audio?.totalBytes ?? 0)
  if (expectedBytes > job.maxBytes) {
    throw new MediaDownloadError(
      'TOO_LARGE',
      `切片区间预计需要 ${formatBytes(expectedBytes)}，超过切片单任务上限 ${formatBytes(job.maxBytes)}，请缩小起止区间后重试。`,
      { totalBytes: expectedBytes, maxBytes: job.maxBytes },
    )
  }
  job.totalBytes = expectedBytes
  const rangeStart = performance.now()
  let rangeLoaded = 0
  const updateRangeProgress = (delta: number) => {
    rangeLoaded += delta
    job.loadedBytes = metadataBytes + rangeLoaded
    const elapsed = (performance.now() - rangeStart) / 1000
    job.speedBps = elapsed > 0.05 ? rangeLoaded / elapsed : 0
  }

  const fetchMediaRange = async (
    track: ValidatedSliceTrack,
    alignment: { startByte: number; endByte: number },
    candidateIndex: number,
    onLoaded: (loaded: number) => void,
  ): Promise<Uint8Array> => {
    let previousLoaded = 0
    return fetchByteRangeWithFailover(
      track.urls,
      alignment.startByte,
      alignment.endByte,
      candidateIndex,
      signal,
      (loaded) => {
        onLoaded(loaded - previousLoaded)
        previousLoaded = loaded
      },
    )
  }

  const videoMedia = await fetchMediaRange(
    config.video,
    plan.video,
    videoMeta.candidateIndex,
    updateRangeProgress,
  )
  let audioMedia: Uint8Array | null = null
  if (config.audio && audioMeta && plan.audio) {
    audioMedia = await fetchMediaRange(
      config.audio,
      plan.audio,
      audioMeta.candidateIndex,
      updateRangeProgress,
    )
  }
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')
  job.loadedBytes = job.totalBytes
  job.speedBps = 0
  job.phase = 'muxing'

  const videoBuffer = concatToArrayBuffer(videoMeta.initBytes, videoMedia)
  const audioBuffer =
    audioMeta && audioMedia ? concatToArrayBuffer(audioMeta.initBytes, audioMedia) : null
  const output = await runMuxWorker(job, videoBuffer, audioBuffer, {
    startSec: plan.windowStart,
    endSec: plan.windowEnd,
  })
  const blob = new Blob([output], { type: 'video/mp4' })
  await finalizeMediaJob(job, blob)
}

function concatToArrayBuffer(initBytes: Uint8Array, mediaBytes: Uint8Array): ArrayBuffer {
  const merged = new Uint8Array(initBytes.byteLength + mediaBytes.byteLength)
  merged.set(initBytes, 0)
  merged.set(mediaBytes, initBytes.byteLength)
  return merged.buffer
}

async function runMediaJob(job: MediaJobInternal): Promise<void> {
  try {
    if (job.kind === 'slice') {
      await runSliceJob(job)
      return
    }
    const signal = job.controller.signal
    const videoProbe = await fetchSourceSizeWithFailover(job.videoUrls, signal)
    let audioProbe: { totalBytes: number; candidateIndex: number } | null = null
    if (job.kind === 'mux' && job.audioUrls.length > 0) {
      audioProbe = await fetchSourceSizeWithFailover(job.audioUrls, signal)
    }
    const totalBytes = videoProbe.totalBytes + (audioProbe?.totalBytes ?? 0)
    job.totalBytes = totalBytes
    if (totalBytes > job.maxBytes) {
      throw new MediaDownloadError(
        'TOO_LARGE',
        `视频总大小 ${formatBytes(totalBytes)} 超过简单模式内存混流上限 ${formatBytes(job.maxBytes)}；请在支持 File System Access 的浏览器中使用“流式保存单文件”，或切换高级模式 / 复制命令回退。`,
        { totalBytes, maxBytes: job.maxBytes },
      )
    }

    job.fetchStartedAt = performance.now()
    const videoBytes = await fetchAllBytesWithFailover(
      job.videoUrls,
      videoProbe.totalBytes,
      videoProbe.candidateIndex,
      signal,
      (loaded) => markMediaProgress(job, loaded),
    )
    let audioBytes: Uint8Array | null = null
    if (audioProbe && job.audioUrls.length > 0) {
      audioBytes = await fetchAllBytesWithFailover(
        job.audioUrls,
        audioProbe.totalBytes,
        audioProbe.candidateIndex,
        signal,
        (loaded) => markMediaProgress(job, videoProbe.totalBytes + loaded),
      )
    }
    if (job.controller.signal.aborted) throw new DOMException('已取消', 'AbortError')

    if (job.kind === 'mux') {
      job.phase = 'muxing'
      job.loadedBytes = job.totalBytes
      job.speedBps = 0
      const videoBuffer = toTransferableBuffer(videoBytes)
      const audioBuffer = audioBytes ? toTransferableBuffer(audioBytes) : null
      const output = await runMuxWorker(job, videoBuffer, audioBuffer)
      const blob = new Blob([output], { type: 'video/mp4' })
      await finalizeMediaJob(job, blob)
    } else {
      const blob = new Blob([toTransferableBuffer(videoBytes)], { type: job.mimeType })
      await finalizeMediaJob(job, blob)
    }
  } catch (error) {
    if (job.controller.signal.aborted || isAbortError(error)) {
      job.state = 'cancelled'
      job.phase = 'cancelled'
      job.error = '已取消'
      job.errorCode = 'CANCELLED'
      job.speedBps = 0
      return
    }
    job.state = 'error'
    job.phase = 'error'
    job.speedBps = 0
    job.error = errorMessageOf(error)
    job.errorCode = error instanceof MediaDownloadError ? error.code : 'FETCH_FAILED'
    job.errorDetails = error instanceof MediaDownloadError ? error.details : undefined
    if (job.blobUrl) {
      releaseBlobUrl(job.blobUrl)
      job.blobUrl = undefined
    }
  }
}

function startMediaJob(payload: OffscreenMediaJobStartPayload): OffscreenMediaJobStartResult {
  if (!payload || typeof payload !== 'object') throw new RequestError('下载任务参数无效', 'INVALID')
  if (payload.kind === 'slice') {
    const slicePayload = payload as OffscreenSliceJobStartPayload
    const video = validateSliceTrackSpec(slicePayload.video, '视频')
    const audio = slicePayload.audio
      ? validateSliceTrackSpec(slicePayload.audio, '音频')
      : null
    const startSec = Number(slicePayload.startSec)
    const endSec = Number(slicePayload.endSec)
    if (!Number.isFinite(startSec) || !Number.isFinite(endSec) || startSec < 0 || endSec <= startSec) {
      throw new RequestError('切片起止时间无效', 'INVALID')
    }
    const filename = validateFilename(slicePayload.filename)
    const maxBytesRaw = Number(slicePayload.maxBytes)
    const maxBytes =
      Number.isFinite(maxBytesRaw) && maxBytesRaw > 0
        ? Math.min(Math.floor(maxBytesRaw), SIMPLE_MUX_MAX_LIMIT_BYTES)
        : SIMPLE_MUX_MAX_LIMIT_BYTES
    downloadSequence += 1
    const jobId = `media-${Date.now().toString(36)}-${downloadSequence}`
    const job: MediaJobInternal = {
      jobId,
      filename,
      kind: 'slice',
      maxBytes,
      mimeType: 'video/mp4',
      videoUrls: [],
      audioUrls: [],
      slice: { video, audio, startSec, endSec },
      state: 'running',
      phase: 'fetching',
      loadedBytes: 0,
      totalBytes: 0,
      speedBps: 0,
      controller: new AbortController(),
      fetchStartedAt: performance.now(),
    }
    mediaJobs.set(jobId, job)
    void runMediaJob(job)
    return { jobId }
  }
  const kind = payload.kind === 'direct' ? 'direct' : payload.kind === 'mux' ? 'mux' : null
  if (!kind) throw new RequestError('不支持的下载任务类型', 'INVALID')
  const videoUrls = validateMediaUrlList(payload.videoUrls, false)
  const audioUrls =
    kind === 'mux' ? validateMediaUrlList(payload.audioUrls ?? [], true) : []
  const filename = validateFilename(payload.filename)
  const maxBytesRaw = Number(payload.maxBytes)
  const maxBytes =
    Number.isFinite(maxBytesRaw) && maxBytesRaw > 0
      ? Math.min(Math.floor(maxBytesRaw), SIMPLE_MUX_MAX_LIMIT_BYTES)
      : SIMPLE_MUX_MAX_BYTES
  const mimeType: 'video/mp4' | 'audio/mp4' =
    payload.mimeType === 'audio/mp4' && kind === 'direct' ? 'audio/mp4' : 'video/mp4'

  downloadSequence += 1
  const jobId = `media-${Date.now().toString(36)}-${downloadSequence}`
  const job: MediaJobInternal = {
    jobId,
    filename,
    kind,
    maxBytes,
    mimeType,
    videoUrls,
    audioUrls,
    state: 'running',
    phase: 'fetching',
    loadedBytes: 0,
    totalBytes: 0,
    speedBps: 0,
    controller: new AbortController(),
    fetchStartedAt: performance.now(),
  }
  mediaJobs.set(jobId, job)
  void runMediaJob(job)
  return { jobId }
}

async function inspectSidx(payload: OffscreenSidxInspectPayload): Promise<SidxInfo> {
  if (!payload || typeof payload !== 'object') throw new RequestError('sidx 探测参数无效', 'INVALID')
  const urls = validateMediaUrlList(payload.urls, false)
  const index = parseTrackRange(payload.indexRange, SLICE_MAX_INDEX_RANGE_BYTES, '索引')
  const controller = new AbortController()
  const fetched = await fetchRangeWithFailover(
    urls,
    index.start,
    index.end,
    controller.signal,
  )
  return parseSidxBox(fetched.bytes, index.end)
}

function queryMediaJob(jobId: string): MediaJobStatus {
  const id = String(jobId ?? '').trim()
  const job = mediaJobs.get(id)
  if (!job) throw new RequestError('下载任务不存在或已结束', 'JOB_NOT_FOUND', undefined)
  return mediaStatusSnapshot(job)
}

function cancelMediaJob(jobId: string): { cancelled: boolean } {
  const job = mediaJobs.get(String(jobId ?? '').trim())
  if (!job || job.state !== 'running' || job.phase === 'saving') {
    return { cancelled: false }
  }
  job.controller.abort()
  job.state = 'cancelled'
  job.phase = 'cancelled'
  job.error = '已取消'
  job.errorCode = 'CANCELLED'
  job.speedBps = 0
  return { cancelled: true }
}

function offscreenStats(): OffscreenStats {
  let pendingMediaJobs = 0
  for (const job of mediaJobs.values()) {
    if (job.state === 'running') pendingMediaJobs += 1
  }
  return {
    activeBlobUrls: activeBlobs.size,
    releasedBlobUrls: releasedBlobCount,
    pendingMediaJobs,
  }
}

function errorToResponse(error: unknown): OffscreenResponse {
  if (error instanceof RequestError) {
    return { ok: false, error: error.message, code: error.code, status: error.status, details: error.details }
  }
  if (error instanceof MediaDownloadError) {
    return { ok: false, error: error.message, code: error.code, details: error.details }
  }
  return { ok: false, error: errorMessageOf(error) }
}

async function handleRequest(message: OffscreenRequestMessage): Promise<OffscreenResponse> {
  try {
    switch (message.action) {
      case 'subtitle.download':
        return await handleSubtitleDownload(message.payload as unknown as OffscreenSubtitleDownloadPayload)
      case 'cover.download':
        return await handleCoverDownload(message.payload as unknown as OffscreenCoverDownloadPayload)
      case 'media.job.start':
        return {
          ok: true,
          data: startMediaJob(message.payload as unknown as OffscreenMediaJobStartPayload),
        }
      case 'media.job.status':
        return { ok: true, data: queryMediaJob(String((message.payload as { jobId?: unknown }).jobId ?? '')) }
      case 'media.job.cancel':
        return {
          ok: true,
          data: cancelMediaJob(String((message.payload as { jobId?: unknown }).jobId ?? '')),
        }
      case 'media.sidx.inspect':
        return {
          ok: true,
          data: await inspectSidx(message.payload as unknown as OffscreenSidxInspectPayload),
        }
      case 'download.stats':
        return { ok: true, data: offscreenStats() }
      default:
        return { ok: false, error: '不支持的任务类型' }
    }
  } catch (error) {
    return errorToResponse(error)
  }
}

function respondSafely(sendResponse: (response?: unknown) => void, response: unknown): void {
  try {
    sendResponse(response)
  } catch {
    return
  }
  try {
    // 内容脚本页面已关闭/进入 bfcache 时响应通道可能断开，读取 lastError 抑制未处理错误日志。
    void chrome.runtime.lastError
  } catch {
    // 忽略读取错误。
  }
}

chrome.runtime.onMessage.addListener((message: unknown, _sender, sendResponse) => {
  if (isOffscreenReleaseMessage(message)) {
    const released = releaseBlobUrl(message.url)
    respondSafely(sendResponse, { ok: true, released })
    return false
  }
  if (!isOffscreenRequest(message)) return false
  void handleRequest(message)
    .then((response) => respondSafely(sendResponse, response))
    .catch((error: unknown) => {
      respondSafely(sendResponse, errorToResponse(error))
    })
  return true
})
