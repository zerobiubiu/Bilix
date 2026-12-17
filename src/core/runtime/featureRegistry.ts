import type { BiliApiClient } from '../api/client'
import type { BiliBridgeClient } from '../bridge/isolatedClient'
import { settingsStore } from '../storage/settings'
import {
  FeatureScope,
  getAnchorByKey,
  type AnchorKey,
  type AnchorSnapshot,
  type FeatureContext,
  type FeatureDefinition,
} from './featureScope'
import {
  findPlayerContainer,
  findPrimaryArea,
  findVideoArea,
} from './media'
import { RouteWatcher, type RouteInfo } from './routeWatcher'

interface FeatureRuntimeOptions {
  bridge: BiliBridgeClient
  api: BiliApiClient
  features: FeatureDefinition[]
}

interface MountedFeature {
  scope: FeatureScope
  anchorElements: Partial<Record<AnchorKey, HTMLElement | null>>
}

function resolveAnchors(): AnchorSnapshot | null {
  const playerContainer = findPlayerContainer()
  if (!playerContainer) return null
  return {
    playerContainer,
    primaryArea: findPrimaryArea(),
    videoArea: findVideoArea(),
  }
}

function requiredAnchors(definition: FeatureDefinition): AnchorKey[] {
  return definition.scope.anchors ?? ['playerContainer']
}

export class FeatureRuntime {
  private readonly features: FeatureDefinition[]
  private readonly api: BiliApiClient
  private readonly bridge: BiliBridgeClient
  private readonly routeWatcher: RouteWatcher
  private readonly mounted = new Map<string, MountedFeature>()
  private readonly controller = new AbortController()
  private currentRoute: RouteInfo | null = null
  private generation = 0
  private observer: MutationObserver | null = null
  private rafId = 0
  private stopped = false

  constructor(options: FeatureRuntimeOptions) {
    this.features = options.features
    this.api = options.api
    this.bridge = options.bridge
    this.routeWatcher = new RouteWatcher(options.bridge)
  }

  start(): void {
    if (this.stopped) return
    this.routeWatcher.subscribe((route) => this.handleRoute(route))
    this.routeWatcher.start()

    this.observer = new MutationObserver(() => this.scheduleReconcile())
    const target = document.documentElement ?? document.body
    if (target) {
      this.observer.observe(target, { childList: true, subtree: true })
    }
    this.scheduleReconcile()
  }

  stop(): void {
    if (this.stopped) return
    this.stopped = true
    this.controller.abort()
    this.observer?.disconnect()
    this.observer = null
    this.routeWatcher.stop()
    if (this.rafId) {
      cancelAnimationFrame(this.rafId)
      this.rafId = 0
    }
    this.disposeAll()
  }

  private handleRoute(route: RouteInfo): void {
    if (this.stopped) return
    this.currentRoute = route
    this.generation += 1
    this.disposeAll()
    this.reconcile()
  }

  private scheduleReconcile(): void {
    if (this.stopped || this.rafId) return
    this.rafId = requestAnimationFrame(() => {
      this.rafId = 0
      this.reconcile()
    })
  }

  private matches(definition: FeatureDefinition, route: RouteInfo): boolean {
    if (!route.isPlayerRoute) return false
    const scope = definition.scope
    if (scope.pageKinds && !scope.pageKinds.includes(route.pageKind)) return false
    if (scope.route && !scope.route(route)) return false
    return true
  }

  private anchorsAvailable(definition: FeatureDefinition, anchors: AnchorSnapshot): boolean {
    return requiredAnchors(definition).every((key) => getAnchorByKey(anchors, key) !== null)
  }

  private anchorChanged(
    mounted: MountedFeature,
    definition: FeatureDefinition,
    anchors: AnchorSnapshot,
  ): boolean {
    return requiredAnchors(definition).some((key) => {
      const current = getAnchorByKey(anchors, key)
      return (
        mounted.anchorElements[key] !== current ||
        !current ||
        !current.isConnected
      )
    })
  }

  private reconcile(): void {
    if (this.stopped || !this.currentRoute) return
    const route = this.currentRoute
    const anchors = resolveAnchors()

    for (const [id, mounted] of [...this.mounted]) {
      const definition = this.features.find((feature) => feature.id === id)
      if (
        !definition ||
        !anchors ||
        !this.matches(definition, route) ||
        !this.anchorsAvailable(definition, anchors) ||
        this.anchorChanged(mounted, definition, anchors)
      ) {
        mounted.scope.dispose()
        this.mounted.delete(id)
      }
    }

    if (!anchors || !route.isPlayerRoute) return
    for (const definition of this.features) {
      if (this.mounted.has(definition.id)) continue
      if (!this.matches(definition, route) || !this.anchorsAvailable(definition, anchors)) continue
      this.mountFeature(definition, route, anchors)
    }
  }

  private mountFeature(
    definition: FeatureDefinition,
    route: RouteInfo,
    anchors: AnchorSnapshot,
  ): void {
    const base: Omit<FeatureContext, 'signal'> = {
      id: definition.id,
      route,
      pageKind: route.pageKind,
      generation: this.generation,
      api: this.api,
      bridge: this.bridge,
      settings: settingsStore,
      anchors,
    }
    const scope = new FeatureScope(definition, base)
    scope.mount()

    const anchorElements: Partial<Record<AnchorKey, HTMLElement | null>> = {}
    for (const key of requiredAnchors(definition)) {
      anchorElements[key] = getAnchorByKey(anchors, key)
    }
    this.mounted.set(definition.id, { scope, anchorElements })
  }

  private disposeAll(): void {
    for (const mounted of this.mounted.values()) {
      mounted.scope.dispose()
    }
    this.mounted.clear()
  }
}
