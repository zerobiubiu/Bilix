import { useCallback, useEffect, useRef, useState } from 'react'
import { useBilixSettings } from '../../ui/useSettings'
import type { ShowToast } from '../toolbox/types'

const WEB_COMMENTS_CSS = `
html.bilix-comments-open #bilibili-player.mode-webscreen {
  left: 0 !important;
  right: var(--bilix-comments-width, min(360px, 60vw)) !important;
  width: auto !important;
}
html.bilix-comments-open #commentapp {
  position: fixed !important;
  top: 0 !important;
  right: 0 !important;
  bottom: 0 !important;
  left: auto !important;
  width: var(--bilix-comments-width, min(360px, 60vw)) !important;
  height: 100vh !important;
  z-index: 100001 !important;
  overflow-y: auto !important;
  display: block !important;
  visibility: visible !important;
  background: #ffffff !important;
}
html.bili_dark.bilix-comments-open #commentapp {
  background: #18191c !important;
}
`

function isWebFullscreen(): boolean {
  const container = document.querySelector<HTMLElement>('.bpx-player-container')
  return container?.getAttribute('data-screen') === 'web'
}

export interface FullscreenCommentsState {
  active: boolean
  webFullscreen: boolean
  toggle: () => void
}

export function useFullscreenComments(onToast: ShowToast): FullscreenCommentsState {
  const settings = useBilixSettings()
  const [active, setActive] = useState(false)
  const [webFullscreen, setWebFullscreen] = useState(() => isWebFullscreen())
  const pendingAutoOpenRef = useRef(false)
  const pendingTimerRef = useRef<number | null>(null)

  const clearPendingAutoOpen = useCallback(() => {
    pendingAutoOpenRef.current = false
    if (pendingTimerRef.current !== null) {
      window.clearTimeout(pendingTimerRef.current)
      pendingTimerRef.current = null
    }
  }, [])

  useEffect(() => {
    const container = document.querySelector<HTMLElement>('.bpx-player-container')
    if (!container) return
    const sync = () => {
      const web = container.getAttribute('data-screen') === 'web'
      setWebFullscreen(web)
      if (web) {
        if (pendingAutoOpenRef.current) {
          clearPendingAutoOpen()
          setActive(true)
        }
      } else {
        clearPendingAutoOpen()
        setActive(false)
      }
    }
    const observer = new MutationObserver(sync)
    observer.observe(container, { attributes: true, attributeFilter: ['data-screen'] })
    document.addEventListener('fullscreenchange', sync)
    sync()
    return () => {
      observer.disconnect()
      document.removeEventListener('fullscreenchange', sync)
      clearPendingAutoOpen()
    }
  }, [clearPendingAutoOpen])

  useEffect(() => {
    if (!active) return
    const docEl = document.documentElement
    docEl.classList.add('bilix-comments-open')
    const style = document.createElement('style')
    style.setAttribute('data-bilix-comments-style', 'true')
    style.textContent = WEB_COMMENTS_CSS
    ;(document.head ?? docEl).appendChild(style)
    return () => {
      docEl.classList.remove('bilix-comments-open')
      docEl.style.removeProperty('--bilix-comments-width')
      style.remove()
    }
  }, [active])

  useEffect(() => {
    if (!active) return
    document.documentElement.style.setProperty(
      '--bilix-comments-width',
      `min(${Math.round(settings.commentsWidth)}px, 60vw)`,
    )
  }, [active, settings.commentsWidth])

  const toggle = useCallback(() => {
    if (active) {
      clearPendingAutoOpen()
      setActive(false)
      return
    }
    if (isWebFullscreen()) {
      setActive(true)
      return
    }
    const nativeWebButton = document.querySelector<HTMLElement>('.bpx-player-ctrl-web')
    if (!nativeWebButton) {
      onToast('未找到播放器网页全屏按钮，请先手动进入网页全屏后重试', 'error')
      return
    }
    clearPendingAutoOpen()
    pendingAutoOpenRef.current = true
    try {
      nativeWebButton.click()
    } catch {
      clearPendingAutoOpen()
      onToast('无法自动进入网页全屏，请手动点击播放器右下角网页全屏按钮后重试', 'error')
      return
    }
    pendingTimerRef.current = window.setTimeout(() => {
      if (!pendingAutoOpenRef.current) return
      pendingAutoOpenRef.current = false
      pendingTimerRef.current = null
      onToast('未能自动进入网页全屏，请手动点击播放器右下角网页全屏按钮后重试', 'error')
    }, 1200)
  }, [active, clearPendingAutoOpen, onToast])

  return { active, webFullscreen, toggle }
}
