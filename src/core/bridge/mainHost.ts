import {
  BRIDGE_CHANNEL,
  isBridgeRequestMessage,
  type BridgeRequestResultMap,
  type BridgeResponseMessage,
  type BridgeRouteEventMessage,
  type MainRequestCommand,
  type PlayerManifestSnapshot,
  type PlayerStateSnapshot,
} from './protocol'

interface BilixPageWindow extends Window {
  player?: Record<string, unknown>
}

interface HistoryLike {
  pushState: (...args: unknown[]) => unknown
  replaceState: (...args: unknown[]) => unknown
}

function getPageWindow(): BilixPageWindow {
  // MAIN world 页面对象不存在完整类型，按已知 B 站页面形状读取并逐项校验。
  return window as BilixPageWindow
}

function getPlayerRecord(): Record<string, unknown> | null {
  const player = getPageWindow().player
  return player && typeof player === 'object' ? player : null
}

function callPlayer(method: string, args: unknown[] = []): unknown {
  const player = getPlayerRecord()
  if (!player) return undefined
  const candidate = player[method]
  if (typeof candidate !== 'function') return undefined
  try {
    return Reflect.apply(candidate, player, args)
  } catch {
    return undefined
  }
}

function readPlayerState(): PlayerStateSnapshot {
  const currentTime = Number(callPlayer('getCurrentTime'))
  const duration = Number(callPlayer('getDuration'))
  const paused = Boolean(callPlayer('isPaused'))
  const playbackRate = Number(callPlayer('getPlaybackRate'))
  return {
    currentTime: Number.isFinite(currentTime) && currentTime >= 0 ? currentTime : 0,
    duration: Number.isFinite(duration) && duration >= 0 ? duration : 0,
    paused,
    playbackRate: Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1,
  }
}

function readNullableNumber(record: Record<string, unknown>, key: string): number | null {
  const value = record[key]
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

function readPlayerManifest(): PlayerManifestSnapshot {
  const raw = callPlayer('getManifest')
  const record = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {}
  const bvidRaw = record.bvid
  return {
    aid: readNullableNumber(record, 'aid'),
    cid: readNullableNumber(record, 'cid'),
    bvid: typeof bvidRaw === 'string' && /^BV[0-9A-Za-z]+$/.test(bvidRaw) ? bvidRaw : null,
    episodeId: readNullableNumber(record, 'episodeId'),
    seasonId: readNullableNumber(record, 'seasonId'),
    page: readNullableNumber(record, 'p'),
  }
}

function captureFrame(payload: unknown): BridgeRequestResultMap['player.captureFrame'] {
  const type =
    payload && typeof payload === 'object' && 'type' in payload && typeof payload.type === 'number'
      ? payload.type
      : 1
  const result = callPlayer('readFrameAsDataURL', [type])
  if (typeof result !== 'string' || !result.startsWith('data:image/')) {
    throw new Error('当前播放器不支持画面截取')
  }
  return { dataUrl: result }
}

function seekPlayer(payload: unknown): BridgeRequestResultMap['player.seek'] {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('time' in payload) ||
    typeof payload.time !== 'number' ||
    !Number.isFinite(payload.time) ||
    payload.time < 0
  ) {
    throw new Error('跳转时间无效')
  }
  const time = payload.time
  const player = getPlayerRecord()
  let called = false
  if (player && typeof player.seek === 'function') {
    try {
      Reflect.apply(player.seek, player, [time])
      called = true
    } catch {
      called = false
    }
  }
  const video =
    document.querySelector<HTMLVideoElement>('.bpx-player-video-wrap video') ??
    document.querySelector<HTMLVideoElement>('video')
  if (!called) {
    if (!video) throw new Error('当前播放器不支持进度跳转')
    video.currentTime = time
    return { time: Number.isFinite(video.currentTime) ? video.currentTime : time }
  }
  if (video && Math.abs(video.currentTime - time) > 0.75) {
    try {
      video.currentTime = time
    } catch {
      // 播放器已接受 seek 时忽略 DOM 兜底异常。
    }
  }
  return {
    time: video && Number.isFinite(video.currentTime) ? video.currentTime : time,
  }
}

function executeCommand(command: MainRequestCommand, payload: unknown): unknown {
  switch (command) {
    case 'ping':
      return { ready: true }
    case 'player.getState':
      return readPlayerState()
    case 'player.getManifest':
      return readPlayerManifest()
    case 'player.captureFrame':
      return captureFrame(payload)
    case 'player.seek':
      return seekPlayer(payload)
    default: {
      const neverCommand: never = command
      throw new Error(`未知桥接命令：${String(neverCommand)}`)
    }
  }
}

export function installMainBridgeHost(): () => void {
  const controller = new AbortController()
  const targetOrigin = location.origin

  const post = (message: BridgeResponseMessage | BridgeRouteEventMessage) => {
    try {
      window.postMessage(message, targetOrigin)
    } catch {
      // 页面正在卸载时忽略。
    }
  }

  const emitRouteChanged = () => {
    post({
      channel: BRIDGE_CHANNEL,
      direction: 'main->isolated',
      kind: 'event',
      event: 'route.changed',
      href: location.href,
    })
  }

  window.addEventListener(
    'message',
    (event) => {
      if (event.source !== window || event.origin !== location.origin) return
      const data: unknown = event.data
      if (!isBridgeRequestMessage(data)) return
      try {
        const result = executeCommand(data.command, data.payload)
        post({
          channel: BRIDGE_CHANNEL,
          direction: 'main->isolated',
          kind: 'response',
          id: data.id,
          ok: true,
          result,
        })
      } catch (error) {
        const message = error instanceof Error ? error.message : '播放器桥接调用失败'
        post({
          channel: BRIDGE_CHANNEL,
          direction: 'main->isolated',
          kind: 'response',
          id: data.id,
          ok: false,
          error: message,
        })
      }
    },
    { signal: controller.signal },
  )

  const historyTarget = history as unknown as HistoryLike
  const wrapped: Array<{
    method: keyof HistoryLike
    original: (...args: unknown[]) => unknown
    wrapper: (...args: unknown[]) => unknown
  }> = []

  for (const method of ['pushState', 'replaceState'] as const) {
    const original = historyTarget[method]
    const wrapper = function (this: History, ...args: unknown[]) {
      const result = original.apply(historyTarget, args)
      queueMicrotask(emitRouteChanged)
      return result
    }
    try {
      historyTarget[method] = wrapper
      wrapped.push({ method, original, wrapper })
    } catch {
      // 页面锁定 history 方法时忽略，popstate/hashchange 仍然可用。
    }
  }

  window.addEventListener('popstate', emitRouteChanged, { signal: controller.signal })
  window.addEventListener('hashchange', emitRouteChanged, { signal: controller.signal })
  window.addEventListener('pageshow', emitRouteChanged, { signal: controller.signal })

  return () => {
    controller.abort()
    for (const entry of wrapped) {
      if (historyTarget[entry.method] === entry.wrapper) {
        historyTarget[entry.method] = entry.original
      }
    }
  }
}
