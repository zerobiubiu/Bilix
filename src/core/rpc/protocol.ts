import type { SubtitleFormat, SubtitleTrackMeta, SubtitleVideoMeta } from '../api/subtitleFormat'

export const BILIX_NS = 'bilix' as const

export const API_PATHS = [
  '/x/web-interface/view',
  '/x/v1/medialist/info',
  '/x/v2/medialist/resource/list',
  '/x/v2/history/toview/web',
  '/x/player/wbi/v2',
  '/x/v2/dm/view',
  '/x/player/wbi/playurl',
  '/x/player/playurl',
  '/x/player/videoshot',
  '/pgc/player/web/v2/playurl',
  '/pgc/view/web/season',
] as const

export type BilixApiPath = (typeof API_PATHS)[number]

export interface ApiRequestMessage {
  ns: typeof BILIX_NS
  target: 'background'
  type: 'api.request'
  requestId: string
  path: BilixApiPath
  params: Record<string, string>
}

export interface EnsureOffscreenMessage {
  ns: typeof BILIX_NS
  target: 'background'
  type: 'offscreen.ensure'
  requestId: string
}

export interface OffscreenDownloadMessage {
  ns: typeof BILIX_NS
  target: 'background'
  type: 'downloads.download'
  requestId: string
  url: string
  filename: string
}

export interface DirectUrlDownloadMessage {
  ns: typeof BILIX_NS
  target: 'background'
  type: 'downloads.downloadUrl'
  requestId: string
  url: string
  filename: string
}

export type BackgroundMessage =
  | ApiRequestMessage
  | EnsureOffscreenMessage
  | OffscreenDownloadMessage
  | DirectUrlDownloadMessage

export type OffscreenDownloadResponse =
  | { ok: true; downloadId: number }
  | { ok: false; error: string }

export type ApiProxyErrorKind = 'http' | 'network' | 'invalid'

export interface ApiProxyError {
  kind: ApiProxyErrorKind
  status?: number
  message: string
}

export type ApiProxyResponse =
  | { ok: true; status: number; data: unknown }
  | { ok: false; error: ApiProxyError }

export type EnsureOffscreenResponse = { ok: true } | { ok: false; error: string }

export interface OffscreenSubtitleDownloadPayload {
  url: string
  format: SubtitleFormat
  filename: string
  video: SubtitleVideoMeta
  track: SubtitleTrackMeta
}

export interface OffscreenCoverDownloadPayload {
  url: string
  filename: string
}

export interface MediaSliceTrackSpec {
  urls: string[]
  initRange: string
  indexRange: string
}

export interface OffscreenMuxJobStartPayload {
  kind: 'mux' | 'direct'
  videoUrls: string[]
  audioUrls?: string[]
  filename: string
  maxBytes: number
  mimeType?: 'video/mp4' | 'audio/mp4'
}

export interface OffscreenSliceJobStartPayload {
  kind: 'slice'
  video: MediaSliceTrackSpec
  audio?: MediaSliceTrackSpec | null
  startSec: number
  endSec: number
  filename: string
  maxBytes?: number
}

export type OffscreenMediaJobStartPayload =
  | OffscreenMuxJobStartPayload
  | OffscreenSliceJobStartPayload

export interface OffscreenSidxInspectPayload {
  urls: string[]
  indexRange: string
}

export interface OffscreenMediaJobQueryPayload {
  jobId: string
}

export type MediaJobPhase = 'fetching' | 'muxing' | 'saving' | 'done' | 'error' | 'cancelled'

export interface MediaJobStatus {
  jobId: string
  state: 'running' | 'done' | 'error' | 'cancelled'
  phase: MediaJobPhase
  loadedBytes: number
  totalBytes: number
  speedBps: number
  error?: string
  errorCode?: string
  errorDetails?: unknown
  downloadId?: number
  blobReleased?: boolean
}

export interface OffscreenMediaJobStartResult {
  jobId: string
}

export interface OffscreenStats {
  activeBlobUrls: number
  releasedBlobUrls: number
  pendingMediaJobs: number
}

interface OffscreenRequestBase {
  ns: typeof BILIX_NS
  target: 'offscreen'
  type: 'offscreen.request'
  requestId: string
}

export interface OffscreenSubtitleDownloadRequest extends OffscreenRequestBase {
  action: 'subtitle.download'
  payload: OffscreenSubtitleDownloadPayload
}

export interface OffscreenCoverDownloadRequest extends OffscreenRequestBase {
  action: 'cover.download'
  payload: OffscreenCoverDownloadPayload
}

export interface OffscreenMediaJobStartRequest extends OffscreenRequestBase {
  action: 'media.job.start'
  payload: OffscreenMediaJobStartPayload
}

export interface OffscreenMediaJobStatusRequest extends OffscreenRequestBase {
  action: 'media.job.status'
  payload: OffscreenMediaJobQueryPayload
}

export interface OffscreenMediaJobCancelRequest extends OffscreenRequestBase {
  action: 'media.job.cancel'
  payload: OffscreenMediaJobQueryPayload
}

export interface OffscreenSidxInspectRequest extends OffscreenRequestBase {
  action: 'media.sidx.inspect'
  payload: OffscreenSidxInspectPayload
}

export interface OffscreenStatsRequest extends OffscreenRequestBase {
  action: 'download.stats'
  payload: Record<string, never>
}

export type OffscreenRequestMessage =
  | OffscreenSubtitleDownloadRequest
  | OffscreenCoverDownloadRequest
  | OffscreenMediaJobStartRequest
  | OffscreenMediaJobStatusRequest
  | OffscreenMediaJobCancelRequest
  | OffscreenSidxInspectRequest
  | OffscreenStatsRequest

export type OffscreenActionResult = string

export type OffscreenResponse<T = unknown> =
  | { ok: true; data: T }
  | { ok: false; error: string; status?: number; code?: string; details?: unknown }

export interface OffscreenReleaseBlobMessage {
  ns: typeof BILIX_NS
  target: 'offscreen'
  type: 'offscreen.releaseBlob'
  url: string
}

const OFFSCREEN_ACTIONS = new Set<string>([
  'subtitle.download',
  'cover.download',
  'media.job.start',
  'media.job.status',
  'media.job.cancel',
  'media.sidx.inspect',
  'download.stats',
])

export function isBackgroundMessage(value: unknown): value is BackgroundMessage {
  if (!value || typeof value !== 'object') return false
  return (
    'ns' in value &&
    value.ns === BILIX_NS &&
    'target' in value &&
    value.target === 'background' &&
    'type' in value &&
    typeof value.type === 'string'
  )
}

export function isOffscreenRequest(value: unknown): value is OffscreenRequestMessage {
  if (!value || typeof value !== 'object') return false
  if (!('ns' in value) || value.ns !== BILIX_NS) return false
  if (!('target' in value) || value.target !== 'offscreen') return false
  if (!('type' in value) || value.type !== 'offscreen.request') return false
  if (!('requestId' in value) || typeof value.requestId !== 'string') return false
  if (!('payload' in value) || !value.payload || typeof value.payload !== 'object') return false
  return 'action' in value && typeof value.action === 'string' && OFFSCREEN_ACTIONS.has(value.action)
}

export function isOffscreenReleaseMessage(value: unknown): value is OffscreenReleaseBlobMessage {
  if (!value || typeof value !== 'object') return false
  return (
    'ns' in value &&
    value.ns === BILIX_NS &&
    'target' in value &&
    value.target === 'offscreen' &&
    'type' in value &&
    value.type === 'offscreen.releaseBlob' &&
    'url' in value &&
    typeof value.url === 'string'
  )
}
