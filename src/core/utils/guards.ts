export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

export function readString(target: unknown, key: string): string | undefined {
  if (!isPlainObject(target)) return undefined
  const value = target[key]
  return typeof value === 'string' ? value : undefined
}

export function readNumber(target: unknown, key: string): number | undefined {
  if (!isPlainObject(target)) return undefined
  const value = Number(target[key])
  return Number.isFinite(value) ? value : undefined
}

export function readPositiveInt(target: unknown, key: string): number | undefined {
  const value = readNumber(target, key)
  if (value === undefined || !Number.isInteger(value) || value <= 0) return undefined
  return value
}
