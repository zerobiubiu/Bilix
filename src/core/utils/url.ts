export function normalizeHttpsUrl(raw: unknown): string | null {
  const value = String(raw ?? '').trim()
  if (!value) return null
  const candidate = value.startsWith('//')
    ? `https:${value}`
    : value.replace(/^http:\/\//i, 'https://')
  try {
    const url = new URL(candidate)
    if (url.protocol !== 'https:') return null
    return url.toString()
  } catch {
    return null
  }
}

export function normalizeCoverUrl(raw: unknown): string | null {
  const normalized = normalizeHttpsUrl(raw)
  if (!normalized) return null
  try {
    const url = new URL(normalized)
    // B 站封面常用 @100w_100h.webp 之类压缩后缀，去掉以取原图。
    url.pathname = url.pathname.replace(/@[^/]*$/, '')
    return url.toString()
  } catch {
    return null
  }
}

export function sanitizeFilename(name: unknown, fallback = 'bilibili'): string {
  const cleaned = String(name ?? '')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120)
  return cleaned || fallback
}

export function coverExtensionFromUrl(raw: string): string {
  try {
    const url = new URL(raw)
    const match = /\.([a-z0-9]{3,5})$/i.exec(url.pathname)
    const ext = match?.[1]?.toLowerCase()
    if (ext && ['jpg', 'jpeg', 'png', 'webp'].includes(ext)) return ext
  } catch {
    // 使用默认扩展名。
  }
  return 'jpg'
}
