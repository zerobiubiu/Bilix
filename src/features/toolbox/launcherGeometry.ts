import type { LauncherPosition } from '../../core/storage/settings'

export const LAUNCHER_SIZE = 44
export const LAUNCHER_VIEWPORT_MARGIN = 12
export const DRAG_THRESHOLD_PX = 5
export const PANEL_WIDTH = 420
export const PANEL_VIEWPORT_MARGIN = 12
export const PANEL_MAX_HEIGHT_CAP = 680
export const PANEL_MAX_HEIGHT_RATIO = 0.78
export const PANEL_GAP = 10

export interface Point {
  x: number
  y: number
}

export interface ViewportSize {
  width: number
  height: number
}

export interface PanelLayout {
  side: 'left' | 'right'
  left: number
  top: number
  width: number
  maxHeight: number
}

function clampAxis(value: number, viewportSize: number, size: number, margin: number): number {
  if (!Number.isFinite(viewportSize) || viewportSize <= 0) return 0
  if (!Number.isFinite(value)) return margin
  const max = viewportSize - size - margin
  if (max < margin) {
    // 极小视口放不下安全边距时，优先保证控件完整留在视口内（必要时贴边/居中）。
    const tightMax = Math.max(0, viewportSize - size)
    return Math.min(Math.max(0, Math.round(value)), Math.round(tightMax))
  }
  return Math.min(Math.max(margin, Math.round(value)), Math.floor(max))
}

export function clampLauncherPosition(
  position: LauncherPosition,
  viewport: ViewportSize,
): LauncherPosition {
  return {
    x: clampAxis(position.x, viewport.width, LAUNCHER_SIZE, LAUNCHER_VIEWPORT_MARGIN),
    y: clampAxis(position.y, viewport.height, LAUNCHER_SIZE, LAUNCHER_VIEWPORT_MARGIN),
  }
}

export function defaultLauncherPosition(viewport: ViewportSize): LauncherPosition {
  const width = Math.max(0, viewport.width)
  const height = Math.max(0, viewport.height)
  return clampLauncherPosition(
    {
      x: width - LAUNCHER_SIZE - 18,
      y: height * 0.64,
    },
    viewport,
  )
}

export function resolveLauncherPosition(
  saved: LauncherPosition | null | undefined,
  viewport: ViewportSize,
): LauncherPosition {
  return saved ? clampLauncherPosition(saved, viewport) : defaultLauncherPosition(viewport)
}

export function isDragGesture(
  startPointer: Point,
  currentPointer: Point,
  threshold = DRAG_THRESHOLD_PX,
): boolean {
  const dx = currentPointer.x - startPointer.x
  const dy = currentPointer.y - startPointer.y
  return Math.hypot(dx, dy) >= threshold
}

export function dragLauncherPosition(
  startLauncher: LauncherPosition,
  startPointer: Point,
  currentPointer: Point,
  viewport: ViewportSize,
): LauncherPosition {
  return clampLauncherPosition(
    {
      x: startLauncher.x + (currentPointer.x - startPointer.x),
      y: startLauncher.y + (currentPointer.y - startPointer.y),
    },
    viewport,
  )
}

export function resolvePanelLayout(
  launcher: LauncherPosition,
  viewport: ViewportSize,
  measuredHeight?: number,
): PanelLayout {
  const viewportWidth = Math.max(0, viewport.width)
  const viewportHeight = Math.max(0, viewport.height)
  const margin = PANEL_VIEWPORT_MARGIN

  const availableWidth = Math.max(0, viewportWidth - margin * 2)
  const width = Math.round(Math.min(PANEL_WIDTH, availableWidth))

  const maxHeight = Math.max(
    0,
    Math.floor(
      Math.min(
        PANEL_MAX_HEIGHT_CAP,
        viewportHeight * PANEL_MAX_HEIGHT_RATIO,
        viewportHeight - margin * 2,
      ),
    ),
  )

  const centerX = launcher.x + LAUNCHER_SIZE / 2
  const side: PanelLayout['side'] = centerX >= viewportWidth / 2 ? 'left' : 'right'
  const preferredLeft =
    side === 'left'
      ? launcher.x - PANEL_GAP - width
      : launcher.x + LAUNCHER_SIZE + PANEL_GAP
  const maxLeft = Math.max(margin, viewportWidth - width - margin)
  const left = Math.round(Math.min(Math.max(margin, preferredLeft), maxLeft))

  const effectiveHeight =
    typeof measuredHeight === 'number' &&
    Number.isFinite(measuredHeight) &&
    measuredHeight > 0
      ? Math.min(Math.ceil(measuredHeight), maxHeight)
      : maxHeight
  const maxTop = Math.max(margin, viewportHeight - effectiveHeight - margin)
  const centeredTop = launcher.y + LAUNCHER_SIZE / 2 - effectiveHeight / 2
  const top = Math.round(Math.min(Math.max(margin, centeredTop), maxTop))

  return { side, left, top, width, maxHeight }
}
