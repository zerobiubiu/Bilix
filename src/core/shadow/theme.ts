import type { ThemePreference } from '../storage/settings'

export type EffectiveTheme = 'light' | 'dark'

export function resolveTheme(preference: ThemePreference): EffectiveTheme {
  if (preference === 'light' || preference === 'dark') return preference
  const dark =
    document.documentElement.classList.contains('bili_dark') ||
    (document.body ? document.body.classList.contains('bili_dark') : false)
  return dark ? 'dark' : 'light'
}

export function applyThemeToHost(host: HTMLElement, preference: ThemePreference): EffectiveTheme {
  const theme = resolveTheme(preference)
  host.setAttribute('data-bilix-theme', theme)
  return theme
}

export interface ThemeBinding {
  refresh: () => void
  dispose: () => void
}

export function bindBiliTheme(host: HTMLElement, getPreference: () => ThemePreference): ThemeBinding {
  let rafId = 0
  const refresh = () => {
    applyThemeToHost(host, getPreference())
  }
  const scheduleRefresh = () => {
    if (rafId) return
    rafId = requestAnimationFrame(() => {
      rafId = 0
      refresh()
    })
  }

  refresh()
  const observer = new MutationObserver(scheduleRefresh)
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] })
  if (document.body) {
    observer.observe(document.body, { attributes: true, attributeFilter: ['class'] })
  }

  return {
    refresh,
    dispose: () => {
      observer.disconnect()
      if (rafId) cancelAnimationFrame(rafId)
    },
  }
}
