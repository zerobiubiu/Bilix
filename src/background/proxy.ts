import { getMixinKey, keyFromUrl, signWbiParams } from '../core/api/wbi'
import type { ApiProxyResponse, BilixApiPath } from '../core/rpc/protocol'
import { isPlainObject } from '../core/utils/guards'

const API_BASE = 'https://api.bilibili.com'
const NAV_URL = `${API_BASE}/x/web-interface/nav`
const KEY_TTL_MS = 15 * 60 * 1000
const REQUEST_TIMEOUT_MS = 15_000
const MAX_METADATA_BYTES = 3 * 1024 * 1024

interface AllowedEndpoint {
  keys: readonly string[]
  signed: boolean
}

const ALLOWED_ENDPOINTS: Record<BilixApiPath, AllowedEndpoint> = {
  '/x/web-interface/view': { keys: ['bvid', 'aid'], signed: false },
  '/x/v1/medialist/info': { keys: ['type', 'biz_id', 'tid'], signed: false },
  '/x/v2/medialist/resource/list': {
    keys: [
      'type',
      'biz_id',
      'ps',
      'desc',
      'sort_field',
      'tid',
      'oid',
      'otype',
      'with_current',
      'direction',
    ],
    signed: false,
  },
  '/x/v2/history/toview/web': { keys: ['pn', 'ps'], signed: false },
  '/x/player/wbi/v2': { keys: ['aid', 'cid'], signed: true },
  '/x/v2/dm/view': { keys: ['aid', 'oid', 'type'], signed: false },
  '/x/player/wbi/playurl': {
    keys: ['avid', 'cid', 'qn', 'fnval', 'fnver', 'fourk', 'otype'],
    signed: true,
  },
  '/x/player/playurl': {
    keys: ['avid', 'cid', 'qn', 'fnval', 'fnver', 'fourk', 'otype'],
    signed: false,
  },
  '/x/player/videoshot': {
    keys: ['aid', 'cid', 'index'],
    signed: false,
  },
  '/pgc/player/web/v2/playurl': {
    keys: ['ep_id', 'cid', 'qn', 'fnval', 'fnver', 'fourk', 'otype'],
    signed: false,
  },
  '/pgc/view/web/season': { keys: ['ep_id', 'season_id'], signed: false },
}

interface WbiKeys {
  mixinKey: string
  fetchedAt: number
}

interface RawFetchResult {
  status: number
  json: unknown
}

let cachedKeys: WbiKeys | null = null
let pendingKeys: Promise<WbiKeys> | null = null

function isAllowedValue(key: string, value: string): boolean {
  if (key === 'bvid') return /^BV[0-9A-Za-z]{8,14}$/.test(value)
  if (key === 'type') return value === '1'
  if (key === 'otype') return value === 'json' || value === '2'
  if (
    key === 'desc' ||
    key === 'with_current' ||
    key === 'direction' ||
    key === 'preview' ||
    key === 'use_pn'
  ) {
    return value === 'true' || value === 'false'
  }
  if (key === 'fnval' || key === 'fnver' || key === 'fourk') {
    return /^\d{1,6}$/.test(value)
  }
  if (key === 'tid' || key === 'sort_field' || key === 'pn') {
    return /^\d{1,8}$/.test(value)
  }
  return /^\d{1,20}$/.test(value) && Number(value) > 0
}

function validateParams(
  path: BilixApiPath,
  params: Record<string, string>,
): Record<string, string> | null {
  const config = ALLOWED_ENDPOINTS[path]
  const keys = Object.keys(params)
  if (keys.length === 0) return null
  if (keys.some((key) => !config.keys.includes(key))) return null
  if (keys.some((key) => !isAllowedValue(key, params[key]!))) return null

  if (path === '/x/web-interface/view' && !params.bvid && !params.aid) return null
  if (
    path === '/x/v1/medialist/info' &&
    (!params.type || !params.biz_id || params.tid === undefined)
  ) {
    return null
  }
  if (
    path === '/x/v2/medialist/resource/list' &&
    (!params.type || !params.biz_id || !params.ps || !params.direction || !params.desc)
  ) {
    return null
  }
  if (path === '/x/v2/history/toview/web' && (!params.pn || !params.ps)) return null
  if (path === '/x/player/wbi/v2' && (!params.aid || !params.cid)) return null
  if (path === '/x/player/videoshot' && (!params.aid || !params.cid || !params.index)) return null
  if (path === '/x/v2/dm/view' && (!params.aid || !params.oid || params.type !== '1')) return null
  if (
    (path === '/x/player/wbi/playurl' || path === '/x/player/playurl') &&
    (!params.avid || !params.cid || !params.qn)
  ) {
    return null
  }
  if (path === '/pgc/player/web/v2/playurl' && (!params.ep_id || !params.cid || !params.qn)) {
    return null
  }
  if (path === '/pgc/view/web/season' && !params.ep_id && !params.season_id) return null
  return params
}

async function fetchWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
  try {
    return await fetch(url, {
      method: 'GET',
      credentials: 'include',
      headers: {
        Accept: 'application/json, text/plain, */*',
      },
      signal: controller.signal,
    })
  } finally {
    clearTimeout(timer)
  }
}

async function fetchJson(url: string): Promise<RawFetchResult> {
  const response = await fetchWithTimeout(url)
  const lengthHeader = response.headers.get('content-length')
  if (lengthHeader && Number(lengthHeader) > MAX_METADATA_BYTES) {
    throw new Error('接口响应超出元数据大小上限')
  }
  const text = await response.text()
  if (new TextEncoder().encode(text).byteLength > MAX_METADATA_BYTES) {
    throw new Error('接口响应超出元数据大小上限')
  }
  let json: unknown = null
  try {
    json = JSON.parse(text)
  } catch {
    json = null
  }
  return { status: response.status, json }
}

function readWbiKeysFromNav(payload: unknown): WbiKeys | null {
  if (!isPlainObject(payload) || !isPlainObject(payload.data)) return null
  const wbiImg = payload.data.wbi_img
  if (!isPlainObject(wbiImg)) return null
  const imgKey = keyFromUrl(typeof wbiImg.img_url === 'string' ? wbiImg.img_url : '')
  const subKey = keyFromUrl(typeof wbiImg.sub_url === 'string' ? wbiImg.sub_url : '')
  if (!imgKey || !subKey) return null
  return { mixinKey: getMixinKey(imgKey, subKey), fetchedAt: Date.now() }
}

async function fetchKeys(): Promise<WbiKeys> {
  let result: RawFetchResult
  try {
    result = await fetchJson(NAV_URL)
  } catch {
    throw new Error('无法获取 WBI 签名密钥')
  }
  if (result.status < 200 || result.status >= 300) {
    throw new Error('无法获取 WBI 签名密钥')
  }
  const keys = readWbiKeysFromNav(result.json)
  if (!keys) throw new Error('WBI 密钥响应格式异常')
  cachedKeys = keys
  return keys
}

async function getWbiKeys(): Promise<WbiKeys> {
  if (cachedKeys && Date.now() - cachedKeys.fetchedAt < KEY_TTL_MS) return cachedKeys
  if (!pendingKeys) {
    pendingKeys = fetchKeys().finally(() => {
      pendingKeys = null
    })
  }
  return pendingKeys
}

function invalidateWbiKeys(): void {
  cachedKeys = null
}

function normalizeRawResult(result: RawFetchResult): ApiProxyResponse {
  if (result.status < 200 || result.status >= 300) {
    return {
      ok: false,
      error: {
        kind: 'http',
        status: result.status,
        message: `接口请求失败（HTTP ${result.status}）`,
      },
    }
  }
  if (result.json === null) {
    return { ok: false, error: { kind: 'invalid', message: '接口响应格式异常' } }
  }
  return { ok: true, status: result.status, data: result.json }
}

function isSignatureRejected(result: RawFetchResult): boolean {
  if (result.status === 412) return true
  if (isPlainObject(result.json) && typeof result.json.code === 'number') {
    return result.json.code === -352 || result.json.code === -403
  }
  return false
}

async function fetchSigned(path: BilixApiPath, params: Record<string, string>): Promise<ApiProxyResponse> {
  const attempt = async (): Promise<RawFetchResult> => {
    const keys = await getWbiKeys()
    const signed = signWbiParams(params, keys.mixinKey)
    const url = `${API_BASE}${path}?${signed.query}&w_rid=${signed.wRid}`
    return fetchJson(url)
  }

  let result = await attempt()
  if (isSignatureRejected(result)) {
    invalidateWbiKeys()
    result = await attempt()
  }
  return normalizeRawResult(result)
}

export async function handleApiProxy(
  path: BilixApiPath,
  params: Record<string, string>,
): Promise<ApiProxyResponse> {
  if (!(path in ALLOWED_ENDPOINTS)) {
    return { ok: false, error: { kind: 'invalid', message: '不支持的接口路径' } }
  }
  const validated = validateParams(path, params)
  if (!validated) {
    return { ok: false, error: { kind: 'invalid', message: '接口参数不合法' } }
  }

  try {
    const config = ALLOWED_ENDPOINTS[path]
    if (config.signed) return await fetchSigned(path, validated)
    const query = new URLSearchParams()
    for (const [key, value] of Object.entries(validated)) query.set(key, value)
    const result = await fetchJson(`${API_BASE}${path}?${query.toString()}`)
    return normalizeRawResult(result)
  } catch (error) {
    const message = error instanceof Error && error.message ? error.message : '网络请求失败'
    return {
      ok: false,
      error: { kind: 'network', message },
    }
  }
}
