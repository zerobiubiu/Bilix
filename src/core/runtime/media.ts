export function findVideoElement(): HTMLVideoElement | null {
  const selectors = [
    '.bpx-player-video-wrap video',
    '.bpx-player-video-area video',
    '.bpx-player-container video',
    'video',
  ]
  for (const selector of selectors) {
    const element = document.querySelector(selector)
    if (element instanceof HTMLVideoElement) return element
  }

  // WASM 播放器灰度兜底：若 bwp-video 存在，尝试其 open shadowRoot 内的视频元素。
  const bwp = document.querySelector('bwp-video')
  if (bwp && bwp.shadowRoot) {
    const inner = bwp.shadowRoot.querySelector('video')
    if (inner instanceof HTMLVideoElement) return inner
  }
  return null
}

export function findVideoArea(): HTMLElement | null {
  return (
    document.querySelector<HTMLElement>('.bpx-player-video-area') ??
    document.querySelector<HTMLElement>('.bpx-player-container')
  )
}

export function findPlayerContainer(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.bpx-player-container')
}

export function findPrimaryArea(): HTMLElement | null {
  return document.querySelector<HTMLElement>('.bpx-player-primary-area')
}
