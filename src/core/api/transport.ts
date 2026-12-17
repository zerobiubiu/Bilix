import {
  BILIX_NS,
  type DirectUrlDownloadMessage,
  type EnsureOffscreenMessage,
  type EnsureOffscreenResponse,
  type MediaJobStatus,
  type OffscreenCoverDownloadPayload,
  type OffscreenDownloadResponse,
  type OffscreenMediaJobStartPayload,
  type OffscreenMediaJobStartResult,
  type OffscreenRequestMessage,
  type OffscreenResponse,
  type OffscreenSidxInspectPayload,
  type OffscreenStats,
  type OffscreenSubtitleDownloadPayload,
} from '../rpc/protocol'
import type { SidxInfo } from '../media/sidx'

export class OffscreenRequestError extends Error {
  readonly status?: number
  readonly code?: string
  readonly details?: unknown

  constructor(message: string, status?: number, code?: string, details?: unknown) {
    super(message)
    this.name = 'OffscreenRequestError'
    this.status = status
    this.code = code
    this.details = details
  }
}

let sequence = 0

export function nextMessageId(): string {
  sequence += 1
  return `${Date.now().toString(36)}-${sequence.toString(36)}`
}

export function sendExtensionMessage<T>(message: unknown): Promise<T> {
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
    reject(error instanceof Error ? error : new Error(String(error)))
  }
  return promise
}

export async function ensureOffscreenDocument(): Promise<void> {
  const message: EnsureOffscreenMessage = {
    ns: BILIX_NS,
    target: 'background',
    type: 'offscreen.ensure',
    requestId: nextMessageId(),
  }
  const response = await sendExtensionMessage<EnsureOffscreenResponse>(message)
  if (!response?.ok) {
    throw new Error(response && 'error' in response ? response.error : '无法启动下载组件')
  }
}

function wait(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>()
  window.setTimeout(resolve, ms)
  return promise
}

async function sendOffscreenRequest<T = unknown>(message: OffscreenRequestMessage): Promise<T> {
  await ensureOffscreenDocument()

  let lastError: unknown = null
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await sendExtensionMessage<OffscreenResponse<T>>(message)
      if (!response) {
        lastError = new Error('下载组件未返回结果')
      } else if (!response.ok) {
        throw new OffscreenRequestError(
          response.error || '下载任务失败',
          response.status,
          response.code,
          response.details,
        )
      } else {
        return response.data
      }
    } catch (error) {
      if (error instanceof OffscreenRequestError) throw error
      lastError = error
    }
    if (attempt === 0) await wait(150)
  }
  throw lastError instanceof Error ? lastError : new Error('无法连接下载组件')
}

async function sendOffscreenAction<T>(
  action: OffscreenRequestMessage['action'],
  payload: Record<string, unknown>,
): Promise<T> {
  const message = {
    ns: BILIX_NS,
    target: 'offscreen',
    type: 'offscreen.request',
    requestId: nextMessageId(),
    action,
    payload,
  } as OffscreenRequestMessage
  return sendOffscreenRequest<T>(message)
}

export function requestSubtitleDownloadOffscreen(
  payload: OffscreenSubtitleDownloadPayload,
): Promise<unknown> {
  return sendOffscreenAction('subtitle.download', payload as unknown as Record<string, unknown>)
}

export function requestCoverDownloadOffscreen(
  payload: OffscreenCoverDownloadPayload,
): Promise<unknown> {
  return sendOffscreenAction('cover.download', payload as unknown as Record<string, unknown>)
}

export function requestMediaJobStart(
  payload: OffscreenMediaJobStartPayload,
): Promise<OffscreenMediaJobStartResult> {
  return sendOffscreenAction('media.job.start', payload as unknown as Record<string, unknown>)
}

export function requestMediaJobStatus(jobId: string): Promise<MediaJobStatus> {
  return sendOffscreenAction('media.job.status', { jobId })
}

export function requestMediaJobCancel(jobId: string): Promise<{ cancelled: boolean }> {
  return sendOffscreenAction('media.job.cancel', { jobId })
}

export function requestSidxInspect(payload: OffscreenSidxInspectPayload): Promise<SidxInfo> {
  return sendOffscreenAction('media.sidx.inspect', payload as unknown as Record<string, unknown>)
}

export function requestOffscreenStats(): Promise<OffscreenStats> {
  return sendOffscreenAction('download.stats', {})
}

export async function requestDirectUrlDownload(url: string, filename: string): Promise<number> {
  const message: DirectUrlDownloadMessage = {
    ns: BILIX_NS,
    target: 'background',
    type: 'downloads.downloadUrl',
    requestId: nextMessageId(),
    url,
    filename,
  }
  const response = await sendExtensionMessage<OffscreenDownloadResponse>(message)
  if (!response || !response.ok) {
    throw new Error(response && 'error' in response ? response.error : '浏览器下载失败')
  }
  return response.downloadId
}
