import { BiliApiError, isAbortError } from '../../core/api/errors'
import { OffscreenRequestError } from '../../core/api/transport'
import { MediaDownloadError } from '../../core/media/download'

export interface DownloadErrorInfo {
  message: string
  code?: string
  details?: unknown
}

export function describeDownloadFailure(error: unknown): DownloadErrorInfo {
  if (error instanceof MediaDownloadError) {
    return { message: error.message, code: error.code, details: error.details }
  }
  if (error instanceof OffscreenRequestError) {
    return {
      message: error.message || '下载组件返回错误',
      code: error.code,
      details: error.details,
    }
  }
  if (error instanceof BiliApiError) {
    const code = error.code
    const status = error.status
    if (code === -101) {
      return {
        message: '需要登录后使用该功能（code -101），请登录 B 站后重试。',
        code: String(code),
      }
    }
    if (code === -352) {
      return {
        message: '请求被站点风控校验拦截（code -352），请稍后重试或刷新页面。',
        code: String(code),
      }
    }
    if (code === -412) {
      return {
        message: '请求被站点拦截（code -412），请稍后重试或刷新页面。',
        code: String(code),
      }
    }
    if (code === -799) {
      return {
        message: '请求过于频繁（code -799），请稍后重试。',
        code: String(code),
      }
    }
    if (status === 403) {
      return {
        message: '资源拒绝访问（HTTP 403，可能需要登录/大会员，或 CDN 线路已失效）。',
        code: 'HTTP_403',
      }
    }
    if (status === 412) {
      return { message: '站点风控校验拦截（HTTP 412），请稍后重试。', code: 'HTTP_412' }
    }
    if (error.kind === 'network') {
      return { message: `网络请求失败：${error.message}`, code: 'NETWORK' }
    }
    const suffix = code !== undefined ? `（code ${code}）` : status ? `（HTTP ${status}）` : ''
    return { message: `${error.message}${error.message.includes(String(code ?? status ?? '')) ? '' : suffix}`, code: code !== undefined ? String(code) : undefined }
  }
  if (isAbortError(error)) {
    return { message: '已取消', code: 'CANCELLED' }
  }
  if (error instanceof Error) {
    const message = error.message || '下载失败'
    if (/Failed to fetch|NetworkError|Load failed/i.test(message)) {
      return { message: `网络请求失败：${message}`, code: 'NETWORK' }
    }
    return { message }
  }
  return { message: String(error || '下载失败') }
}

export function describeJobFailure(status: {
  error?: string
  errorCode?: string
  errorDetails?: unknown
}): DownloadErrorInfo {
  return {
    message: status.error || '下载任务失败',
    code: status.errorCode,
    details: status.errorDetails,
  }
}
