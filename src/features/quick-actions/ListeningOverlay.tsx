import { useEffect, useRef } from 'react'
import { createShadowSurface } from '../../core/shadow/mounter'
import { findVideoArea } from '../../core/runtime/media'
import { LISTENING_CSS } from '../../ui/styles'

interface ListeningOverlayPortalProps {
  title: string
  cover: string | null
  onExit: () => void
}

function createOverlayElement(
  title: string,
  cover: string | null,
  onExit: () => void,
): { element: HTMLDivElement; cleanup: () => void } {
  const element = document.createElement('div')
  element.className = 'bilix-listening'
  element.setAttribute('role', 'region')
  element.setAttribute('aria-label', '听视频模式')

  if (cover) {
    const background = document.createElement('div')
    background.className = 'bilix-listening-bg'
    background.style.backgroundImage = `url("${cover.replace(/"/g, '%22')}")`
    element.appendChild(background)
  }

  const gradient = document.createElement('div')
  gradient.className = 'bilix-listening-gradient'
  element.appendChild(gradient)

  const content = document.createElement('div')
  content.className = 'bilix-listening-content'

  const coverBox = document.createElement('div')
  coverBox.className = 'bilix-listening-cover'
  if (cover) {
    const image = document.createElement('img')
    image.src = cover
    image.alt = '视频封面'
    image.referrerPolicy = 'no-referrer'
    coverBox.appendChild(image)
  } else {
    coverBox.textContent = '♪'
  }
  content.appendChild(coverBox)

  const heading = document.createElement('h3')
  heading.className = 'bilix-listening-title'
  heading.textContent = title
  content.appendChild(heading)

  const caption = document.createElement('div')
  caption.className = 'bilix-listening-caption'
  const dot = document.createElement('span')
  dot.className = 'bilix-listening-dot'
  caption.appendChild(dot)
  const captionText = document.createElement('span')
  captionText.textContent = '正在听视频 · 音频保持播放'
  caption.appendChild(captionText)
  content.appendChild(caption)

  const exitButton = document.createElement('button')
  exitButton.type = 'button'
  exitButton.className = 'bilix-listening-exit'
  exitButton.textContent = '退出听视频'
  const handleExit = () => onExit()
  exitButton.addEventListener('click', handleExit)
  content.appendChild(exitButton)

  element.appendChild(content)

  return {
    element,
    cleanup: () => {
      exitButton.removeEventListener('click', handleExit)
    },
  }
}

export function ListeningOverlayPortal({
  title,
  cover,
  onExit,
}: ListeningOverlayPortalProps) {
  const onExitRef = useRef(onExit)
  onExitRef.current = onExit

  useEffect(() => {
    const target = findVideoArea()
    if (!target) return
    const surface = createShadowSurface({
      key: 'toolbox-listening',
      hostStyle: 'position: absolute; inset: 0; pointer-events: none; z-index: 10;',
      css: LISTENING_CSS,
    })
    target.appendChild(surface.host)
    const overlay = createOverlayElement(title, cover, () => onExitRef.current())
    surface.mountPoint.appendChild(overlay.element)

    return () => {
      overlay.cleanup()
      surface.dispose()
    }
  }, [title, cover])

  return null
}
