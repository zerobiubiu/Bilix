import type { BiliApiClient } from '../../core/api/client'
import { isAbortError, describeError } from '../../core/api/errors'
import { extensionForFormat, type SubtitleFormat } from '../../core/api/subtitleFormat'
import { OffscreenRequestError, requestSubtitleDownloadOffscreen } from '../../core/api/transport'
import type { VideoPageContext } from '../../core/runtime/pageContext'
import { isPlainObject } from '../../core/utils/guards'
import { normalizeHttpsUrl, sanitizeFilename } from '../../core/utils/url'

export type SubtitleSource = 'wbi' | 'dm-view'
export type SubtitleOwnership = 'verified' | 'query'

export interface DiscoveredSubtitleTrack {
  id: string
  lan: string
  lanDoc: string
  url: string
  source: SubtitleSource
  verifiedBy: 'verified' | 'query'
  aiType?: number
}

export interface SubtitleDiscoveryResult {
  tracks: DiscoveredSubtitleTrack[]
  notice: string | null
}

const PROD_PATH_PREFIX = '/bfs/ai_subtitle/prod'
const DIGEST_LENGTHS = [16, 32, 40, 64, 128]
const HEX_RE = /^[0-9a-f]+$/i

function getProductionBody(url: string): { body: string; suffix: string } | null {
  let pathname: string
  try {
    pathname = new URL(url).pathname
  } catch {
    return null
  }
  if (!pathname.startsWith(PROD_PATH_PREFIX)) return null
  const after = pathname.slice(PROD_PATH_PREFIX.length)
  if (after && !after.startsWith('/')) return null
  const objectPath = after.startsWith('/') ? after.slice(1) : after
  const slash = objectPath.indexOf('/')
  return slash < 0
    ? { body: objectPath, suffix: '' }
    : { body: objectPath.slice(0, slash), suffix: objectPath.slice(slash) }
}

function isDigest(value: string): boolean {
  return DIGEST_LENGTHS.includes(value.length) && HEX_RE.test(value)
}

function mentionsNumber(url: string, number: number): boolean {
  return Boolean(number) && new RegExp(`(^|[^0-9])${number}([^0-9]|$)`).test(url)
}

export function classifySubtitleOwnership(
  url: string,
  aid: number,
  cid: number,
): 'verified' | 'foreign' | 'query' {
  const prod = getProductionBody(url)
  if (prod) {
    const expected = `${aid}${cid}`
    if (prod.body.startsWith(expected)) {
      const kind = isDigest(prod.body.slice(expected.length)) ? 'verified' : 'foreign'
      return prod.suffix ? (kind === 'foreign' ? 'foreign' : 'query') : kind
    }
    for (const length of DIGEST_LENGTHS) {
      if (prod.body.length <= length) continue
      const ids = prod.body.slice(0, prod.body.length - length)
      const digest = prod.body.slice(-length)
      if (/^\d{16,}$/.test(ids) && HEX_RE.test(digest)) return 'foreign'
    }
    return 'query'
  }

  const hasAid = mentionsNumber(url, aid)
  const hasCid = mentionsNumber(url, cid)
  if (hasAid && hasCid) return 'verified'
  if (hasAid) return 'foreign'
  return 'query'
}

function languageScore(lan: string): number {
  if (lan === 'ai-zh') return 100
  if (lan === 'zh-Hans') return 90
  if (lan === 'zh-CN') return 85
  if (lan === 'zh-Hant') return 80
  if (lan === 'zh-HK') return 75
  if (lan === 'en-US') return 60
  if (lan.startsWith('en')) return 55
  if (lan.startsWith('ai-')) return 50
  return 10
}

function extractTracks(
  data: unknown,
  source: SubtitleSource,
  aid: number,
  cid: number,
): DiscoveredSubtitleTrack[] {
  if (!isPlainObject(data)) return []
  const subtitle = data.subtitle
  if (!isPlainObject(subtitle)) return []
  const rawList = subtitle.subtitles
  if (!Array.isArray(rawList)) return []

  const tracks: DiscoveredSubtitleTrack[] = []
  for (const item of rawList) {
    if (!isPlainObject(item)) continue
    const lan = typeof item.lan === 'string' ? item.lan.trim() : ''
    if (!lan) continue
    const lanDoc =
      typeof item.lan_doc === 'string' && item.lan_doc.trim()
        ? item.lan_doc.trim()
        : lan
    const rawUrl = typeof item.subtitle_url === 'string' ? item.subtitle_url : ''
    const url = normalizeHttpsUrl(rawUrl)
    if (!url) continue

    const ownership = classifySubtitleOwnership(url, aid, cid)
    if (ownership === 'foreign') continue
    const id =
      typeof item.id === 'string'
        ? item.id
        : typeof item.id === 'number'
          ? String(item.id)
          : `${lan}-${tracks.length}`
    tracks.push({
      id,
      lan,
      lanDoc,
      url,
      source,
      verifiedBy: ownership,
      aiType: typeof item.ai_type === 'number' ? item.ai_type : undefined,
    })
  }
  return tracks
}

function trackScore(track: DiscoveredSubtitleTrack): number {
  return (track.verifiedBy === 'verified' ? 2 : 0) + (track.source === 'wbi' ? 1 : 0)
}

function mergeTracks(candidates: DiscoveredSubtitleTrack[]): DiscoveredSubtitleTrack[] {
  const byLanguage = new Map<string, DiscoveredSubtitleTrack>()
  for (const track of candidates) {
    const key = track.lan
    const existing = byLanguage.get(key)
    if (!existing || trackScore(track) > trackScore(existing)) {
      byLanguage.set(key, track)
    }
  }
  return [...byLanguage.values()].sort((a, b) => {
    const verifiedDelta =
      (b.verifiedBy === 'verified' ? 1 : 0) - (a.verifiedBy === 'verified' ? 1 : 0)
    if (verifiedDelta !== 0) return verifiedDelta
    return languageScore(b.lan) - languageScore(a.lan)
  })
}

function guardAbort<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException('已取消', 'AbortError'))
  const { promise: guarded, resolve, reject } = Promise.withResolvers<T>()
  const onAbort = () => reject(new DOMException('已取消', 'AbortError'))
  signal.addEventListener('abort', onAbort, { once: true })
  promise.then(
    (value) => {
      signal.removeEventListener('abort', onAbort)
      resolve(value)
    },
    (error: unknown) => {
      signal.removeEventListener('abort', onAbort)
      reject(error)
    },
  )
  return guarded
}

export async function discoverSubtitleTracks(
  context: VideoPageContext,
  api: BiliApiClient,
  signal: AbortSignal,
): Promise<SubtitleDiscoveryResult> {
  const [signedResult, dmViewResult] = await Promise.allSettled([
    guardAbort(api.getSignedPlayerSubtitles(context.aid, context.cid), signal),
    guardAbort(api.getDmViewSubtitles(context.aid, context.cid), signal),
  ])
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')

  const candidates: DiscoveredSubtitleTrack[] = []
  const errors: string[] = []

  if (signedResult.status === 'fulfilled') {
    candidates.push(...extractTracks(signedResult.value, 'wbi', context.aid, context.cid))
  } else if (!isAbortError(signedResult.reason)) {
    errors.push(describeError(signedResult.reason))
  }

  if (dmViewResult.status === 'fulfilled') {
    candidates.push(...extractTracks(dmViewResult.value, 'dm-view', context.aid, context.cid))
  } else if (!isAbortError(dmViewResult.reason)) {
    errors.push(describeError(dmViewResult.reason))
  }

  const tracks = mergeTracks(candidates)
  if (tracks.length > 0) {
    return { tracks, notice: null }
  }

  if (signedResult.status === 'rejected' && dmViewResult.status === 'rejected') {
    return {
      tracks: [],
      notice: `字幕列表获取失败：${errors[0] || '网络错误'}`,
    }
  }
  return {
    tracks: [],
    notice: '当前视频没有可用的 CC / AI 字幕（未登录时部分字幕可能不可见）',
  }
}

export function buildSubtitleFilename(
  context: VideoPageContext,
  track: DiscoveredSubtitleTrack,
  format: SubtitleFormat,
): string {
  const pageSuffix = context.pageCount > 1 ? ` P${context.page}` : ''
  const label = track.lanDoc || track.lan
  return `${sanitizeFilename(`${context.title}${pageSuffix}-${label}`, 'bilibili-subtitle')}.${extensionForFormat(format)}`
}

export async function downloadSubtitle(
  context: VideoPageContext,
  initialTrack: DiscoveredSubtitleTrack,
  format: SubtitleFormat,
  api: BiliApiClient,
  signal: AbortSignal,
): Promise<void> {
  const attempt = async (track: DiscoveredSubtitleTrack): Promise<void> => {
    await requestSubtitleDownloadOffscreen({
      url: track.url,
      format,
      filename: buildSubtitleFilename(context, track, format),
      video: {
        bvid: context.bvid,
        aid: context.aid,
        cid: context.cid,
        page: context.page,
        title: context.title,
      },
      track: {
        lan: track.lan,
        lanDoc: track.lanDoc,
        source: track.source,
      },
    })
  }

  try {
    await attempt(initialTrack)
  } catch (error) {
    const status = error instanceof OffscreenRequestError ? error.status : undefined
    if (status !== 403 && status !== 404) throw error
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')

    // 签名地址过期：重新获取字幕元数据，按语言匹配到新 URL 后重试一次。
    const refreshed = await discoverSubtitleTracks(context, api, signal)
    const nextTrack = refreshed.tracks.find((track) => track.lan === initialTrack.lan)
    if (!nextTrack) {
      throw new Error('字幕地址已失效，请刷新字幕列表后重试')
    }
    await attempt(nextTrack)
  }
}
