import { createRoot } from 'react-dom/client'
import { createShadowSurface } from '../../core/shadow/mounter'
import type { FeatureDefinition } from '../../core/runtime/featureScope'
import { findVideoElement } from '../../core/runtime/media'
import PlayerOverlay from './PlayerOverlay'
import { PLAYER_BAR_PAGE_CSS, PLAYER_OVERLAY_CSS } from './playerStyles'

function restoreControlWrap(
  bar: HTMLElement,
  controlWrap: HTMLElement | null,
  originalParent: Node | null,
  nextSibling: Node | null,
): void {
  if (!controlWrap || !bar.contains(controlWrap)) return
  if (!originalParent || !originalParent.isConnected) return
  if (nextSibling && nextSibling.parentNode === originalParent && nextSibling !== controlWrap) {
    originalParent.insertBefore(controlWrap, nextSibling)
  } else {
    originalParent.appendChild(controlWrap)
  }
}

export const playerBarFeature: FeatureDefinition = {
  id: 'player-bar',
  scope: {
    route: (route) => route.isPlayerRoute,
    anchors: ['playerContainer', 'primaryArea'],
  },
  mount(ctx) {
    const primary = ctx.anchors.primaryArea
    const container = ctx.anchors.playerContainer
    if (!primary) return () => {}

    const pageStyle = document.createElement('style')
    pageStyle.setAttribute('data-bilix-player-style', 'true')
    pageStyle.textContent = PLAYER_BAR_PAGE_CSS
    ;(document.head ?? document.documentElement).appendChild(pageStyle)

    const bar = document.createElement('div')
    bar.setAttribute('data-bilix-player-bar', 'true')
    bar.style.cssText =
      'all: initial; box-sizing: border-box; display: block; flex: 0 0 auto; width: 100%; position: relative; overflow: visible; background: rgb(0, 0, 0);'

    const sendingArea =
      Array.from(primary.children).find((child) =>
        child.classList.contains('bpx-player-sending-area'),
      ) ?? null
    if (sendingArea) primary.insertBefore(bar, sendingArea)
    else primary.appendChild(bar)

    const surface = createShadowSurface({
      key: 'player-overlay',
      hostStyle:
        'position: absolute; inset: 0; display: block; pointer-events: none; z-index: 2;',
      css: PLAYER_OVERLAY_CSS,
    })
    surface.host.setAttribute('data-bilix-ui-host', 'true')
    bar.appendChild(surface.host)

    const controlWrap = primary.querySelector<HTMLElement>('.bpx-player-control-wrap')
    let controlWrapParent: Node | null = null
    let controlWrapNextSibling: Node | null = null
    if (controlWrap && !bar.contains(controlWrap)) {
      controlWrapParent = controlWrap.parentNode
      controlWrapNextSibling = controlWrap.nextSibling
      if (surface.host.parentElement === bar) {
        bar.insertBefore(controlWrap, surface.host)
      } else {
        bar.appendChild(controlWrap)
      }
    }

    const root = createRoot(surface.mountPoint)
    let currentVideo = findVideoElement()
    const renderOverlay = (video: HTMLVideoElement | null) => {
      root.render(
        <PlayerOverlay
          video={video}
          container={container}
          barHost={bar}
          api={ctx.api}
          bridge={ctx.bridge}
        />,
      )
    }
    renderOverlay(currentVideo)

    let rafId = 0
    const observer = new MutationObserver(() => {
      if (rafId) return
      rafId = requestAnimationFrame(() => {
        rafId = 0
        const nextVideo = findVideoElement()
        if (nextVideo !== currentVideo) {
          currentVideo = nextVideo
          renderOverlay(nextVideo)
        }
      })
    })
    observer.observe(container, { childList: true, subtree: true })

    return () => {
      observer.disconnect()
      if (rafId) cancelAnimationFrame(rafId)
      root.unmount()
      restoreControlWrap(bar, controlWrap, controlWrapParent, controlWrapNextSibling)
      surface.dispose()
      bar.remove()
      pageStyle.remove()
    }
  },
}
