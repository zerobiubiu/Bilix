import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { BiliApiClient } from '../../core/api/client'
import type { BiliBridgeClient } from '../../core/bridge/isolatedClient'
import {
  parsePvDataIndex,
  parseVideoShotResponse,
  resolveStoryboardFrame,
  type VideoStoryboard,
} from './storyboard'

interface PlayerOverlayProps {
  video: HTMLVideoElement | null
  container: HTMLElement
  barHost: HTMLElement
  api: BiliApiClient
  bridge: BiliBridgeClient
}

interface VideoSnapshot {
  duration: number
  currentTime: number
  rate: number
}

interface HoverState {
  x: number
  time: number
}

interface SpeedLayout {
  left: number
  width: number
  visible: boolean
}

interface SpeedDragState {
  pointerId: number
  startX: number
  startSpeed: number
  width: number
}

interface HoldState {
  timer: number | null
  holding: boolean
  active: boolean
  originalRate: number
  seekDelta: number
}

// 行为参数对应 portable_config 的 hold_speed.lua 与 uosc.conf。
const HOLD_DELAY_MS = 300
const HOLD_LEFT_RATE = 0.5
const HOLD_RIGHT_RATE = 3.5
const TAP_SEEK_SECONDS = 1
const TIMELINE_STEP_SECONDS = 5
const SPEED_STEP = 0.1
const SPEED_NOTCHES = 10
const SPEED_MIN = 0.1
const SPEED_MAX = 16
const SPEED_GAUGE_WIDTH = 112
const SPEED_GAUGE_HEIGHT = 32
const BAR_HEIGHT_AT_SCALE_ONE = 71
const DIGIT_RATES = [0.5, 1, 2, 3, 4, 5, 6, 7, 8, 9]

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max)
}

function clampRate(rate: number): number {
  return clamp(Math.round(rate * 100) / 100, SPEED_MIN, SPEED_MAX)
}

function formatTime(seconds: number, roundUp = false): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00'

  const total = roundUp ? Math.ceil(seconds) : Math.floor(seconds)
  const hours = Math.floor(total / 3600)
  const minutes = Math.floor((total % 3600) / 60)
  const secs = total % 60
  const mm = String(minutes).padStart(2, '0')
  const ss = String(secs).padStart(2, '0')

  return hours > 0 ? `${hours}:${mm}:${ss}` : `${mm}:${ss}`
}

function isEditableElement(node: EventTarget | null): boolean {
  if (!(node instanceof HTMLElement)) return false
  if (node.isContentEditable) return true

  return node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT'
}

function isTypingEvent(event: KeyboardEvent): boolean {
  const path = typeof event.composedPath === 'function' ? event.composedPath() : []
  for (const node of path) {
    if (isEditableElement(node)) return true
  }

  let active: Element | null = document.activeElement
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement
  }

  return isEditableElement(active)
}

function isInteractionScope(container: HTMLElement): boolean {
  if (!container.isConnected) return false
  if (container.matches(':hover')) return true

  const fullscreen = document.fullscreenElement
  if (fullscreen && container.contains(fullscreen)) return true

  return container.contains(document.activeElement)
}

export default function PlayerOverlay({
  video,
  container,
  barHost,
  api,
  bridge,
}: PlayerOverlayProps) {
  const [snapshot, setSnapshot] = useState<VideoSnapshot>({
    duration: 0,
    currentTime: 0,
    rate: 1,
  })
  const [hover, setHover] = useState<HoverState | null>(null)
  const [storyboard, setStoryboard] = useState<VideoStoryboard | null>(null)
  const [speedLayout, setSpeedLayout] = useState<SpeedLayout>({
    left: 0,
    width: SPEED_GAUGE_WIDTH,
    visible: false,
  })

  const timelineRef = useRef<HTMLDivElement>(null)
  const speedRef = useRef<SVGSVGElement>(null)
  const timelineDragRef = useRef<{ pointerId: number } | null>(null)
  const speedDragRef = useRef<SpeedDragState | null>(null)

  useEffect(() => {
    if (!video) {
      setSnapshot({ duration: 0, currentTime: 0, rate: 1 })
      return
    }

    const abortController = new AbortController()
    const sync = () => {
      setSnapshot((previous) => {
        const duration =
          Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0
        const currentTime = Number.isFinite(video.currentTime) ? video.currentTime : 0
        const rate =
          Number.isFinite(video.playbackRate) && video.playbackRate > 0
            ? video.playbackRate
            : 1

        if (
          previous.duration === duration &&
          previous.currentTime === currentTime &&
          previous.rate === rate
        ) {
          return previous
        }

        return { duration, currentTime, rate }
      })
    }

    const events = [
      'loadedmetadata',
      'durationchange',
      'timeupdate',
      'seeking',
      'seeked',
      'ratechange',
      'emptied',
      'play',
      'pause',
    ] as const

    for (const eventName of events) {
      video.addEventListener(eventName, sync, { signal: abortController.signal })
    }
    sync()

    return () => abortController.abort()
  }, [video])

  useEffect(() => {
    setHover(null)
    if (!video) {
      setStoryboard(null)
      return
    }

    const controller = new AbortController()
    let retryTimer: number | null = null
    let inFlight = false
    let queued = false
    let attemptedKey = ''
    let retryCount = 0

    const clearTimer = () => {
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer)
        retryTimer = null
      }
    }

    const schedule = (delay = 0) => {
      clearTimer()
      retryTimer = window.setTimeout(() => {
        retryTimer = null
        void sync()
      }, delay)
    }

    const sync = async () => {
      if (controller.signal.aborted) return
      if (inFlight) {
        queued = true
        return
      }
      inFlight = true
      try {
        const manifest = await bridge.request('player.getManifest', undefined, controller.signal)
        if (controller.signal.aborted) return
        if (!manifest.aid || !manifest.cid) {
          if (retryCount < 2) {
            retryCount += 1
            schedule(500)
          }
          return
        }
        const key = `${manifest.aid}:${manifest.cid}`
        if (key === attemptedKey) return
        attemptedKey = key
        retryCount = 0
        setStoryboard(null)
        const raw = await api.getVideoShot(manifest.aid, manifest.cid)
        if (controller.signal.aborted || attemptedKey !== key) return
        const parsed = parseVideoShotResponse(raw)
        let resolved = parsed
        if (parsed && parsed.index.length === 0 && parsed.pvdataUrl) {
          try {
            const response = await fetch(parsed.pvdataUrl, {
              credentials: 'omit',
              signal: controller.signal,
            })
            if (response.ok) {
              const timestamps = parsePvDataIndex(await response.arrayBuffer())
              if (timestamps.length > 0) resolved = { ...parsed, index: timestamps }
            }
          } catch {
            if (controller.signal.aborted) return
          }
        }
        const storyboardData = resolved && resolved.index.length > 0 ? resolved : null
        setStoryboard(storyboardData)
        const firstImage = storyboardData?.images[0]
        if (firstImage) {
          const preload = new Image()
          preload.src = firstImage
        }
      } catch {
        if (controller.signal.aborted) return
        if (!attemptedKey && retryCount < 2) {
          retryCount += 1
          schedule(500)
        }
      } finally {
        inFlight = false
        if (queued && !controller.signal.aborted) {
          queued = false
          schedule(0)
        }
      }
    }

    const handleMetadata = () => {
      if (!attemptedKey) schedule(0)
    }
    const handleEmptied = () => {
      attemptedKey = ''
      retryCount = 0
      setStoryboard(null)
      schedule(0)
    }

    video.addEventListener('loadedmetadata', handleMetadata)
    video.addEventListener('durationchange', handleMetadata)
    video.addEventListener('emptied', handleEmptied)
    const offRoute = bridge.onRouteChanged(() => schedule(150))
    schedule(0)

    return () => {
      controller.abort()
      clearTimer()
      video.removeEventListener('loadedmetadata', handleMetadata)
      video.removeEventListener('durationchange', handleMetadata)
      video.removeEventListener('emptied', handleEmptied)
      offRoute()
    }
  }, [video, api, bridge])

  const applyRate = useCallback(
    (nextRate: number) => {
      const rate = clampRate(nextRate)
      if (video) {
        try {
          video.playbackRate = rate
        } catch {
          return
        }
      }
      setSnapshot((previous) =>
        previous.rate === rate ? previous : { ...previous, rate },
      )
    },
    [video],
  )

  const seekTo = useCallback(
    (target: number) => {
      if (!video) return
      const duration = video.duration
      if (!Number.isFinite(duration) || duration <= 0) return

      const next = clamp(target, 0, duration)
      try {
        video.currentTime = next
      } catch {
        return
      }
      setSnapshot((previous) =>
        previous.currentTime === next ? previous : { ...previous, currentTime: next },
      )
    },
    [video],
  )

  const seekBy = useCallback(
    (delta: number) => {
      if (!video) return
      const current = Number.isFinite(video.currentTime) ? video.currentTime : 0
      seekTo(current + delta)
    },
    [video, seekTo],
  )

  // 时间线滚轮：上滚后退 5 秒，下滚前进 5 秒（timeline_step=-5）。
  useEffect(() => {
    const timeline = timelineRef.current
    if (!timeline) return

    const abortController = new AbortController()
    timeline.addEventListener(
      'wheel',
      (event) => {
        if (event.deltaY === 0) return
        event.preventDefault()
        event.stopPropagation()
        const delta =
          event.deltaY < 0 ? -TIMELINE_STEP_SECONDS : TIMELINE_STEP_SECONDS
        seekBy(delta)
      },
      { passive: false, signal: abortController.signal },
    )

    return () => abortController.abort()
  }, [seekBy])

  // 倍速表滚轮：上滚增加 0.1，下滚减少 0.1。
  useEffect(() => {
    const speedElement = speedRef.current
    if (!speedElement) return

    const abortController = new AbortController()
    speedElement.addEventListener(
      'wheel',
      (event) => {
        if (!video || event.deltaY === 0) return
        event.preventDefault()
        event.stopPropagation()
        const current = Number.isFinite(video.playbackRate) ? video.playbackRate : 1
        const direction = event.deltaY < 0 ? 1 : -1
        applyRate(current + direction * SPEED_STEP)
      },
      { passive: false, signal: abortController.signal },
    )

    return () => abortController.abort()
  }, [video, applyRate])

  // 测量左右原生控件组的位置，把倍速表放在两组之间的空白区中央。
  useEffect(() => {
    let rafId = 0

    const measure = () => {
      rafId = 0
      const barRect = barHost.getBoundingClientRect()
      if (barRect.width <= 0 || barRect.height <= 0) return

      const leftGroup = barHost.querySelector<HTMLElement>(
        '.bpx-player-control-bottom-left',
      )
      const rightGroup = barHost.querySelector<HTMLElement>(
        '.bpx-player-control-bottom-right',
      )
      const leftRect = leftGroup?.getBoundingClientRect()
      const rightRect = rightGroup?.getBoundingClientRect()
      const scale = barRect.height / BAR_HEIGHT_AT_SCALE_ONE
      const innerMargin = 10 * scale
      const leftEdge = leftRect ? leftRect.right - barRect.left + innerMargin : innerMargin
      const rightEdge = rightRect
        ? rightRect.left - barRect.left - innerMargin
        : barRect.width - innerMargin
      const gap = rightEdge - leftEdge
      const desiredWidth = SPEED_GAUGE_WIDTH * scale
      const visible = Number.isFinite(gap) && gap >= 64 * scale
      const width = visible ? Math.min(desiredWidth, gap) : desiredWidth
      const left = (leftEdge + rightEdge) / 2

      setSpeedLayout((previous) =>
        previous.left === left && previous.width === width && previous.visible === visible
          ? previous
          : { left, width, visible },
      )
    }

    const scheduleMeasure = () => {
      if (rafId) return
      rafId = requestAnimationFrame(measure)
    }

    scheduleMeasure()
    const resizeObserver = new ResizeObserver(scheduleMeasure)
    resizeObserver.observe(barHost)
    const leftGroup = barHost.querySelector<HTMLElement>(
      '.bpx-player-control-bottom-left',
    )
    const rightGroup = barHost.querySelector<HTMLElement>(
      '.bpx-player-control-bottom-right',
    )
    if (leftGroup) resizeObserver.observe(leftGroup)
    if (rightGroup) resizeObserver.observe(rightGroup)

    return () => {
      if (rafId) cancelAnimationFrame(rafId)
      resizeObserver.disconnect()
    }
  }, [barHost])

  // 快捷键：左右方向键短按 ±1 秒 / 长按 0.3 秒左 0.5x、右 3.5x 后松开恢复；
  // 数字键固定倍速、- / = 每次 ∓0.1、Backspace 复原 1x。
  useEffect(() => {
    if (!video) return

    const abortController = new AbortController()
    const leftState: HoldState = {
      timer: null,
      holding: false,
      active: false,
      originalRate: 1,
      seekDelta: -TAP_SEEK_SECONDS,
    }
    const rightState: HoldState = {
      timer: null,
      holding: false,
      active: false,
      originalRate: 1,
      seekDelta: TAP_SEEK_SECONDS,
    }

    const shouldHandle = (event: KeyboardEvent) => {
      if (event.isComposing) return false
      if (event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return false
      if (!isInteractionScope(container)) return false
      return !isTypingEvent(event)
    }

    const consume = (event: KeyboardEvent) => {
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
    }

    const restoreAll = () => {
      for (const state of [leftState, rightState]) {
        if (state.timer !== null) {
          window.clearTimeout(state.timer)
          state.timer = null
        }
        if (state.holding) {
          state.holding = false
          try {
            video.playbackRate = state.originalRate
          } catch {
            // 媒体元素已不可用时忽略恢复失败。
          }
        }
        state.active = false
      }
    }

    const handleArrowKeyDown = (
      event: KeyboardEvent,
      code: 'ArrowLeft' | 'ArrowRight',
    ) => {
      const state = code === 'ArrowLeft' ? leftState : rightState

      if (state.active) {
        consume(event)
        return
      }
      if (!shouldHandle(event)) return

      consume(event)
      if (event.repeat) return

      state.active = true
      state.holding = false
      state.originalRate = Number.isFinite(video.playbackRate) ? video.playbackRate : 1
      state.seekDelta = code === 'ArrowLeft' ? -TAP_SEEK_SECONDS : TAP_SEEK_SECONDS

      const holdRate = code === 'ArrowLeft' ? HOLD_LEFT_RATE : HOLD_RIGHT_RATE
      state.timer = window.setTimeout(() => {
        state.timer = null
        if (!state.active) return
        state.holding = true
        applyRate(holdRate)
      }, HOLD_DELAY_MS)
    }

    const handleArrowKeyUp = (
      event: KeyboardEvent,
      code: 'ArrowLeft' | 'ArrowRight',
    ) => {
      const state = code === 'ArrowLeft' ? leftState : rightState
      if (!state.active) return

      consume(event)
      if (state.timer !== null) {
        window.clearTimeout(state.timer)
        state.timer = null
      }
      if (state.holding) {
        state.holding = false
        applyRate(state.originalRate)
      } else {
        seekBy(state.seekDelta)
      }
      state.active = false
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.code === 'ArrowLeft') {
        handleArrowKeyDown(event, 'ArrowLeft')
        return
      }
      if (event.code === 'ArrowRight') {
        handleArrowKeyDown(event, 'ArrowRight')
        return
      }

      let targetRate: number | null = null
      let ignoreRepeat = false

      const digitMatch = /^(?:Digit|Numpad)([0-9])$/.exec(event.code)
      if (digitMatch) {
        targetRate = DIGIT_RATES[Number(digitMatch[1])]
        ignoreRepeat = true
      } else if (
        event.code === 'Minus' ||
        event.code === 'NumpadSubtract' ||
        event.code === 'Equal' ||
        event.code === 'NumpadAdd'
      ) {
        const current = Number.isFinite(video.playbackRate) ? video.playbackRate : 1
        const decreasing =
          event.code === 'Minus' || event.code === 'NumpadSubtract'
        targetRate = current + (decreasing ? -SPEED_STEP : SPEED_STEP)
      } else if (event.code === 'Backspace') {
        targetRate = 1
        ignoreRepeat = true
      } else {
        return
      }

      if (!shouldHandle(event)) return
      consume(event)
      if (ignoreRepeat && event.repeat) return
      if (targetRate !== null) applyRate(targetRate)
    }

    const handleKeyUp = (event: KeyboardEvent) => {
      if (event.code === 'ArrowLeft') {
        handleArrowKeyUp(event, 'ArrowLeft')
      } else if (event.code === 'ArrowRight') {
        handleArrowKeyUp(event, 'ArrowRight')
      }
    }

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') restoreAll()
    }

    window.addEventListener('keydown', handleKeyDown, {
      capture: true,
      signal: abortController.signal,
    })
    window.addEventListener('keyup', handleKeyUp, {
      capture: true,
      signal: abortController.signal,
    })
    window.addEventListener('blur', restoreAll, { signal: abortController.signal })
    document.addEventListener('visibilitychange', handleVisibilityChange, {
      signal: abortController.signal,
    })

    return () => {
      restoreAll()
      abortController.abort()
    }
  }, [video, container, applyRate, seekBy])

  const updateHoverFromEvent = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>): number | null => {
      const timeline = timelineRef.current
      if (!timeline) return null

      const rect = timeline.getBoundingClientRect()
      if (rect.width <= 0) return null

      const rawX = event.clientX - rect.left
      const fraction = clamp(rawX / rect.width, 0, 1)
      const duration = video?.duration
      if (!duration || !Number.isFinite(duration) || duration <= 0) {
        setHover(null)
        return null
      }

      const time = fraction * duration
      const barHeight = barHost.getBoundingClientRect().height
      const scale = barHeight > 0 ? barHeight / BAR_HEIGHT_AT_SCALE_ONE : 1
      const previewHalf = 88 * scale
      const minPreviewX = Math.min(rect.width / 2, previewHalf)
      const maxPreviewX = Math.max(rect.width / 2, rect.width - previewHalf)
      setHover({ x: clamp(rawX, minPreviewX, maxPreviewX), time })
      return time
    },
    [video, barHost],
  )

  const handleTimelinePointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return

    event.preventDefault()
    event.stopPropagation()
    const timeline = timelineRef.current
    if (!timeline) return

    timeline.setPointerCapture(event.pointerId)
    timelineDragRef.current = { pointerId: event.pointerId }
    const time = updateHoverFromEvent(event)
    if (time !== null) seekTo(time)
  }

  const handleTimelinePointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const dragging = timelineDragRef.current?.pointerId === event.pointerId
    if (dragging) {
      event.preventDefault()
      event.stopPropagation()
    }

    const time = updateHoverFromEvent(event)
    if (dragging && time !== null) seekTo(time)
  }

  const handleTimelinePointerUp = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (timelineDragRef.current?.pointerId !== event.pointerId) return

    event.preventDefault()
    event.stopPropagation()
    timelineDragRef.current = null
    const timeline = timelineRef.current
    if (timeline?.hasPointerCapture(event.pointerId)) {
      timeline.releasePointerCapture(event.pointerId)
    }
    updateHoverFromEvent(event)
  }

  const handleTimelinePointerCancel = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (timelineDragRef.current?.pointerId !== event.pointerId) return

    timelineDragRef.current = null
    const timeline = timelineRef.current
    if (timeline?.hasPointerCapture(event.pointerId)) {
      timeline.releasePointerCapture(event.pointerId)
    }
  }

  const handleTimelinePointerLeave = () => {
    if (!timelineDragRef.current) setHover(null)
  }

  const handleSpeedPointerDown = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return

    event.preventDefault()
    event.stopPropagation()
    const element = event.currentTarget
    element.setPointerCapture(event.pointerId)
    const width = element.getBoundingClientRect().width || SPEED_GAUGE_WIDTH
    const startSpeed = video && Number.isFinite(video.playbackRate) ? video.playbackRate : snapshot.rate
    speedDragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startSpeed,
      width,
    }
  }

  const handleSpeedPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = speedDragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return

    event.preventDefault()
    event.stopPropagation()
    const deltaX = event.clientX - drag.startX
    const notchSpacing = drag.width / (SPEED_NOTCHES + 1)
    const speedDelta = (-deltaX / notchSpacing) * SPEED_STEP
    const steps = Math.round(speedDelta / SPEED_STEP)
    const target = clampRate(drag.startSpeed + steps * SPEED_STEP)
    const current = video && Number.isFinite(video.playbackRate) ? video.playbackRate : snapshot.rate
    if (target !== current) applyRate(target)
  }

  const handleSpeedPointerUp = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (speedDragRef.current?.pointerId !== event.pointerId) return

    event.preventDefault()
    event.stopPropagation()
    speedDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleSpeedPointerCancel = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (speedDragRef.current?.pointerId !== event.pointerId) return

    speedDragRef.current = null
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId)
    }
  }

  const handleSpeedContextMenu = (event: ReactMouseEvent<SVGSVGElement>) => {
    event.preventDefault()
    event.stopPropagation()
    applyRate(1)
  }

  const progress =
    snapshot.duration > 0 ? clamp(snapshot.currentTime / snapshot.duration, 0, 1) : 0
  const elapsedLabel = formatTime(snapshot.currentTime)
  const remainingSeconds =
    snapshot.duration > 0
      ? Math.max(0, (snapshot.duration - snapshot.currentTime) / (snapshot.rate || 1))
      : 0
  const remainingLabel =
    snapshot.duration > 0 ? `-${formatTime(remainingSeconds, true)}` : '-00:00'
  const previewFrame =
    hover && storyboard ? resolveStoryboardFrame(storyboard, hover.time) : null
  const previewStyle = previewFrame
    ? {
        backgroundImage: `url("${previewFrame.url}")`,
        backgroundSize: `${previewFrame.xLength * 100}% ${previewFrame.yLength * 100}%`,
        backgroundPosition: `${
          previewFrame.xLength > 1
            ? (previewFrame.column / (previewFrame.xLength - 1)) * 100
            : 0
        }% ${
          previewFrame.yLength > 1
            ? (previewFrame.row / (previewFrame.yLength - 1)) * 100
            : 0
        }%`,
        aspectRatio: `${previewFrame.cellWidth} / ${previewFrame.cellHeight}`,
      }
    : null

  const speed = snapshot.rate
  const speedLabel = `${Math.round(speed * 100) / 100}x`
  const spacing = SPEED_GAUGE_WIDTH / (SPEED_NOTCHES + 1)
  const nearestSpeed = Math.round(speed / SPEED_STEP) * SPEED_STEP
  const nearestX =
    SPEED_GAUGE_WIDTH / 2 +
    ((nearestSpeed - speed) / SPEED_STEP) * spacing
  const halfIndex = Math.floor(SPEED_NOTCHES / 2)
  const notches = []
  for (let index = -halfIndex; index <= halfIndex; index += 1) {
    const notchSpeed = nearestSpeed + index * SPEED_STEP
    if (notchSpeed < -1e-9 || notchSpeed > 100) continue

    const x = nearestX + index * spacing
    const isBig = Math.abs(notchSpeed - Math.round(notchSpeed)) < 1e-8
    const isMedium =
      !isBig && Math.abs(notchSpeed * 2 - Math.round(notchSpeed * 2)) < 1e-8
    const top = isBig ? 17 : isMedium ? 19.2 : 21.4
    const strokeWidth = isBig ? 3 : 2
    const opacity = clamp(1.2 - Math.abs((x - SPEED_GAUGE_WIDTH / 2) / (SPEED_GAUGE_WIDTH / 2)), 0, 1)

    notches.push(
      <line
        key={index}
        x1={x}
        x2={x}
        y1={top}
        y2={28}
        stroke="#fff"
        strokeWidth={strokeWidth}
        opacity={opacity}
      />,
    )
  }

  return (
    <div className="bilix-overlay">
      <div
        ref={timelineRef}
        className="bilix-timeline"
        role="slider"
        aria-label="播放进度"
        aria-valuemin={0}
        aria-valuemax={Math.max(0, Math.round(snapshot.duration))}
        aria-valuenow={Math.round(snapshot.currentTime)}
        aria-valuetext={elapsedLabel}
        onPointerDown={handleTimelinePointerDown}
        onPointerMove={handleTimelinePointerMove}
        onPointerUp={handleTimelinePointerUp}
        onPointerCancel={handleTimelinePointerCancel}
        onPointerLeave={handleTimelinePointerLeave}
      >
        <div className="bilix-timeline-border" />
        <div
          className="bilix-timeline-progress"
          style={{
            left: `${progress * 100}%`,
            transform: `translateX(-${progress * 100}%)`,
          }}
        />
        <div className="bilix-time bilix-time-current">{elapsedLabel}</div>
        <div className="bilix-time bilix-time-remaining">{remainingLabel}</div>
        {hover ? (
          <div className="bilix-preview" style={{ left: `${hover.x}px` }}>
            {previewStyle ? <div className="bilix-preview-frame" style={previewStyle} /> : null}
            <div className="bilix-preview-time">{formatTime(hover.time)}</div>
          </div>
        ) : null}
      </div>

      <div
        className="bilix-speed"
        style={{
          left: `${speedLayout.left}px`,
          width: `${speedLayout.width}px`,
          display: speedLayout.visible ? 'block' : 'none',
        }}
      >
        <svg
          ref={speedRef}
          viewBox={`0 0 ${SPEED_GAUGE_WIDTH} ${SPEED_GAUGE_HEIGHT}`}
          role="slider"
          aria-label="播放速度"
          aria-valuemin={SPEED_MIN}
          aria-valuemax={SPEED_MAX}
          aria-valuenow={Math.round(speed * 100) / 100}
          aria-valuetext={speedLabel}
          onPointerDown={handleSpeedPointerDown}
          onPointerMove={handleSpeedPointerMove}
          onPointerUp={handleSpeedPointerUp}
          onPointerCancel={handleSpeedPointerCancel}
          onContextMenu={handleSpeedContextMenu}
        >
          <rect x="0" y="0" width="112" height="32" rx="6" fill="rgba(0,0,0,0.6)" />
          {notches}
          <polygon points="56,26 60,30 52,30" fill="#fff" />
          <text
            x="56"
            y="8.5"
            textAnchor="middle"
            dominantBaseline="central"
            fill="#fff"
            fontSize="15"
            fontFamily="inherit"
          >
            {speedLabel}
          </text>
        </svg>
      </div>
    </div>
  )
}
