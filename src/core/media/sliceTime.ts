function pad(value: number): string {
  return String(value).padStart(2, '0')
}

export function formatSliceTime(seconds: number): string {
  const safe = Number.isFinite(seconds) && seconds > 0 ? seconds : 0
  const total = Math.floor(safe)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  return hours > 0
    ? `${pad(hours)}:${pad(minutes)}:${pad(secs)}`
    : `${pad(minutes)}:${pad(secs)}`
}

/**
 * 解析 mm:ss / hh:mm:ss / 纯秒数（可带小数）。空串或格式非法返回 null。
 */
export function parseSliceTimeInput(raw: string): number | null {
  const value = raw.trim()
  if (!value) return null
  if (/^\d+(?:\.\d+)?$/.test(value)) {
    const seconds = Number(value)
    return Number.isFinite(seconds) && seconds >= 0 ? seconds : null
  }
  const parts = value.split(':')
  if (parts.length !== 2 && parts.length !== 3) return null
  if (!parts.every((part) => /^\d+$/.test(part))) return null
  const numbers = parts.map((part) => Number(part))
  if (numbers.some((part) => !Number.isSafeInteger(part) || part < 0)) return null
  let hours = 0
  let minutes = 0
  let seconds = 0
  if (parts.length === 2) {
    ;[minutes, seconds] = numbers as [number, number]
  } else {
    ;[hours, minutes, seconds] = numbers as [number, number, number]
  }
  if (minutes >= 60 || seconds >= 60) return null
  return hours * 3600 + minutes * 60 + seconds
}
