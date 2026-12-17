import type { BiliApiClient } from '../api/client'
import type { BiliBridgeClient } from '../bridge/isolatedClient'
import type { SettingsService } from '../storage/settings'
import type { RouteInfo } from './routeWatcher'

export type AnchorKey = 'playerContainer' | 'primaryArea' | 'videoArea'

export interface AnchorSnapshot {
  playerContainer: HTMLElement
  primaryArea: HTMLElement | null
  videoArea: HTMLElement | null
}

export interface FeatureContext {
  id: string
  route: RouteInfo
  pageKind: RouteInfo['pageKind']
  signal: AbortSignal
  generation: number
  api: BiliApiClient
  bridge: BiliBridgeClient
  settings: SettingsService
  anchors: AnchorSnapshot
}

export type FeatureDisposer = () => void

export interface FeatureDefinition {
  id: string
  scope: {
    pageKinds?: Array<RouteInfo['pageKind']>
    route?: (route: RouteInfo) => boolean
    anchors?: AnchorKey[]
  }
  mount(ctx: FeatureContext): FeatureDisposer | void
}

export function getAnchorByKey(
  anchors: AnchorSnapshot,
  key: AnchorKey,
): HTMLElement | null {
  if (key === 'playerContainer') return anchors.playerContainer
  if (key === 'primaryArea') return anchors.primaryArea
  return anchors.videoArea
}

export class FeatureScope {
  readonly controller = new AbortController()
  readonly context: FeatureContext
  private readonly cleanups: FeatureDisposer[] = []
  private disposed = false

  constructor(
    readonly definition: FeatureDefinition,
    base: Omit<FeatureContext, 'signal'>,
  ) {
    this.context = { ...base, signal: this.controller.signal }
  }

  mount(): void {
    try {
      const handle = this.definition.mount(this.context)
      if (typeof handle === 'function') {
        this.addCleanup(handle)
      }
    } catch (error) {
      console.warn(`[Bilix] 功能 ${this.definition.id} 挂载失败`, error)
    }
  }

  addCleanup(cleanup: FeatureDisposer): void {
    if (this.disposed) {
      try {
        cleanup()
      } catch {
        // 已销毁时忽略二次清理错误。
      }
      return
    }
    this.cleanups.push(cleanup)
  }

  dispose(): void {
    if (this.disposed) return
    this.disposed = true
    this.controller.abort()
    while (this.cleanups.length > 0) {
      const cleanup = this.cleanups.pop()
      if (!cleanup) continue
      try {
        cleanup()
      } catch (error) {
        console.warn(`[Bilix] 功能 ${this.definition.id} 清理失败`, error)
      }
    }
  }
}
