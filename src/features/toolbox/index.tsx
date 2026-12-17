import { createRoot } from 'react-dom/client'
import { createShadowSurface } from '../../core/shadow/mounter'
import { installInputIsolation } from '../../core/shadow/inputIsolation'
import { bindBiliTheme } from '../../core/shadow/theme'
import type { FeatureDefinition } from '../../core/runtime/featureScope'
import {
  getSettings,
  subscribeSettings,
} from '../../core/storage/settings'
import { TOOLBOX_CSS } from '../../ui/styles'
import { ToolboxApp } from './ToolboxApp'

export const toolboxFeature: FeatureDefinition = {
  id: 'toolbox',
  scope: {
    route: (route) => route.isPlayerRoute,
    anchors: ['playerContainer'],
  },
  mount(ctx) {
    const surface = createShadowSurface({
      key: 'toolbox',
      hostStyle:
        'position: fixed; inset: 0; display: block; width: 100vw; height: 100vh; pointer-events: none; overflow: visible; z-index: 2147483000;',
      css: TOOLBOX_CSS,
    })
    ;(document.body ?? document.documentElement).appendChild(surface.host)

    installInputIsolation(surface.shadowRoot, ctx.signal)

    const themeBinding = bindBiliTheme(surface.host, () => getSettings().theme)
    const unsubscribeTheme = subscribeSettings(() => themeBinding.refresh())

    const root = createRoot(surface.mountPoint)
    root.render(<ToolboxApp ctx={ctx} host={surface.host} />)

    return () => {
      unsubscribeTheme()
      themeBinding.dispose()
      root.unmount()
      surface.dispose()
    }
  },
}
