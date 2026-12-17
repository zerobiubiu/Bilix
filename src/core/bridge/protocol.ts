export const BRIDGE_CHANNEL = 'bilix-bridge-v1'

export interface PlayerStateSnapshot {
  currentTime: number
  duration: number
  paused: boolean
  playbackRate: number
}

export interface PlayerManifestSnapshot {
  aid: number | null
  cid: number | null
  bvid: string | null
  episodeId: number | null
  seasonId: number | null
  page: number | null
}

export interface BridgeRequestPayloads {
  ping: undefined
  'player.getState': undefined
  'player.getManifest': undefined
  'player.captureFrame': { type?: number }
  'player.seek': { time: number }
}

export type MainRequestCommand = keyof BridgeRequestPayloads

export interface BridgeRequestResultMap {
  ping: { ready: boolean }
  'player.getState': PlayerStateSnapshot
  'player.getManifest': PlayerManifestSnapshot
  'player.captureFrame': { dataUrl: string }
  'player.seek': { time: number }
}

export interface BridgeRequestMessage<C extends MainRequestCommand = MainRequestCommand> {
  channel: typeof BRIDGE_CHANNEL
  direction: 'isolated->main'
  id: string
  command: C
  payload?: BridgeRequestPayloads[C]
}

export interface BridgeResponseMessage<T = unknown> {
  channel: typeof BRIDGE_CHANNEL
  direction: 'main->isolated'
  kind: 'response'
  id: string
  ok: boolean
  result?: T
  error?: string
}

export interface BridgeRouteEventMessage {
  channel: typeof BRIDGE_CHANNEL
  direction: 'main->isolated'
  kind: 'event'
  event: 'route.changed'
  href: string
}

export type MainToIsolatedMessage = BridgeResponseMessage | BridgeRouteEventMessage

function isObjectValue(value: unknown): value is object {
  return !!value && typeof value === 'object' && !Array.isArray(value)
}

export function isBridgeRequestMessage(value: unknown): value is BridgeRequestMessage {
  if (!isObjectValue(value)) return false
  return (
    'channel' in value &&
    value.channel === BRIDGE_CHANNEL &&
    'direction' in value &&
    value.direction === 'isolated->main' &&
    'id' in value &&
    typeof value.id === 'string' &&
    'command' in value &&
    typeof value.command === 'string'
  )
}

export function isMainToIsolatedMessage(value: unknown): value is MainToIsolatedMessage {
  if (!isObjectValue(value)) return false
  if (!('channel' in value) || value.channel !== BRIDGE_CHANNEL) return false
  if (!('direction' in value) || value.direction !== 'main->isolated') return false
  if (!('kind' in value)) return false
  if (value.kind === 'response') {
    return 'id' in value && typeof value.id === 'string' && 'ok' in value && typeof value.ok === 'boolean'
  }
  return (
    value.kind === 'event' &&
    'event' in value &&
    value.event === 'route.changed' &&
    'href' in value &&
    typeof value.href === 'string'
  )
}
