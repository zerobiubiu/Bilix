export type BiliApiErrorKind = 'api' | 'http' | 'network' | 'invalid' | 'aborted'

export class BiliApiError extends Error {
  readonly kind: BiliApiErrorKind
  readonly code?: number
  readonly status?: number

  constructor(message: string, options: { kind?: BiliApiErrorKind; code?: number; status?: number } = {}) {
    super(message)
    this.name = 'BiliApiError'
    this.kind = options.kind ?? 'api'
    this.code = options.code
    this.status = options.status
  }
}

export function isAbortError(error: unknown): boolean {
  return (
    (error instanceof DOMException && error.name === 'AbortError') ||
    (error instanceof Error && error.name === 'AbortError')
  )
}

export function describeError(error: unknown): string {
  if (error instanceof Error && error.message) return error.message
  return String(error || '未知错误')
}
