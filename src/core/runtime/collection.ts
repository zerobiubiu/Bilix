import { parsePgcSeasonResponse } from './pageContext'
import { isPlainObject, readNumber, readPositiveInt, readString } from '../utils/guards'
import { sanitizeFilename } from '../utils/url'
import type { DownloadNamingMode } from '../storage/settings'

export type CollectionSourceKind =
  | 'pages'
  | 'ugc-season'
  | 'playlist'
  | 'bangumi'
  | 'watchlater'

export interface CollectionItem {
  id: string
  kind: 'video' | 'bangumi'
  bvid: string
  aid: number
  cid: number
  epId?: string
  title: string
  page: number
  pageCount: number
  durationSec: number
  order: number
}

export interface CollectionData {
  kind: CollectionSourceKind
  title: string
  items: CollectionItem[]
  totalCount: number
  hasMore: boolean
  nextCursor?: number | null
}

export interface MedialistInfo {
  title: string
  mediaCount: number
  mid: number | null
  upperName: string | null
}

function unwrapDataContainer(raw: unknown): Record<string, unknown> | null {
  if (!isPlainObject(raw)) return null
  if (isPlainObject(raw.data)) return raw.data
  if (isPlainObject(raw.result)) return raw.result
  return raw
}

function pageTitle(baseTitle: string, pageTitleRaw: string | undefined, pageNo: number): string {
  const part = pageTitleRaw?.trim()
  if (part && part !== baseTitle) return `${baseTitle} P${pageNo} ${part}`
  return `${baseTitle} P${pageNo}`
}

export function parseViewCollection(raw: unknown): CollectionData | null {
  const data = unwrapDataContainer(raw)
  if (!data) return null

  const baseBvid = readString(data, 'bvid') ?? ''
  const baseAid = readPositiveInt(data, 'aid') ?? 0
  const baseTitle = readString(data, 'title')?.trim() || '视频'
  const seasonRaw = data.ugc_season
  if (isPlainObject(seasonRaw)) {
    const seasonTitle = readString(seasonRaw, 'title')?.trim() || baseTitle
    const sections = Array.isArray(seasonRaw.sections)
      ? seasonRaw.sections.filter(isPlainObject)
      : []
    const items: CollectionItem[] = []
    for (const section of sections) {
      const episodes = Array.isArray(section.episodes)
        ? section.episodes.filter(isPlainObject)
        : []
      for (const episode of episodes) {
        const aid = readPositiveInt(episode, 'aid') ?? 0
        if (!aid) continue
        const bvid = readString(episode, 'bvid') ?? baseBvid
        const episodeTitle =
          readString(episode, 'title')?.trim() ||
          readString(episode.page, 'part')?.trim() ||
          `第 ${items.length + 1} 集`
        const pages = Array.isArray(episode.pages) ? episode.pages.filter(isPlainObject) : []
        if (pages.length > 1) {
          for (const pageRaw of pages) {
            const cid = readPositiveInt(pageRaw, 'cid')
            if (!cid) continue
            const pageNo = readPositiveInt(pageRaw, 'page') ?? 1
            const part = readString(pageRaw, 'part') ?? readString(pageRaw, 'title')
            items.push({
              id: `ugc:${aid}:${cid}`,
              kind: 'video',
              bvid,
              aid,
              cid,
              title: pageTitle(episodeTitle, part, pageNo),
              page: pageNo,
              pageCount: pages.length,
              durationSec: readNumber(pageRaw, 'duration') ?? 0,
              order: items.length + 1,
            })
          }
          continue
        }
        const singlePage = pages[0]
        const cid =
          readPositiveInt(episode, 'cid') ??
          readPositiveInt(episode.page, 'cid') ??
          readPositiveInt(singlePage, 'cid')
        if (!cid) continue
        items.push({
          id: `ugc:${aid}:${cid}`,
          kind: 'video',
          bvid,
          aid,
          cid,
          title: episodeTitle,
          page: readPositiveInt(singlePage, 'page') ?? readPositiveInt(episode.page, 'page') ?? 1,
          pageCount: 1,
          durationSec:
            readNumber(singlePage, 'duration') ??
            readNumber(episode.page, 'duration') ??
            readNumber(episode.arc, 'duration') ??
            0,
          order: items.length + 1,
        })
      }
    }
    if (items.length > 0) {
      return {
        kind: 'ugc-season',
        title: seasonTitle,
        items,
        totalCount: items.length,
        hasMore: false,
      }
    }
  }

  const pages = Array.isArray(data.pages) ? data.pages.filter(isPlainObject) : []
  if (pages.length > 1) {
    const items: CollectionItem[] = []
    for (let index = 0; index < pages.length; index += 1) {
      const pageRaw = pages[index]!
      const cid = readPositiveInt(pageRaw, 'cid')
      if (!cid) continue
      const pageNo = readPositiveInt(pageRaw, 'page') ?? index + 1
      const part = readString(pageRaw, 'part') ?? readString(pageRaw, 'title')
      items.push({
        id: `pages:${baseAid}:${cid}`,
        kind: 'video',
        bvid: baseBvid,
        aid: baseAid,
        cid,
        title: pageTitle(baseTitle, part, pageNo),
        page: pageNo,
        pageCount: pages.length,
        durationSec: readNumber(pageRaw, 'duration') ?? 0,
        order: pageNo,
      })
    }
    if (items.length > 0) {
      return {
        kind: 'pages',
        title: baseTitle,
        items,
        totalCount: items.length,
        hasMore: false,
      }
    }
  }
  return null
}

export function parsePgcCollection(raw: unknown, fallbackTitle = '番剧'): CollectionData | null {
  const season = parsePgcSeasonResponse(raw)
  if (!season) return null
  const items: CollectionItem[] = []
  for (const episode of season.episodes) {
    if (!episode.cid) continue
    items.push({
      id: `pgc:${episode.epId}`,
      kind: 'bangumi',
      bvid: episode.bvid ?? '',
      aid: episode.aid ?? 0,
      cid: episode.cid,
      epId: String(episode.epId),
      title: episode.title || episode.longTitle || `第 ${items.length + 1} 集`,
      page: 1,
      pageCount: 1,
      durationSec: episode.durationSec,
      order: items.length + 1,
    })
  }
  if (items.length === 0) return null
  return {
    kind: 'bangumi',
    title: season.title || fallbackTitle,
    items,
    totalCount: items.length,
    hasMore: false,
  }
}

export function parseMedialistInfo(raw: unknown): MedialistInfo | null {
  const data = unwrapDataContainer(raw)
  if (!data) return null
  const title = readString(data, 'title')?.trim()
  if (!title) return null
  const upper = isPlainObject(data.upper) ? data.upper : null
  return {
    title,
    mediaCount: Math.max(0, Math.round(readNumber(data, 'media_count') ?? 0)),
    mid: readPositiveInt(data, 'mid') ?? null,
    upperName: upper ? (readString(upper, 'name') ?? null) : null,
  }
}

function parseMedialistResource(
  resource: Record<string, unknown>,
  fallbackOrder: number,
): CollectionItem[] {
  const aid = readPositiveInt(resource, 'id') ?? readPositiveInt(resource, 'aid')
  if (!aid) return []
  const bvid = readString(resource, 'bv_id') ?? readString(resource, 'bvid') ?? ''
  const title = readString(resource, 'title')?.trim() || `视频 ${fallbackOrder}`
  const resourceIndex = readNumber(resource, 'index')
  const baseOrder =
    resourceIndex !== undefined && resourceIndex >= 0 ? Math.floor(resourceIndex) + 1 : fallbackOrder
  const pages = Array.isArray(resource.pages) ? resource.pages.filter(isPlainObject) : []
  if (pages.length > 1) {
    const items: CollectionItem[] = []
    for (let index = 0; index < pages.length; index += 1) {
      const pageRaw = pages[index]!
      const cid = readPositiveInt(pageRaw, 'id') ?? readPositiveInt(pageRaw, 'cid')
      if (!cid) continue
      const pageNo = readPositiveInt(pageRaw, 'page') ?? index + 1
      const part = readString(pageRaw, 'title') ?? readString(pageRaw, 'part')
      items.push({
        id: `playlist:${aid}:${cid}`,
        kind: 'video',
        bvid,
        aid,
        cid,
        title: pageTitle(title, part, pageNo),
        page: pageNo,
        pageCount: pages.length,
        durationSec: readNumber(pageRaw, 'duration') ?? 0,
        order: baseOrder,
      })
    }
    return items
  }
  const singlePage = pages[0]
  const cid =
    readPositiveInt(resource, 'cid') ??
    readPositiveInt(resource, 'page_cid') ??
    readPositiveInt(singlePage, 'id') ??
    readPositiveInt(singlePage, 'cid')
  if (!cid) return []
  return [
    {
      id: `playlist:${aid}:${cid}`,
      kind: 'video',
      bvid,
      aid,
      cid,
      title,
      page: readPositiveInt(resource, 'page') ?? readPositiveInt(singlePage, 'page') ?? 1,
      pageCount: 1,
      durationSec:
        readNumber(resource, 'duration') ?? readNumber(singlePage, 'duration') ?? 0,
      order: baseOrder,
    },
  ]
}

export function parseMedialistPage(
  raw: unknown,
  startOrder = 0,
): { items: CollectionItem[]; totalCount: number; hasMore: boolean; nextCursor: number | null } {
  const data = unwrapDataContainer(raw)
  if (!data) return { items: [], totalCount: 0, hasMore: false, nextCursor: null }
  const list = Array.isArray(data.media_list) ? data.media_list.filter(isPlainObject) : []
  const items: CollectionItem[] = []
  let lastAid: number | null = null
  for (let index = 0; index < list.length; index += 1) {
    const resource = list[index]!
    const aid = readPositiveInt(resource, 'id') ?? readPositiveInt(resource, 'aid')
    if (aid) lastAid = aid
    const parsed = parseMedialistResource(resource, startOrder + index + 1)
    for (const item of parsed) {
      // 同一资源的多 P 使用递增 order，避免“合集名称”命名时序号重复。
      if (items.some((existing) => existing.order === item.order)) {
        item.order = Math.max(...items.map((existing) => existing.order), item.order) + 1
      }
      items.push(item)
    }
  }
  return {
    items,
    totalCount: Math.max(0, Math.round(readNumber(data, 'total_count') ?? items.length)),
    hasMore: Boolean(data.has_more),
    nextCursor: lastAid,
  }
}

export function parseWatchLaterPage(raw: unknown, startOrder = 0): CollectionData {
  const data = unwrapDataContainer(raw)
  const list = data && Array.isArray(data.list) ? data.list.filter(isPlainObject) : []
  const items: CollectionItem[] = []
  for (let index = 0; index < list.length; index += 1) {
    const entry = list[index]!
    const aid = readPositiveInt(entry, 'aid') ?? 0
    const firstPage =
      Array.isArray(entry.pages) && isPlainObject(entry.pages[0]) ? entry.pages[0] : null
    const cid =
      readPositiveInt(entry, 'cid') ??
      readPositiveInt(entry.page, 'cid') ??
      readPositiveInt(firstPage, 'cid')
    if (!cid) continue
    const title = readString(entry, 'title')?.trim() || `视频 ${startOrder + index + 1}`
    const bangumi = isPlainObject(entry.bangumi) ? entry.bangumi : null
    const isPgc = Boolean(entry.is_pgc) && bangumi !== null
    const epId = isPgc
      ? readPositiveInt(bangumi, 'ep_id') ?? readPositiveInt(bangumi, 'epId')
      : undefined
    if (!aid && !(isPgc && epId)) continue
    items.push({
      id: isPgc && epId ? `watchlater-pgc:${epId}:${cid}` : `watchlater:${aid}:${cid}`,
      kind: isPgc && epId ? 'bangumi' : 'video',
      bvid: readString(entry, 'bvid') ?? '',
      aid,
      cid,
      epId: epId ? String(epId) : undefined,
      title,
      page: readPositiveInt(entry.page, 'page') ?? 1,
      pageCount: Array.isArray(entry.pages) ? Math.max(1, entry.pages.length) : 1,
      durationSec: readNumber(entry, 'duration') ?? 0,
      order: startOrder + index + 1,
    })
  }
  const totalCount = Math.max(
    items.length,
    Math.round(readNumber(data, 'count') ?? items.length),
  )
  return {
    kind: 'watchlater',
    title: '稍后再看',
    items,
    totalCount,
    hasMore: false,
  }
}

export function renumberCollectionItems(items: CollectionItem[]): CollectionItem[] {
  return items.map((item, index) => ({
    ...item,
    order: index + 1,
  }))
}

export interface BatchBaseNameParams {
  itemTitle: string
  collectionTitle: string
  mode: DownloadNamingMode
  selectedCount: number
  order: number
  totalCount: number
}

export function buildBatchFileBaseName(params: BatchBaseNameParams): string {
  const collectionTitle = params.collectionTitle.trim()
  if (params.mode === 'collection' && collectionTitle) {
    if (params.selectedCount <= 1) {
      return sanitizeFilename(collectionTitle, 'bilibili')
    }
    const width = Math.max(2, String(Math.max(1, params.totalCount)).length)
    const order = String(Math.max(1, params.order)).padStart(width, '0')
    return sanitizeFilename(`${collectionTitle}-${order}`, 'bilibili')
  }
  return sanitizeFilename(params.itemTitle.trim() || collectionTitle || 'bilibili', 'bilibili')
}
