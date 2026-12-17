import { configureDnr } from './dnr'
import { ensureOffscreenDocument } from './offscreenManager'
import { handleApiProxy } from './proxy'
import {
  API_PATHS,
  BILIX_NS,
  isBackgroundMessage,
  type ApiRequestMessage,
  type BilixApiPath,
  type DirectUrlDownloadMessage,
  type EnsureOffscreenResponse,
  type OffscreenDownloadMessage,
  type OffscreenDownloadResponse,
  type OffscreenReleaseBlobMessage,
} from '../core/rpc/protocol'

const DOWNLOAD_RELEASE_TIMEOUT_MS = 15 * 60 * 1000
const PENDING_KEY_PREFIX = 'bilix.pendingBlobDownload.'

const ALLOWED_MEDIA_HOSTS = [
  'bilivideo.com',
  'bilivideo.cn',
  'mountaintoys.cn',
  'akamaized.net',
  'fastly.net',
  'yirujs.com',
]

interface PendingBlobDownload {
  url: string
  createdAt: number
}

type PendingDownloadMap = Record<string, PendingBlobDownload>

const memoryReleaseTimers = new Map<number, ReturnType<typeof setTimeout>>()

function isBilibiliPageSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) return false
  if (!sender.tab || sender.frameId !== 0 || !sender.url) return false
  try {
    const url = new URL(sender.url)
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'www.bilibili.com' || url.hostname === 'bilibili.com')
    )
  } catch {
    return false
  }
}

function isAllowedPath(value: string): value is BilixApiPath {
  return (API_PATHS as readonly string[]).includes(value)
}

function isOffscreenSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id) return false
  if (!sender.url) return false
  const expected = chrome.runtime.getURL('pages/offscreen.html')
  return sender.url === expected
}

function isAllowedMediaUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    if (url.protocol !== 'https:') return false
    return ALLOWED_MEDIA_HOSTS.some(
      (host) => url.hostname === host || url.hostname.endsWith(`.${host}`),
    )
  } catch {
    return false
  }
}

function sanitizeDownloadFilename(raw: string): string | null {
  const value = String(raw ?? '').trim()
  if (!/^[^\\/]{1,180}$/.test(value)) return null
  return value
}

function downloadWithChrome(downloadUrl: string, filename: string): Promise<number> {
  const { promise, resolve, reject } = Promise.withResolvers<number>()
  try {
    chrome.downloads.download(
      {
        url: downloadUrl,
        filename,
        saveAs: false,
        conflictAction: 'uniquify',
      },
      (downloadId) => {
        const lastError = chrome.runtime.lastError
        if (lastError) {
          reject(new Error(lastError.message || '浏览器下载失败'))
          return
        }
        if (typeof downloadId !== 'number') {
          reject(new Error('浏览器未创建下载任务'))
          return
        }
        resolve(downloadId)
      },
    )
  } catch (error) {
    reject(error instanceof Error ? error : new Error('浏览器下载失败'))
  }
  return promise
}

function respondSafely(sendResponse: (response?: unknown) => void, response: unknown): void {
  try {
    sendResponse(response)
  } catch {
    return
  }
  try {
    // 页面关闭或进入 bfcache 后响应通道可能已断开，读取 lastError 避免未处理错误日志。
    void chrome.runtime.lastError
  } catch {
    // 忽略读取错误。
  }
}

function sessionStorageArea(): chrome.storage.StorageArea | null {
  return chrome.storage?.session ?? null
}

function pendingStorageKey(downloadId: number): string {
  return `${PENDING_KEY_PREFIX}${downloadId}`
}

async function notifyOffscreenRelease(url: string): Promise<void> {
  const message: OffscreenReleaseBlobMessage = {
    ns: BILIX_NS,
    target: 'offscreen',
    type: 'offscreen.releaseBlob',
    url,
  }
  try {
    await chrome.runtime.sendMessage(message)
  } catch {
    // offscreen 已关闭或没有监听者时忽略。
  }
}

async function releaseDownloadBlob(downloadId: number): Promise<void> {
  const timer = memoryReleaseTimers.get(downloadId)
  if (timer !== undefined) {
    clearTimeout(timer)
    memoryReleaseTimers.delete(downloadId)
  }
  const area = sessionStorageArea()
  if (!area) return
  const key = pendingStorageKey(downloadId)
  let entry: PendingBlobDownload | null = null
  try {
    const items = await area.get(key)
    const raw = items[key]
    if (raw && typeof raw === 'object' && typeof (raw as PendingBlobDownload).url === 'string') {
      entry = raw as PendingBlobDownload
    }
  } catch {
    return
  }
  if (!entry) return
  try {
    await area.remove(key)
  } catch {
    // 移除失败时仍通知 offscreen 释放，避免泄漏。
  }
  await notifyOffscreenRelease(entry.url)
}

async function registerPendingDownload(downloadId: number, blobUrl: string): Promise<void> {
  const area = sessionStorageArea()
  if (area) {
    try {
      await area.set({
        [pendingStorageKey(downloadId)]: { url: blobUrl, createdAt: Date.now() },
      })
    } catch {
      // storage.session 不可用时保留内存兜底计时器。
    }
  }
  const timer = setTimeout(() => {
    void releaseDownloadBlob(downloadId)
  }, DOWNLOAD_RELEASE_TIMEOUT_MS)
  memoryReleaseTimers.set(downloadId, timer)

  try {
    const items = await chrome.downloads.search({ id: downloadId })
    const state = items[0]?.state
    if (state === 'complete' || state === 'interrupted') {
      await releaseDownloadBlob(downloadId)
    }
  } catch {
    // 查询失败时仍由 onChanged 与超时兜底释放。
  }
}

async function purgeExpiredPendingDownloads(): Promise<void> {
  const area = sessionStorageArea()
  if (!area) return
  try {
    const items = await area.get()
    const now = Date.now()
    const expiredKeys: string[] = []
    for (const [key, value] of Object.entries(items ?? {})) {
      if (!key.startsWith(PENDING_KEY_PREFIX)) continue
      const entry = value as Partial<PendingBlobDownload> | undefined
      if (!entry || typeof entry.url !== 'string' || now - Number(entry.createdAt ?? 0) > DOWNLOAD_RELEASE_TIMEOUT_MS) {
        expiredKeys.push(key)
        if (typeof entry?.url === 'string' && entry.url) {
          void notifyOffscreenRelease(entry.url)
        }
      }
    }
    if (expiredKeys.length > 0) await area.remove(expiredKeys)
  } catch {
    // 清理失败不影响后续下载。
  }
}

chrome.downloads.onChanged.addListener((delta) => {
  const state = delta.state?.current
  if (state === 'complete' || state === 'interrupted') {
    void releaseDownloadBlob(delta.id)
  }
})

async function handleOffscreenDownload(
  message: OffscreenDownloadMessage,
): Promise<OffscreenDownloadResponse> {
  const expectedPrefix = `blob:${chrome.runtime.getURL('')}`
  if (!message.url.startsWith(expectedPrefix)) {
    return { ok: false, error: '下载地址不受信任' }
  }
  const filename = sanitizeDownloadFilename(message.filename)
  if (!filename) return { ok: false, error: '下载文件名不合法' }
  try {
    const downloadId = await downloadWithChrome(message.url, filename)
    await registerPendingDownload(downloadId, message.url)
    return { ok: true, downloadId }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '浏览器下载失败',
    }
  }
}

async function handleDirectUrlDownload(
  message: DirectUrlDownloadMessage,
): Promise<OffscreenDownloadResponse> {
  if (!isAllowedMediaUrl(message.url)) {
    return { ok: false, error: '媒体线路不在允许的域名范围内' }
  }
  const filename = sanitizeDownloadFilename(message.filename)
  if (!filename) return { ok: false, error: '下载文件名不合法' }
  try {
    const downloadId = await downloadWithChrome(message.url, filename)
    return { ok: true, downloadId }
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : '浏览器下载失败',
    }
  }
}

async function handleMessage(message: ApiRequestMessage): Promise<unknown> {
  if (!isAllowedPath(message.path)) {
    return { ok: false, error: { kind: 'invalid', message: '不支持的接口路径' } }
  }
  return handleApiProxy(message.path, message.params)
}

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!isBackgroundMessage(message)) return
  if (message.type === 'offscreen.ensure') {
    void ensureOffscreenDocument()
      .then(() => respondSafely(sendResponse, { ok: true } satisfies EnsureOffscreenResponse))
      .catch((error: unknown) => {
        respondSafely(sendResponse, {
          ok: false,
          error: error instanceof Error ? error.message : '无法启动下载组件',
        } satisfies EnsureOffscreenResponse)
      })
    return true
  }
  if (message.type === 'downloads.download') {
    if (!isOffscreenSender(sender)) {
      respondSafely(sendResponse, {
        ok: false,
        error: '请求来源不受信任',
      } satisfies OffscreenDownloadResponse)
      return true
    }
    void handleOffscreenDownload(message)
      .then((response) => respondSafely(sendResponse, response))
      .catch((error: unknown) => {
        respondSafely(sendResponse, {
          ok: false,
          error: error instanceof Error ? error.message : '浏览器下载失败',
        } satisfies OffscreenDownloadResponse)
      })
    return true
  }
  if (!isBilibiliPageSender(sender)) {
    respondSafely(sendResponse, {
      ok: false,
      error: { kind: 'invalid', message: '请求来源不受信任' },
    })
    return true
  }
  if (message.type === 'downloads.downloadUrl') {
    void handleDirectUrlDownload(message)
      .then((response) => respondSafely(sendResponse, response))
      .catch((error: unknown) => {
        respondSafely(sendResponse, {
          ok: false,
          error: error instanceof Error ? error.message : '浏览器下载失败',
        } satisfies OffscreenDownloadResponse)
      })
    return true
  }
  void handleMessage(message)
    .then((response) => respondSafely(sendResponse, response))
    .catch((error: unknown) => {
      respondSafely(sendResponse, {
        ok: false,
        error: {
          kind: 'invalid',
          message: error instanceof Error ? error.message : '后台处理失败',
        },
      })
    })
  return true
})

void configureDnr().catch((error: unknown) => {
  console.warn('[Bilix] 配置网络规则失败', error)
})
void purgeExpiredPendingDownloads().catch(() => {})
