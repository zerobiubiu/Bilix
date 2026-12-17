import { describe, expect, test } from 'bun:test'
import { fetchRangeBytes, MediaDownloadError } from '../src/core/media/download'
import { sanitizeSettings } from '../src/core/storage/settings'
import {
  canStartDownload,
  isSimpleJobBusy,
  shouldRefreshRetryOnError,
} from '../src/features/media-downloader/jobGuards'

describe('Range 拉流超时与取消语义', () => {
  test('内部超时抛 FETCH_FAILED 以触发 failover，外部取消抛 AbortError', async () => {
    const originalFetch = globalThis.fetch
    try {
      globalThis.fetch = ((_input: unknown, init?: RequestInit) => {
        return new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal
          if (signal) {
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('Aborted', 'AbortError')),
              { once: true },
            )
          }
        })
      }) as typeof fetch

      const timeoutSignal = new AbortController().signal
      let timeoutError: unknown = null
      try {
        await fetchRangeBytes('https://cdn.example.test/a.m4s', 0, 0, timeoutSignal, 25)
      } catch (error) {
        timeoutError = error
      }
      expect(timeoutError instanceof MediaDownloadError).toBe(true)
      expect((timeoutError as MediaDownloadError).code).toBe('FETCH_FAILED')
      expect((timeoutError as MediaDownloadError).message).toContain('超时')

      const abortController = new AbortController()
      const abortPromise = fetchRangeBytes(
        'https://cdn.example.test/a.m4s',
        0,
        0,
        abortController.signal,
        5000,
      )
      abortController.abort()
      let abortError: unknown = null
      try {
        await abortPromise
      } catch (error) {
        abortError = error
      }
      expect(abortError instanceof MediaDownloadError).toBe(false)
      expect(abortError instanceof DOMException && abortError.name === 'AbortError').toBe(true)
    } finally {
      globalThis.fetch = originalFetch
    }
  })
})

describe('简单模式 403/410 自动重试守卫', () => {
  test('轮询错误触发重试前清空 ref，避免陈旧 render 的 busy 闭包拦截', () => {
    const staleRunningJob = {
      starting: false,
      status: { state: 'running' },
      error: null,
    }
    // 旧 render 闭包里正在运行的 job 确实应当判定为忙。
    expect(isSimpleJobBusy(staleRunningJob)).toBe(true)
    expect(canStartDownload(staleRunningJob, false)).toBe(false)

    // 轮询收到 403/410 时判定需要刷新 playurl 重试一次。
    expect(
      shouldRefreshRetryOnError(
        {
          state: 'error',
          error: '分片拉取失败（位置 0）：媒体服务器返回 HTTP 403（需要 206 Partial Content）',
        },
        true,
      ),
    ).toBe(true)
    expect(
      shouldRefreshRetryOnError({ state: 'error', error: 'HTTP 410 Gone' }, true),
    ).toBe(true)
    expect(
      shouldRefreshRetryOnError({ state: 'error', error: 'HTTP 500' }, true),
    ).toBe(false)
    expect(
      shouldRefreshRetryOnError({ state: 'error', error: 'HTTP 403' }, false),
    ).toBe(false)

    // 自动重试路径先把 simpleJobRef 清为 null 再同步调用 start；
    // 守卫读取 ref 而非陈旧闭包，因此放行并真正发起第二次 playurl 请求。
    expect(canStartDownload(null, false)).toBe(true)
    expect(canStartDownload(null, true)).toBe(false)
  })
})

describe('设置阈值校验', () => {
  test('混流体积上限默认 150MB 并限制在 50–300MB', () => {
    expect(sanitizeSettings({}).downloadThresholdMb).toBe(150)
    expect(sanitizeSettings({ downloadThresholdMb: 50 }).downloadThresholdMb).toBe(50)
    expect(sanitizeSettings({ downloadThresholdMb: 999 }).downloadThresholdMb).toBe(300)
    expect(sanitizeSettings({ downloadThresholdMb: -10 }).downloadThresholdMb).toBe(50)
    expect(sanitizeSettings({ downloadThresholdMb: 'abc' }).downloadThresholdMb).toBe(150)
  })
})
