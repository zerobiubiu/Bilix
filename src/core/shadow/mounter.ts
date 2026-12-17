export interface ShadowSurfaceOptions {
  key: string
  hostStyle?: string
  css: string
}

export interface ShadowSurface {
  host: HTMLDivElement
  shadowRoot: ShadowRoot
  mountPoint: HTMLDivElement
  styleElement: HTMLStyleElement
  dispose: () => void
}

export function createShadowSurface(options: ShadowSurfaceOptions): ShadowSurface {
  const stale = document.querySelector(`[data-bilix-root="${options.key}"]`)
  stale?.remove()

  const host = document.createElement('div')
  host.setAttribute('data-bilix-root', options.key)
  host.style.cssText = `all: initial; box-sizing: border-box; ${options.hostStyle || ''}`

  const shadowRoot = host.attachShadow({ mode: 'open' })
  const styleElement = document.createElement('style')
  styleElement.textContent = options.css
  shadowRoot.appendChild(styleElement)

  const mountPoint = document.createElement('div')
  mountPoint.setAttribute('data-bilix-mount', options.key)
  shadowRoot.appendChild(mountPoint)

  return {
    host,
    shadowRoot,
    mountPoint,
    styleElement,
    dispose: () => {
      host.remove()
    },
  }
}
