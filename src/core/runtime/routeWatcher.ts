export type PageKind = 'video' | 'bangumi' | 'playlist' | 'watchlater' | 'other'

export interface RouteInfo {
  href: string
  pathname: string
  normalizedPath: string
  search: string
  pageKind: PageKind
  bvid?: string
  aid?: number
  oid?: number
  page: number
  ep?: string
  ss?: string
  isVideoRoute: boolean
  isPlayerRoute: boolean
  identityKey: string
}

interface RouteChangeSource {
  onRouteChanged(listener: (href: string) => void): () => void
}

const LOCALE_PREFIX =
  /^\/(?:en|th|vi|id|ja|zh-hant|zh-hans|ar|pt|es|tr|ru|ms)(?=\/)/i
const PLAYER_PATH =
  /^\/(?:video\/|bangumi\/play\/|list\/|medialist\/play\/|cheese\/play\/|festival\/)/

function normalizePathname(pathname: string): string {
  const stripped = pathname.replace(LOCALE_PREFIX, '')
  return stripped || '/'
}

export function parseBilibiliRoute(href: string): RouteInfo | null {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return null
  }
  const host = url.hostname.toLowerCase()
  if (host !== 'www.bilibili.com' && host !== 'bilibili.com') return null

  const normalizedPath = normalizePathname(url.pathname)
  const params = url.searchParams
  const rawPage = Number(params.get('p'))
  const page = Number.isInteger(rawPage) && rawPage > 0 ? rawPage : 1
  const search = url.search

  let pageKind: PageKind = 'other'
  let bvid: string | undefined
  let aid: number | undefined
  let oid: number | undefined
  let ep: string | undefined
  let ss: string | undefined
  let identityPart = normalizedPath

  const videoMatch = /^\/video\/(BV[0-9A-Za-z]+|av\d+)(?:\/|$)/.exec(normalizedPath)
  if (videoMatch) {
    pageKind = 'video'
    const token = videoMatch[1]!
    if (token.startsWith('BV')) {
      bvid = token
      identityPart = `${token}:p${page}`
    } else {
      aid = Number(token.slice(2))
      identityPart = `${token}:p${page}`
    }
  } else {
    const epMatch = /^\/bangumi\/play\/ep(\d+)/.exec(normalizedPath)
    const ssMatch = /^\/bangumi\/play\/ss(\d+)/.exec(normalizedPath)
    if (epMatch) {
      pageKind = 'bangumi'
      ep = epMatch[1]!
      identityPart = `ep${ep}`
    } else if (ssMatch) {
      pageKind = 'bangumi'
      ss = ssMatch[1]!
      identityPart = `ss${ss}`
    } else if (/^\/list\/watchlater(?:\/|$)/.test(normalizedPath) || /^\/watchlater\/list/.test(normalizedPath)) {
      pageKind = 'watchlater'
      const queryBvid = params.get('bvid')
      if (queryBvid && /^BV[0-9A-Za-z]+$/.test(queryBvid)) bvid = queryBvid
      const queryAid = Number(params.get('aid'))
      if (Number.isInteger(queryAid) && queryAid > 0) aid = queryAid
      const queryOid = Number(params.get('oid'))
      if (Number.isInteger(queryOid) && queryOid > 0) oid = queryOid
      identityPart = `${normalizedPath}:${bvid ?? (aid ? `av${aid}` : oid ? `oid${oid}` : '')}:p${page}`
    } else if (
      /^\/list\/(?:ml\d+|\d+)(?:\/|$)/.test(normalizedPath) ||
      /^\/medialist\/play\//.test(normalizedPath)
    ) {
      pageKind = 'playlist'
      const queryBvid = params.get('bvid')
      if (queryBvid && /^BV[0-9A-Za-z]+$/.test(queryBvid)) bvid = queryBvid
      const queryAid = Number(params.get('aid'))
      if (Number.isInteger(queryAid) && queryAid > 0) aid = queryAid
      const queryOid = Number(params.get('oid'))
      if (Number.isInteger(queryOid) && queryOid > 0) oid = queryOid
      identityPart = `${normalizedPath}:${bvid ?? (aid ? `av${aid}` : '')}:${oid ? `oid${oid}` : ''}:p${page}`
    }
  }

  const isVideoRoute = pageKind === 'video'
  const isPlayerRoute = PLAYER_PATH.test(normalizedPath)
  return {
    href,
    pathname: url.pathname,
    normalizedPath,
    search,
    pageKind,
    bvid,
    aid,
    oid,
    page,
    ep,
    ss,
    isVideoRoute,
    isPlayerRoute,
    identityKey: `${pageKind}:${identityPart}`,
  }
}

export class RouteWatcher {
  private readonly listeners = new Set<(route: RouteInfo) => void>()
  private readonly controller = new AbortController()
  private currentKey: string | null = null
  private scheduled = false
  private unsubscribeBridge: (() => void) | null = null
  private started = false

  constructor(private readonly bridge?: RouteChangeSource) {}

  subscribe(listener: (route: RouteInfo) => void): () => void {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  start(): void {
    if (this.started) return
    this.started = true

    const schedule = () => this.scheduleEmit()
    if (this.bridge) {
      this.unsubscribeBridge = this.bridge.onRouteChanged(schedule)
    }
    window.addEventListener('popstate', schedule, { signal: this.controller.signal })
    window.addEventListener('hashchange', schedule, { signal: this.controller.signal })
    window.addEventListener('pageshow', schedule, { signal: this.controller.signal })
    this.scheduleEmit()
  }

  stop(): void {
    this.controller.abort()
    this.unsubscribeBridge?.()
    this.unsubscribeBridge = null
    this.listeners.clear()
  }

  private scheduleEmit(): void {
    if (this.scheduled) return
    this.scheduled = true
    queueMicrotask(() => {
      this.scheduled = false
      const route = parseBilibiliRoute(location.href)
      if (!route || route.identityKey === this.currentKey) return
      this.currentKey = route.identityKey
      for (const listener of [...this.listeners]) {
        try {
          listener(route)
        } catch (error) {
          console.warn('[Bilix] 路由监听失败', error)
        }
      }
    })
  }
}
