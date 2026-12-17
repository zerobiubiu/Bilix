import { describe, expect, test } from 'bun:test'
import {
  clampLauncherPosition,
  defaultLauncherPosition,
  dragLauncherPosition,
  isDragGesture,
  LAUNCHER_SIZE,
  PANEL_VIEWPORT_MARGIN,
  resolveLauncherPosition,
  resolvePanelLayout,
} from '../src/features/toolbox/launcherGeometry'
import { sanitizeSettings } from '../src/core/storage/settings'

describe('悬浮图标坐标钳制与默认位置', () => {
  test('拖出视口四边时钳制在安全边距内', () => {
    const viewport = { width: 1280, height: 800 }
    expect(clampLauncherPosition({ x: 5000, y: 5000 }, viewport)).toEqual({
      x: 1280 - LAUNCHER_SIZE - 12,
      y: 800 - LAUNCHER_SIZE - 12,
    })
    expect(clampLauncherPosition({ x: -100, y: -20 }, viewport)).toEqual({ x: 12, y: 12 })
    expect(clampLauncherPosition({ x: 300.6, y: 200.4 }, viewport)).toEqual({
      x: 301,
      y: 200,
    })
  })

  test('默认停靠右侧中下方且解析已保存坐标时再次钳制', () => {
    const viewport = { width: 1280, height: 800 }
    const fallback = defaultLauncherPosition(viewport)
    expect(fallback.x).toBe(1280 - LAUNCHER_SIZE - 18)
    expect(fallback.y).toBe(512)
    expect(fallback.x).toBeGreaterThan(viewport.width / 2)

    expect(resolveLauncherPosition(null, viewport)).toEqual(fallback)
    expect(resolveLauncherPosition({ x: 9999, y: -999 }, viewport)).toEqual({
      x: 1280 - LAUNCHER_SIZE - 12,
      y: 12,
    })
  })

  test('小视口下仍保持完整可见', () => {
    const small = { width: 320, height: 240 }
    const clamped = clampLauncherPosition({ x: 999, y: 999 }, small)
    expect(clamped.x).toBe(small.width - LAUNCHER_SIZE - 12)
    expect(clamped.y).toBe(small.height - LAUNCHER_SIZE - 12)
    expect(clamped.x + LAUNCHER_SIZE).toBeLessThanOrEqual(small.width)
    expect(clamped.y + LAUNCHER_SIZE).toBeLessThanOrEqual(small.height)
  })
})

describe('拖拽位移阈值判定', () => {
  test('位移 >= 5px 判定为拖拽，< 5px 判定为点击', () => {
    const start = { x: 100, y: 100 }
    expect(isDragGesture(start, { x: 103, y: 100 })).toBe(false)
    expect(isDragGesture(start, { x: 102, y: 104 })).toBe(false)
    expect(isDragGesture(start, { x: 103, y: 104 })).toBe(true)
    expect(isDragGesture(start, { x: 100, y: 95 })).toBe(true)
    expect(
      isDragGesture(start, { x: 104.9, y: 100 }, 5),
    ).toBe(false)
  })

  test('拖拽按指针位移移动图标并钳制在视口边缘', () => {
    const viewport = { width: 800, height: 600 }
    const moved = dragLauncherPosition(
      { x: 300, y: 200 },
      { x: 100, y: 100 },
      { x: 160, y: 90 },
      viewport,
    )
    expect(moved).toEqual({ x: 360, y: 190 })

    const clamped = dragLauncherPosition(
      { x: 700, y: 500 },
      { x: 100, y: 100 },
      { x: 500, y: 500 },
      viewport,
    )
    expect(clamped).toEqual({
      x: viewport.width - LAUNCHER_SIZE - 12,
      y: viewport.height - LAUNCHER_SIZE - 12,
    })
  })
})

describe('浮动面板智能展开定位', () => {
  test('图标在右半边向左侧展开，左半边向右侧展开', () => {
    const viewport = { width: 1280, height: 800 }
    const rightSide = resolvePanelLayout({ x: 1200, y: 500 }, viewport, 400)
    expect(rightSide.side).toBe('left')
    expect(rightSide.width).toBe(420)
    expect(rightSide.left).toBe(1200 - 10 - 420)
    expect(rightSide.left + rightSide.width).toBeLessThanOrEqual(
      viewport.width - PANEL_VIEWPORT_MARGIN,
    )
    expect(rightSide.left).toBeGreaterThanOrEqual(PANEL_VIEWPORT_MARGIN)

    const leftSide = resolvePanelLayout({ x: 60, y: 300 }, viewport, 400)
    expect(leftSide.side).toBe('right')
    expect(leftSide.left).toBe(60 + LAUNCHER_SIZE + 10)
    expect(leftSide.left).toBeGreaterThanOrEqual(PANEL_VIEWPORT_MARGIN)
    expect(leftSide.left + leftSide.width).toBeLessThanOrEqual(
      viewport.width - PANEL_VIEWPORT_MARGIN,
    )
  })

  test('窄视口下宽度收缩并在水平/垂直方向钳制，面板完整可见', () => {
    const viewport = { width: 375, height: 667 }
    const layout = resolvePanelLayout({ x: 320, y: 560 }, viewport, 700)
    expect(layout.width).toBe(375 - 24)
    expect(layout.left).toBe(12)
    expect(layout.left + layout.width).toBe(375 - 12)
    expect(layout.maxHeight).toBeLessThanOrEqual(667 - 24)
    expect(layout.top).toBeGreaterThanOrEqual(12)
    expect(layout.top + layout.maxHeight).toBeLessThanOrEqual(667 - 12)
  })

  test('实测高度较小时垂直居中跟随图标并保持在安全区内', () => {
    const viewport = { width: 1280, height: 800 }
    const layout = resolvePanelLayout({ x: 1200, y: 500 }, viewport, 200)
    expect(layout.top).toBe(500 + Math.round(LAUNCHER_SIZE / 2 - 100))
    expect(layout.top).toBeGreaterThanOrEqual(12)
    expect(layout.top + 200).toBeLessThanOrEqual(800 - 12)

    const bottomLayout = resolvePanelLayout({ x: 1200, y: 744 }, viewport, 300)
    expect(bottomLayout.top + 300).toBeLessThanOrEqual(800 - 12)
  })
})

describe('设置存储悬浮图标位置', () => {
  test('保留有效坐标、清理非法坐标并忽略过时折叠项', () => {
    const valid = sanitizeSettings({
      launcherPosition: { x: 123.4, y: 456.6 },
      panelCollapsed: true,
    })
    expect(valid.launcherPosition).toEqual({ x: 123, y: 457 })
    expect(valid.subtitleFormat).toBe('SRT')

    expect(sanitizeSettings({ launcherPosition: { x: '10', y: 20 } }).launcherPosition).toBeNull()
    expect(
      sanitizeSettings({ launcherPosition: { x: Number.NaN, y: 20 } }).launcherPosition,
    ).toBeNull()
    expect(sanitizeSettings({}).launcherPosition).toBeNull()
  })
})
