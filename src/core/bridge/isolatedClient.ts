import {
  BRIDGE_CHANNEL,
  isMainToIsolatedMessage,
  type BridgeRequestPayloads,
  type BridgeRequestResultMap,
  type MainRequestCommand,
} from './protocol'

interface PendingRequest {
  resolve: (value: unknown) => void
  reject: (error: Error) => void
  timer: number
  cleanup: () => void
}

export class BiliBridgeClient {
  private readonly pending = new Map<string, PendingRequest>()
  private readonly routeListeners = new Set<(href: string) => void>()
  private readonly controller = new AbortController()
  private sequence = 0

  constructor() {
    window.addEventListener(
      'message',
      (event) => {
        if (event.source !== window || event.origin !== location.origin) return
        const data: unknown = event.data
        if (!isMainToIsolatedMessage(data)) return
        if (data.kind === 'response') {
          const pending = this.pending.get(data.id)
          if (!pending) return
          this.pending.delete(data.id)
          pending.cleanup()
          if (data.ok) pending.resolve(data.result)
          else pending.reject(new Error(data.error || '播放器桥接调用失败'))
          return
        }
        if (data.event === 'route.changed') {
          for (const listener of this.routeListeners) {
            try {
              listener(data.href)
            } catch {
              // 单个路由监听失败不影响其他监听。
            }
          }
        }
      },
      { signal: this.controller.signal },
    )
  }

  request<C extends MainRequestCommand>(
    command: C,
    payload?: BridgeRequestPayloads[C],
    signal?: AbortSignal,
  ): Promise<BridgeRequestResultMap[C]> {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('已取消', 'AbortError'))
    }

    const id = `${Date.now().toString(36)}-${(this.sequence += 1).toString(36)}`
    const { promise, resolve, reject } = Promise.withResolvers<BridgeRequestResultMap[C]>()
    const abortHandler = () => {
      this.rejectPending(id, new DOMException('已取消', 'AbortError'))
    }
    const timer = window.setTimeout(() => {
      this.rejectPending(id, new Error('页面桥接响应超时'))
    }, 3000)
    const cleanup = () => {
      window.clearTimeout(timer)
      signal?.removeEventListener('abort', abortHandler)
    }
    this.pending.set(id, {
      // 桥接结果通过请求命令与协议类型关联，这里在响应处完成兑现。
      resolve: (value: unknown) => resolve(value as BridgeRequestResultMap[C]),
      reject,
      timer,
      cleanup,
    })
    signal?.addEventListener('abort', abortHandler, { once: true })
    try {
      window.postMessage(
        {
          channel: BRIDGE_CHANNEL,
          direction: 'isolated->main',
          id,
          command,
          payload,
        },
        location.origin,
      )
    } catch (error) {
      this.rejectPending(id, error instanceof Error ? error : new Error('无法发送页面桥接消息'))
    }
    return promise
  }

  onRouteChanged(listener: (href: string) => void): () => void {
    this.routeListeners.add(listener)
    return () => {
      this.routeListeners.delete(listener)
    }
  }

  dispose(): void {
    this.controller.abort()
    for (const id of [...this.pending.keys()]) {
      this.rejectPending(id, new DOMException('桥接已销毁', 'AbortError'))
    }
    this.routeListeners.clear()
  }

  private rejectPending(id: string, error: Error): void {
    const pending = this.pending.get(id)
    if (!pending) return
    this.pending.delete(id)
    pending.cleanup()
    pending.reject(error)
  }
}

export function createBridgeClient(): BiliBridgeClient {
  return new BiliBridgeClient()
}
