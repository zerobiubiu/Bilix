import type { BiliApiClient } from '../api/client'
import { describeError } from '../api/errors'
import type { BiliBridgeClient } from '../bridge/isolatedClient'
import type { PlayerManifestSnapshot } from '../bridge/protocol'
import { normalizeCoverUrl } from '../utils/url'
import { isPlainObject, readNumber, readPositiveInt, readString } from '../utils/guards'
import type { PageKind, RouteInfo } from './routeWatcher'

export interface VideoPageContext {
  pageKind: PageKind
  bvid: string
  aid: number
  cid: number
  epId?: string
  seasonId?: number
  page: number
  pageCount: number
  title: string
  cover: string | null
  duration: number
}

export class ContextResolutionError extends Error {
  readonly code: 'unsupported' | 'not_found' | 'invalid' | 'aborted'

  constructor(message: string, code: ContextResolutionError['code']) {
    super(message)
    this.name = 'ContextResolutionError'
    this.code = code
  }
}

interface BilixInitialStateWindow extends Window {
  __INITIAL_STATE__?: unknown
}

export function isContextPageKind(kind: PageKind): boolean {
  return kind === 'video' || kind === 'bangumi' || kind === 'playlist' || kind === 'watchlater'
}

function buildContextFromViewData(
  raw: unknown,
  wantedPage: number,
  pageKind: PageKind = 'video',
): VideoPageContext | null {
  if (!isPlainObject(raw)) return null
  const bvid = readString(raw, 'bvid')
  const aid = readPositiveInt(raw, 'aid')
  const title = readString(raw, 'title')
  if (!bvid || !/^BV[0-9A-Za-z]+$/.test(bvid) || !aid || !title) return null

  const pagesRaw = raw.pages
  const pages = Array.isArray(pagesRaw) ? pagesRaw.filter(isPlainObject) : []
  let selected: Record<string, unknown> | null = null
  let cid: number | null = null

  if (pages.length > 0) {
    selected =
      pages.find((entry) => {
        const pageNumber = readPositiveInt(entry, 'page')
        return pageNumber === wantedPage
      }) ?? null
    if (!selected && wantedPage === 1) {
      const first = pages[0]!
      const firstPage = readPositiveInt(first, 'page')
      if (firstPage === undefined || firstPage === 1) selected = first
    }
    if (!selected) return null
    cid = readPositiveInt(selected, 'cid') ?? null
  } else {
    if (wantedPage !== 1) return null
    cid = readPositiveInt(raw, 'cid') ?? null
  }

  if (!cid) return null
  const page = selected ? (readPositiveInt(selected, 'page') ?? wantedPage) : wantedPage
  const part = selected ? readString(selected, 'part') : undefined
  const pageCount = pages.length || 1
  const displayTitle = pages.length > 1 && part ? `${title} P${page} ${part}` : title
  const duration =
    (selected ? readPositiveInt(selected, 'duration') : undefined) ??
    readPositiveInt(raw, 'duration') ??
    0
  const pic = readString(raw, 'pic')

  return {
    pageKind,
    bvid,
    aid,
    cid,
    page,
    pageCount,
    title: displayTitle,
    cover: pic ? normalizeCoverUrl(pic) : null,
    duration,
  }
}

function tryInlineContext(
  route: RouteInfo,
  resolvedBvid?: string,
  resolvedAid?: number,
): VideoPageContext | null {
  const pageWindow: BilixInitialStateWindow = window
  const initialState = pageWindow.__INITIAL_STATE__
  if (!isPlainObject(initialState)) return null
  const videoData = initialState.videoData
  if (!isPlainObject(videoData)) return null
  const inlineBvid = readString(videoData, 'bvid')
  const inlineAid = readPositiveInt(videoData, 'aid')
  const wantedBvid = resolvedBvid ?? route.bvid
  const wantedAid = resolvedAid ?? route.aid
  const matches = wantedBvid
    ? inlineBvid === wantedBvid
    : wantedAid
      ? inlineAid === wantedAid
      : false
  if (!matches) return null
  return buildContextFromViewData(videoData, route.page, route.pageKind)
}

export interface PgcSeasonEpisode {
  epId: number
  aid: number | null
  bvid: string | null
  cid: number | null
  title: string
  longTitle: string | null
  cover: string | null
  durationSec: number
}

export interface PgcSeasonInfo {
  seasonId: number | null
  title: string
  cover: string | null
  episodes: PgcSeasonEpisode[]
}

function unwrapPgcEnvelope(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null
  if (isPlainObject(raw.result)) return raw.result
  if (isPlainObject(raw.data)) {
    if (isPlainObject(raw.data.result)) return raw.data.result
    return raw.data
  }
  return raw
}

export function parsePgcSeasonResponse(raw: unknown): PgcSeasonInfo | null {
  const result = unwrapPgcEnvelope(raw)
  if (!result) return null
  const title = readString(result, 'title') ?? readString(result, 'season_title') ?? ''
  const coverRaw = readString(result, 'cover')
  const episodeArrays: unknown[] = []
  if (Array.isArray(result.episodes)) episodeArrays.push(...result.episodes)
  if (Array.isArray(result.section)) {
    for (const section of result.section) {
      if (isPlainObject(section) && Array.isArray(section.episodes)) {
        episodeArrays.push(...section.episodes)
      }
    }
  }
  const episodes: PgcSeasonEpisode[] = []
  for (const item of episodeArrays) {
    if (!isPlainObject(item)) continue
    const epId = readPositiveInt(item, 'ep_id') ?? readPositiveInt(item, 'id')
    if (!epId) continue
    const durationRaw = readNumber(item, 'duration') ?? 0
    const durationSec =
      durationRaw > 1000 ? Math.max(0, Math.round(durationRaw / 1000)) : Math.max(0, Math.round(durationRaw))
    episodes.push({
      epId,
      aid: readPositiveInt(item, 'aid') ?? null,
      bvid: readString(item, 'bvid') ?? null,
      cid: readPositiveInt(item, 'cid') ?? null,
      title: readString(item, 'long_title') ?? readString(item, 'title') ?? '',
      longTitle: readString(item, 'long_title') ?? null,
      cover: readString(item, 'cover') ?? null,
      durationSec,
    })
  }
  if (!title && episodes.length === 0) return null
  return {
    seasonId:
      readPositiveInt(result, 'season_id') ?? readPositiveInt(result, 'seasonId') ?? null,
    title,
    cover: coverRaw ? normalizeCoverUrl(coverRaw) : null,
    episodes,
  }
}

function delay(ms: number, signal: AbortSignal): Promise<void> {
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

async function requestPlayerManifest(
  bridge: BiliBridgeClient | undefined,
  signal: AbortSignal,
  attempts = 1,
): Promise<PlayerManifestSnapshot | null> {
  if (!bridge) return null
  let last: PlayerManifestSnapshot | null = null
  for (let attempt = 0; attempt < Math.max(1, attempts); attempt += 1) {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    try {
      const manifest = await bridge.request('player.getManifest', undefined, signal)
      last = manifest
      if (manifest && (manifest.cid || manifest.episodeId || manifest.aid)) return manifest
    } catch (error) {
      if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    }
    if (attempt + 1 < attempts) await delay(200, signal)
  }
  return last
}

async function resolveBangumiContext(
  route: RouteInfo,
  api: BiliApiClient,
  signal: AbortSignal,
  bridge?: BiliBridgeClient,
): Promise<VideoPageContext> {
  const manifest = await requestPlayerManifest(bridge, signal, 3)
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')

  let season: PgcSeasonInfo | null = null
  let seasonError: string | null = null
  const seasonEpId = route.ep ?? (manifest?.episodeId ? String(manifest.episodeId) : undefined)
  if (seasonEpId || route.ss) {
    try {
      const raw = seasonEpId
        ? await api.getPgcSeason({ epId: seasonEpId })
        : await api.getPgcSeason({ seasonId: route.ss! })
      season = parsePgcSeasonResponse(raw)
    } catch (error) {
      if (signal.aborted) throw new DOMException('已取消', 'AbortError')
      seasonError = describeError(error)
    }
  }
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')

  const targetEpisodeId =
    seasonEpId ??
    (manifest?.episodeId ? String(manifest.episodeId) : undefined) ??
    (season?.episodes[0] ? String(season.episodes[0].epId) : undefined)
  const episode =
    (targetEpisodeId
      ? season?.episodes.find((item) => String(item.epId) === targetEpisodeId)
      : null) ??
    (manifest?.episodeId
      ? season?.episodes.find((item) => item.epId === manifest.episodeId)
      : null) ??
    null

  const manifestMatches =
    Boolean(manifest?.episodeId) && Boolean(targetEpisodeId) &&
    String(manifest?.episodeId) === targetEpisodeId
  const aid = (manifestMatches ? manifest?.aid : null) ?? episode?.aid ?? manifest?.aid ?? null
  const cid = (manifestMatches ? manifest?.cid : null) ?? episode?.cid ?? manifest?.cid ?? null
  if (!aid || !cid) {
    const extra = seasonError ? `（番剧信息接口失败：${seasonError}）` : ''
    throw new ContextResolutionError(`无法解析番剧播放信息（缺少 aid/cid）${extra}`, 'not_found')
  }

  const topTitle =
    document.querySelector<HTMLElement>('.bpx-player-top-title')?.textContent?.trim() ||
    document.title.trim()
  const episodeTitle = episode?.title || episode?.longTitle || ''
  let title = season?.title
    ? episodeTitle
      ? `${season.title} · ${episodeTitle}`
      : season.title
    : topTitle || '番剧'
  if (!title) title = '番剧'
  const coverRaw = season?.cover ?? episode?.cover ?? null
  const cover = coverRaw ? normalizeCoverUrl(coverRaw) : null
  let duration = episode?.durationSec ?? 0
  if (!duration) {
    const video = document.querySelector<HTMLVideoElement>('.bpx-player-video-wrap video, video')
    if (video && Number.isFinite(video.duration) && video.duration > 0) {
      duration = Math.round(video.duration)
    }
  }

  return {
    pageKind: 'bangumi',
    bvid: manifest?.bvid ?? episode?.bvid ?? '',
    aid,
    cid,
    epId: targetEpisodeId,
    seasonId: season?.seasonId ?? manifest?.seasonId ?? (route.ss ? Number(route.ss) : undefined),
    page: 1,
    pageCount: 1,
    title,
    cover,
    duration,
  }
}

export async function resolveVideoContext(
  route: RouteInfo,
  api: BiliApiClient,
  signal: AbortSignal,
  bridge?: BiliBridgeClient,
): Promise<VideoPageContext> {
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')
  if (!isContextPageKind(route.pageKind)) {
    throw new ContextResolutionError('当前页面类型暂未支持完整工具箱信息', 'unsupported')
  }
  if (route.pageKind === 'bangumi') {
    return resolveBangumiContext(route, api, signal, bridge)
  }

  let bvid = route.bvid
  let aid = route.aid
  if (!bvid && !aid && bridge) {
    const manifest = await requestPlayerManifest(bridge, signal, 2)
    if (manifest?.bvid) bvid = manifest.bvid
    else if (manifest?.aid) aid = manifest.aid
  }
  if (!bvid && !aid) {
    throw new ContextResolutionError('无法从地址识别视频编号', 'invalid')
  }

  const inline = tryInlineContext(route, bvid, aid)
  if (inline) return inline

  let raw: unknown
  try {
    raw = await api.getVideoView(bvid ? { bvid } : { aid: aid! })
  } catch (error) {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    throw new ContextResolutionError(`视频信息获取失败：${describeError(error)}`, 'invalid')
  }
  if (signal.aborted) throw new DOMException('已取消', 'AbortError')

  if (!isPlainObject(raw)) {
    throw new ContextResolutionError('视频信息接口返回格式异常', 'invalid')
  }
  const resultBvid = readString(raw, 'bvid')
  const resultAid = readPositiveInt(raw, 'aid')
  if ((bvid && resultBvid && resultBvid !== bvid) || (aid && resultAid && resultAid !== aid)) {
    throw new ContextResolutionError('视频信息与当前地址不匹配', 'invalid')
  }

  const context = buildContextFromViewData(raw, route.page, route.pageKind)
  if (!context) {
    throw new ContextResolutionError(
      route.page > 1 ? `未找到第 ${route.page} P 的视频信息` : '视频信息缺少有效的 CID',
      'not_found',
    )
  }
  return context
}
