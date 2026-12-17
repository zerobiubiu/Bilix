import type { BiliBridgeClient } from '../../core/bridge/isolatedClient'
import { findVideoElement } from '../../core/runtime/media'
import { requestCoverDownloadOffscreen } from '../../core/api/transport'
import { sanitizeFilename } from '../../core/utils/url'

function pad(value: number, width = 2): string {
  return String(value).padStart(width, '0')
}

export function formatTimecode(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  const total = Math.floor(safe)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return hours > 0
    ? `${pad(hours)}-${pad(minutes)}-${pad(secs)}`
    : `${pad(minutes)}-${pad(secs)}`
}

export function triggerBlobDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = filename
  anchor.rel = 'noopener'
  anchor.style.display = 'none'
  ;(document.body ?? document.documentElement).appendChild(anchor)
  anchor.click()
  anchor.remove()
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000)
}

async function readCurrentTime(bridge: BiliBridgeClient): Promise<number> {
  const video = findVideoElement()
  if (video && Number.isFinite(video.currentTime)) return video.currentTime
  const state = await bridge.request('player.getState')
  return Number.isFinite(state.currentTime) ? state.currentTime : 0
}

export async function buildTimestampedLink(bridge: BiliBridgeClient): Promise<string> {
  const seconds = Math.max(0, Math.floor(await readCurrentTime(bridge)))
  const url = new URL(location.href)
  url.searchParams.delete('t')
  url.searchParams.set('t', String(seconds))
  return url.toString()
}

async function captureViaCanvas(video: HTMLVideoElement): Promise<Blob | null> {
  if (video.videoWidth <= 0 || video.videoHeight <= 0) return null
  const canvas = document.createElement('canvas')
  canvas.width = video.videoWidth
  canvas.height = video.videoHeight
  const context = canvas.getContext('2d')
  if (!context) return null
  try {
    context.drawImage(video, 0, 0, canvas.width, canvas.height)
    const { promise, resolve } = Promise.withResolvers<Blob | null>()
    canvas.toBlob((result) => resolve(result), 'image/png')
    return await promise
  } catch {
    return null
  }
}

function dataUrlToBlob(dataUrl: string): Blob {
  const comma = dataUrl.indexOf(',')
  if (comma < 0) throw new Error('播放器返回的截图数据无效')
  const meta = dataUrl.slice(0, comma)
  const body = dataUrl.slice(comma + 1)
  const mimeMatch = /^data:([^;,]+)/.exec(meta)
  const mime = mimeMatch?.[1] || 'image/png'
  const binary = atob(body)
  const bytes = new Uint8Array(binary.length)
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i)
  return new Blob([bytes], { type: mime })
}

export async function captureCurrentFrame(
  bridge: BiliBridgeClient,
  title: string,
): Promise<string> {
  const video = findVideoElement()
  let blob: Blob | null = null
  if (video) {
    blob = await captureViaCanvas(video)
  }
  if (!blob) {
    const frame = await bridge.request('player.captureFrame')
    blob = dataUrlToBlob(frame.dataUrl)
  }

  const currentTime = video && Number.isFinite(video.currentTime) ? video.currentTime : 0
  const filename = `${sanitizeFilename(title, 'bilibili')}_${formatTimecode(currentTime)}.png`
  triggerBlobDownload(blob, filename)
  return filename
}

export async function downloadCoverImage(url: string, title: string): Promise<void> {
  const extensionMatch = /\.([a-z0-9]{3,5})$/i.exec(new URL(url).pathname)
  const extension = extensionMatch?.[1]?.toLowerCase() || 'jpg'
  const filename = `${sanitizeFilename(title, 'bilibili')}-cover.${extension}`
  await requestCoverDownloadOffscreen({ url, filename })
}
