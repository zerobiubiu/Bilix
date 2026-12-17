import type { BiliApiClient } from '../../core/api/client'
import {
  parsePgcPlayUrlResponse,
  parsePlayUrlResponse,
  selectBestVideoTrack,
  type MediaTrack,
  type PlayUrlData,
} from '../../core/media/playurl'
import {
  parseMedialistInfo,
  parseMedialistPage,
  parsePgcCollection,
  parseViewCollection,
  parseWatchLaterPage,
  renumberCollectionItems,
  type CollectionData,
  type CollectionItem,
  type CollectionSourceKind,
} from '../../core/runtime/collection'
import type { VideoPageContext } from '../../core/runtime/pageContext'
import type { RouteInfo } from '../../core/runtime/routeWatcher'

const PLAYLIST_PAGE_SIZE = 20
const WATCH_LATER_PAGE_SIZE = 20
const MAX_PLAYLIST_ITEMS = 1000
const MAX_PLAYLIST_PAGES = 60
const MAX_WATCH_LATER_PAGES = 25

function ensureNotAborted(signal: AbortSignal): void {
  if (signal.aborted) {
    throw new DOMException('已取消', 'AbortError')
  }
}

export function parsePlaylistRouteId(route: RouteInfo): number | null {
  if (route.pageKind !== 'playlist') return null
  const match = /^\/list\/(\d+)\/?$/.exec(route.normalizedPath)
  if (!match) return null
  const id = Number(match[1])
  return Number.isSafeInteger(id) && id > 0 ? id : null
}

export function collectionKindLabel(kind: CollectionSourceKind): string {
  switch (kind) {
    case 'pages':
      return '多 P 视频'
    case 'ugc-season':
      return 'UP 合集'
    case 'playlist':
      return '播单'
    case 'bangumi':
      return '番剧选集'
    case 'watchlater':
      return '稍后再看'
  }
}

async function loadVideoCollection(
  api: BiliApiClient,
  context: VideoPageContext,
  signal: AbortSignal,
): Promise<CollectionData | null> {
  ensureNotAborted(signal)
  const raw = context.bvid
    ? await api.getVideoView({ bvid: context.bvid })
    : await api.getVideoView({ aid: context.aid })
  ensureNotAborted(signal)
  return parseViewCollection(raw)
}

async function loadBangumiCollection(
  api: BiliApiClient,
  context: VideoPageContext,
  signal: AbortSignal,
): Promise<CollectionData | null> {
  ensureNotAborted(signal)
  const raw = await api.getPgcSeason(
    context.epId
      ? { epId: context.epId }
      : context.seasonId
        ? { seasonId: String(context.seasonId) }
        : {},
  )
  ensureNotAborted(signal)
  return parsePgcCollection(raw)
}

async function loadWatchLaterCollection(
  api: BiliApiClient,
  signal: AbortSignal,
): Promise<CollectionData> {
  const items: CollectionItem[] = []
  let totalCount = 0
  for (let pn = 1; pn <= MAX_WATCH_LATER_PAGES; pn += 1) {
    ensureNotAborted(signal)
    const raw = await api.getWatchLaterPage({ pn, ps: WATCH_LATER_PAGE_SIZE })
    ensureNotAborted(signal)
    const page = parseWatchLaterPage(raw, items.length)
    items.push(...page.items)
    totalCount = Math.max(totalCount, page.totalCount)
    if (page.items.length < WATCH_LATER_PAGE_SIZE || items.length >= totalCount) break
  }
  return {
    kind: 'watchlater',
    title: '稍后再看',
    items: renumberCollectionItems(items),
    totalCount: Math.max(totalCount, items.length),
    hasMore: false,
  }
}

async function loadPlaylistFirstPage(
  api: BiliApiClient,
  playlistId: number,
  signal: AbortSignal,
): Promise<CollectionData | null> {
  ensureNotAborted(signal)
  let title = `播单 #${playlistId}`
  let infoTotal = 0
  try {
    const infoRaw = await api.getMedialistInfo({ bizId: playlistId })
    ensureNotAborted(signal)
    const info = parseMedialistInfo(infoRaw)
    if (info) {
      title = info.title
      infoTotal = info.mediaCount
    }
  } catch (error) {
    if (signal.aborted) throw new DOMException('已取消', 'AbortError')
    // 详情接口失败时仍可尝试列表接口，列表接口错误会再向外抛出。
    void error
  }
  ensureNotAborted(signal)
  const listRaw = await api.getMedialistResources({
    bizId: playlistId,
    ps: PLAYLIST_PAGE_SIZE,
    direction: false,
  })
  ensureNotAborted(signal)
  const page = parseMedialistPage(listRaw)
  if (page.items.length === 0) return null
  const totalCount = Math.max(infoTotal, page.totalCount, page.items.length)
  return {
    kind: 'playlist',
    title,
    items: renumberCollectionItems(page.items),
    totalCount,
    hasMore: Boolean(page.hasMore && page.nextCursor && page.items.length < totalCount),
    nextCursor: page.nextCursor,
  }
}

export async function loadCurrentCollection(
  api: BiliApiClient,
  route: RouteInfo,
  context: VideoPageContext,
  signal: AbortSignal,
): Promise<CollectionData | null> {
  ensureNotAborted(signal)
  if (route.pageKind === 'watchlater') {
    return loadWatchLaterCollection(api, signal)
  }
  if (route.pageKind === 'bangumi') {
    return loadBangumiCollection(api, context, signal)
  }
  if (route.pageKind === 'playlist') {
    const playlistId = parsePlaylistRouteId(route)
    if (playlistId) {
      const playlist = await loadPlaylistFirstPage(api, playlistId, signal)
      if (playlist) return playlist
    }
  }
  return loadVideoCollection(api, context, signal)
}

export async function loadRemainingPlaylistItems(
  api: BiliApiClient,
  playlistId: number,
  collection: CollectionData,
  signal: AbortSignal,
): Promise<CollectionData> {
  const items = [...collection.items]
  let totalCount = collection.totalCount
  let hasMore = collection.hasMore
  let nextCursor = collection.nextCursor ?? null
  let pagesLoaded = 0
  while (hasMore && nextCursor && pagesLoaded < MAX_PLAYLIST_PAGES && items.length < MAX_PLAYLIST_ITEMS) {
    ensureNotAborted(signal)
    const raw = await api.getMedialistResources({
      bizId: playlistId,
      ps: PLAYLIST_PAGE_SIZE,
      oid: nextCursor,
      direction: false,
    })
    ensureNotAborted(signal)
    const page = parseMedialistPage(raw, items.length)
    if (page.items.length === 0) {
      hasMore = false
      break
    }
    items.push(...page.items)
    totalCount = Math.max(totalCount, page.totalCount, items.length)
    pagesLoaded += 1
    const next = page.nextCursor
    hasMore =
      Boolean(page.hasMore) &&
      next !== null &&
      next !== nextCursor &&
      items.length < MAX_PLAYLIST_ITEMS
    nextCursor = next
  }
  return {
    ...collection,
    items: renumberCollectionItems(items),
    totalCount: Math.max(totalCount, items.length),
    hasMore: false,
    nextCursor: null,
  }
}

export function selectBatchVideoTrack(
  data: PlayUrlData,
  preferredQn: number,
): MediaTrack | null {
  const preferred = data.videoTracks.filter((track) => track.id === preferredQn)
  if (preferred.length > 0) return selectBestVideoTrack(preferred)
  if (data.videoTracks.length === 0) return null
  const availableIds = new Set(data.videoTracks.map((track) => track.id))
  for (const option of data.qualityOptions) {
    if (!availableIds.has(option.qn)) continue
    const track = selectBestVideoTrack(
      data.videoTracks.filter((item) => item.id === option.qn),
    )
    if (track) return track
  }
  const highestId = Math.max(...availableIds)
  return selectBestVideoTrack(data.videoTracks.filter((track) => track.id === highestId))
}

export async function fetchPlayUrlForCollectionItem(
  api: BiliApiClient,
  item: CollectionItem,
  qn: number,
): Promise<PlayUrlData> {
  if (item.kind === 'bangumi' && item.epId) {
    const raw = await api.getPgcPlayUrl({ epId: item.epId, cid: item.cid, qn })
    return parsePgcPlayUrlResponse(raw)
  }
  const raw = await api.getPlayUrl({ avid: item.aid, cid: item.cid, qn })
  return parsePlayUrlResponse(raw)
}
