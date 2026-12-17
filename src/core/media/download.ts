import { isAbortError } from '../api/errors'

export const MEDIA_CHUNK_SIZE = 2 * 1024 * 1024
export const SIMPLE_MUX_MAX_BYTES = 150 * 1024 * 1024
export const SIMPLE_MUX_MAX_LIMIT_BYTES = 300 * 1024 * 1024
export const MEDIA_REQUEST_TIMEOUT_MS = 20_000

export type MediaErrorCode =
  | 'TOO_LARGE'
  | 'FETCH_FAILED'
  | 'RANGE_UNSUPPORTED'
  | 'EMPTY_MEDIA'
  | 'MUX_FAILED'
  | 'DOWNLOAD_FAILED'
  | 'UNSUPPORTED'
  | 'CANCELLED'

export class MediaDownloadError extends Error {
  readonly code: MediaErrorCode
  readonly details?: unknown

  constructor(code: MediaErrorCode, message: string, details?: unknown) {
    super(message)
    this.name = 'MediaDownloadError'
    this.code = code
    this.details = details
  }
}

export interface ParsedContentRange {
  start: number
  end: number
  total: number | null
}

export function parseContentRange(header: string | null): ParsedContentRange | null {
  if (!header) return null
  const match = /^bytes\s+(\d+)-(\d+)\/(\d+|\*)$/i.exec(header.trim())
  if (!match) return null
  const start = Number(match[1])
  const end = Number(match[2])
  const total = match[3] === '*' ? null : Number(match[3])
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    end < start ||
    (total !== null && (!Number.isSafeInteger(total) || total <= end))
  ) {
    return null
  }
  return { start, end, total }
}

export interface RangeFetchResult {
  bytes: Uint8Array
  contentRange: ParsedContentRange
}

export async function fetchRangeBytes(
  url: string,
  start: number,
  end: number,
  signal: AbortSignal,
  timeoutMs = MEDIA_REQUEST_TIMEOUT_MS,
): Promise<RangeFetchResult> {
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start) {
    throw new MediaDownloadError('FETCH_FAILED', '非法的 Range 区间')
  }

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onExternalAbort = () => controller.abort()
  signal.addEventListener('abort', onExternalAbort, { once: true })

  try {
    let response: Response
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { Range: `bytes=${start}-${end}` },
        credentials: 'omit',
        cache: 'no-store',
        referrerPolicy: 'no-referrer',
        signal: controller.signal,
      })
    } catch (error) {
      if (signal.aborted) throw new DOMException('已取消', 'AbortError')
      if (timedOut) throw new MediaDownloadError('FETCH_FAILED', '媒体请求超时')
      throw new MediaDownloadError('FETCH_FAILED', '媒体网络请求失败')
    }

    if (response.status !== 206) {
      throw new MediaDownloadError(
        'RANGE_UNSUPPORTED',
        `媒体服务器返回 HTTP ${response.status}（需要 206 Partial Content）`,
        { status: response.status },
      )
    }
    const contentRange = parseContentRange(response.headers.get('content-range'))
    if (!contentRange || contentRange.total === null) {
      throw new MediaDownloadError('RANGE_UNSUPPORTED', '媒体响应缺少有效的 Content-Range')
    }
    if (contentRange.start !== start) {
      throw new MediaDownloadError('RANGE_UNSUPPORTED', '媒体返回的分片起始位置不匹配')
    }

    let buffer: ArrayBuffer
    try {
      buffer = await response.arrayBuffer()
    } catch (error) {
      if (signal.aborted) throw new DOMException('已取消', 'AbortError')
      if (timedOut) throw new MediaDownloadError('FETCH_FAILED', '媒体分片读取超时')
      throw new MediaDownloadError('FETCH_FAILED', '媒体分片读取中断')
    }

    const bytes = new Uint8Array(buffer)
    const expectedLength = Math.min(end, contentRange.total - 1) - start + 1
    if (bytes.length === 0 || bytes.length !== expectedLength) {
      throw new MediaDownloadError(
        'FETCH_FAILED',
        `媒体分片长度异常（期望 ${expectedLength} 字节，实际 ${bytes.length} 字节）`,
      )
    }
    return { bytes, contentRange }
  } finally {
    clearTimeout(timer)
    signal.removeEventListener('abort', onExternalAbort)
  }
}

export function errorMessageOf(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return String(error || '未知错误')
}

export interface SourceSizeResult {
  totalBytes: number
  candidateIndex: number
}

export async function fetchSourceSizeWithFailover(
  urls: readonly string[],
  signal: AbortSignal,
): Promise<SourceSizeResult> {
  if (urls.length === 0) {
    throw new MediaDownloadError('FETCH_FAILED', '没有可用的媒体线路')
  }
  let lastError: unknown = null
  for (let index = 0; index < urls.length; index += 1) {
    try {
      const result = await fetchRangeBytes(urls[index]!, 0, 0, signal)
      const total = result.contentRange.total
      if (!total || total <= 0) {
        throw new MediaDownloadError('EMPTY_MEDIA', '媒体文件为空')
      }
      return { totalBytes: total, candidateIndex: index }
    } catch (error) {
      if (isAbortError(error)) throw error
      lastError = error
    }
  }
  throw new MediaDownloadError(
    'FETCH_FAILED',
    `媒体信息探测失败（已尝试 ${urls.length} 条线路）：${errorMessageOf(lastError)}`,
  )
}

export async function fetchRangeWithFailover(
  urls: readonly string[],
  start: number,
  end: number,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; candidateIndex: number }> {
  if (urls.length === 0) {
    throw new MediaDownloadError('FETCH_FAILED', '没有可用的媒体线路')
  }
  let lastError: unknown = null
  for (let index = 0; index < urls.length; index += 1) {
    const url = urls[index]!
    try {
      const result = await fetchRangeBytes(url, start, end, signal)
      return { bytes: result.bytes, candidateIndex: index }
    } catch (error) {
      if (isAbortError(error)) throw error
      lastError = error
    }
  }
  throw new MediaDownloadError(
    'FETCH_FAILED',
    `媒体区间拉取失败（已尝试 ${urls.length} 条线路）：${errorMessageOf(lastError)}`,
  )
}

export async function fetchByteRangeWithFailover(
  urls: readonly string[],
  start: number,
  end: number,
  startCandidateIndex: number,
  signal: AbortSignal,
  onLoadedRangeBytes?: (loadedRangeBytes: number) => void,
): Promise<Uint8Array> {
  if (urls.length === 0) {
    throw new MediaDownloadError('FETCH_FAILED', '没有可用的媒体线路')
  }
  if (
    !Number.isSafeInteger(start) ||
    !Number.isSafeInteger(end) ||
    start < 0 ||
    end < start
  ) {
    throw new MediaDownloadError('FETCH_FAILED', '非法的媒体字节区间')
  }
  const totalBytes = end - start + 1
  const result = new Uint8Array(totalBytes)
  let offset = start
  let loaded = 0
  let candidateIndex = Math.max(0, startCandidateIndex) % urls.length
  while (offset <= end) {
    const chunkEnd = Math.min(offset + MEDIA_CHUNK_SIZE - 1, end)
    let chunk: Uint8Array | null = null
    let lastError: unknown = null
    let attempts = 0
    while (attempts < urls.length) {
      const index = (candidateIndex + attempts) % urls.length
      try {
        const fetched = await fetchRangeBytes(urls[index]!, offset, chunkEnd, signal)
        chunk = fetched.bytes
        candidateIndex = index
        break
      } catch (error) {
        if (isAbortError(error)) throw error
        lastError = error
        attempts += 1
      }
    }
    if (!chunk) {
      throw new MediaDownloadError(
        'FETCH_FAILED',
        `区间分片拉取失败（位置 ${offset}，已尝试 ${urls.length} 条线路）：${errorMessageOf(lastError)}`,
      )
    }
    result.set(chunk, offset - start)
    offset += chunk.length
    loaded += chunk.length
    onLoadedRangeBytes?.(loaded)
  }
  return result
}

export async function fetchAllBytesWithFailover(
  urls: readonly string[],
  totalBytes: number,
  startCandidateIndex: number,
  signal: AbortSignal,
  onLoaded?: (loadedBytes: number) => void,
): Promise<Uint8Array> {
  if (urls.length === 0) {
    throw new MediaDownloadError('FETCH_FAILED', '没有可用的媒体线路')
  }
  if (!Number.isSafeInteger(totalBytes) || totalBytes <= 0) {
    throw new MediaDownloadError('EMPTY_MEDIA', '媒体文件大小无效')
  }
  const result = new Uint8Array(totalBytes)
  let offset = 0
  let candidateIndex = Math.max(0, startCandidateIndex) % urls.length
  while (offset < totalBytes) {
    const end = Math.min(offset + MEDIA_CHUNK_SIZE - 1, totalBytes - 1)
    let chunk: Uint8Array | null = null
    let lastError: unknown = null
    let attempts = 0
    while (attempts < urls.length) {
      const index = (candidateIndex + attempts) % urls.length
      try {
        const fetched = await fetchRangeBytes(urls[index]!, offset, end, signal)
        chunk = fetched.bytes
        candidateIndex = index
        break
      } catch (error) {
        if (isAbortError(error)) throw error
        lastError = error
        attempts += 1
      }
    }
    if (!chunk) {
      throw new MediaDownloadError(
        'FETCH_FAILED',
        `分片拉取失败（位置 ${offset}，已尝试 ${urls.length} 条线路）：${errorMessageOf(lastError)}`,
      )
    }
    result.set(chunk, offset)
    offset += chunk.length
    onLoaded?.(offset)
  }
  return result
}

export function formatBytes(bytes: number, fractionDigits = 1): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(unitIndex === 0 ? 0 : fractionDigits)} ${units[unitIndex]}`
}

export function formatSpeed(bytesPerSecond: number): string {
  if (!Number.isFinite(bytesPerSecond) || bytesPerSecond <= 0) return '0 B/s'
  return `${formatBytes(bytesPerSecond)}/s`
}
