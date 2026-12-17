import { md5Hex } from './md5'

// 社区协议基线中的 64 项重排表（docs/bilibili-surface.md §4.6）。
export const MIXIN_KEY_ENC_TAB = [
  46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35,
  27, 43, 5, 49, 33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
  37, 48, 7, 16, 24, 55, 40, 61, 26, 17, 0, 1, 60, 51, 30, 4,
  22, 25, 54, 21, 56, 59, 6, 63, 57, 62, 11, 36, 20, 34, 44, 52,
]

export type WbiParamValue = string | number | boolean | undefined

export function keyFromUrl(url: string): string {
  const tail = String(url || '').split('?')[0]!.split('/').pop() || ''
  return tail.replace(/\.[a-z0-9]+$/i, '')
}

export function getMixinKey(imgKey: string, subKey: string): string {
  const raw = `${imgKey}${subKey}`
  let out = ''
  for (const index of MIXIN_KEY_ENC_TAB) {
    if (index < raw.length) out += raw[index]
  }
  return out.slice(0, 32)
}

export function encodeWbiValue(value: string): string {
  return encodeURIComponent(String(value).replace(/[!'()*]/g, ''))
}

export interface SignedWbiQuery {
  query: string
  wts: number
  wRid: string
}

export function signWbiParams(
  params: Record<string, WbiParamValue>,
  mixinKey: string,
  wts = Math.floor(Date.now() / 1000),
): SignedWbiQuery {
  const all: Record<string, WbiParamValue> = { ...params, wts }
  const query = Object.keys(all)
    .filter((key) => all[key] !== undefined)
    .sort()
    .map((key) => `${encodeURIComponent(key)}=${encodeWbiValue(String(all[key]))}`)
    .join('&')
  return { query, wts, wRid: md5Hex(query + mixinKey) }
}
