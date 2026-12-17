import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import { describeError, isAbortError } from '../../core/api/errors'
import { findVideoArea } from '../../core/runtime/media'
import type { FeatureContext } from '../../core/runtime/featureScope'
import { isContextPageKind, resolveVideoContext } from '../../core/runtime/pageContext'
import {
  updateSettings,
  type LauncherPosition,
} from '../../core/storage/settings'
import { BilixLogo } from '../../ui/BilixLogo'
import { Icon } from '../../ui/icons'
import { useBilixSettings } from '../../ui/useSettings'
import { VideoDownloadSection } from '../media-downloader/VideoDownloadSection'
import { ListeningOverlayPortal } from '../quick-actions/ListeningOverlay'
import { QuickActions } from '../quick-actions/QuickActions'
import { SubtitleSection } from '../subtitle-downloader/SubtitleSection'
import { VideoInfoSection } from '../video-info/VideoInfoSection'
import {
  clampLauncherPosition,
  dragLauncherPosition,
  isDragGesture,
  LAUNCHER_SIZE,
  resolveLauncherPosition,
  resolvePanelLayout,
  type Point,
  type ViewportSize,
} from './launcherGeometry'
import { SettingsDialog } from './SettingsDialog'
import type { ShowToast, ToastKind, ToolboxContextState } from './types'

interface ToolboxAppProps {
  ctx: FeatureContext
  host: HTMLElement
}

interface ToastState {
  id: number
  message: string
  kind: ToastKind
}

interface DragSession {
  pointerId: number
  startPointer: Point
  startLauncher: LauncherPosition
  moved: boolean
  latest: LauncherPosition
  stopSelectionGuard: (() => void) | null
}

function getExtensionVersion(): string {
  try {
    return chrome.runtime.getManifest().version || '0.0.0'
  } catch {
    return '0.0.0'
  }
}

function getToolboxViewport(commentsWidth: number): ViewportSize {
  const width = Math.max(
    0,
    window.innerWidth || document.documentElement.clientWidth || 0,
  )
  const height = Math.max(
    0,
    window.innerHeight || document.documentElement.clientHeight || 0,
  )
  if (document.documentElement.classList.contains('bilix-comments-open')) {
    const container = document.querySelector<HTMLElement>('.bpx-player-container')
    if (container?.getAttribute('data-screen') === 'web') {
      const reserved = Math.min(
        Math.max(0, Math.round(commentsWidth)),
        Math.round(width * 0.6),
      )
      return { width: Math.max(0, width - reserved), height }
    }
  }
  return { width, height }
}

function beginDragSelectionGuard(): () => void {
  const docEl = document.documentElement
  docEl.classList.add('bilix-launcher-dragging')
  const style = document.createElement('style')
  style.setAttribute('data-bilix-launcher-drag', 'true')
  style.textContent =
    'html.bilix-launcher-dragging, html.bilix-launcher-dragging * { user-select: none !important; -webkit-user-select: none !important; }'
  ;(document.head ?? docEl).appendChild(style)
  const preventSelection = (event: Event) => {
    event.preventDefault()
  }
  document.addEventListener('selectstart', preventSelection, true)
  try {
    window.getSelection()?.removeAllRanges()
  } catch {
    // 页面选区不可用时忽略。
  }
  return () => {
    docEl.classList.remove('bilix-launcher-dragging')
    style.remove()
    document.removeEventListener('selectstart', preventSelection, true)
  }
}

export function ToolboxApp({ ctx, host }: ToolboxAppProps) {
  const settings = useBilixSettings()
  const version = useMemo(getExtensionVersion, [])
  const [contextState, setContextState] = useState<ToolboxContextState>(() =>
    isContextPageKind(ctx.route.pageKind)
      ? { status: 'loading' }
      : { status: 'error', message: '当前页面类型暂未支持完整工具箱信息' },
  )
  const [listening, setListening] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [panelEverOpened, setPanelEverOpened] = useState(false)
  const [panelOpen, setPanelOpen] = useState(false)
  const [launcherPosition, setLauncherPosition] = useState<LauncherPosition>(() =>
    resolveLauncherPosition(settings.launcherPosition, getToolboxViewport(settings.commentsWidth)),
  )
  const [viewport, setViewport] = useState<ViewportSize>(() =>
    getToolboxViewport(settings.commentsWidth),
  )
  const [dragging, setDragging] = useState(false)
  const [panelHeight, setPanelHeight] = useState(0)
  const [nativeFullscreen, setNativeFullscreen] = useState(() =>
    Boolean(document.fullscreenElement),
  )
  const [toast, setToast] = useState<ToastState | null>(null)

  const toastTimerRef = useRef<number | null>(null)
  const panelRef = useRef<HTMLDivElement | null>(null)
  const dragRef = useRef<DragSession | null>(null)
  const draggingRef = useRef(false)
  const panelOpenRef = useRef(false)
  const viewportRef = useRef(viewport)
  const panelLayout = useMemo(
    () => resolvePanelLayout(launcherPosition, viewport, panelHeight),
    [launcherPosition, viewport, panelHeight],
  )

  const setPanelVisibility = useCallback((open: boolean) => {
    panelOpenRef.current = open
    if (open) setPanelEverOpened(true)
    setPanelOpen(open)
  }, [])

  const togglePanel = useCallback(() => {
    setPanelVisibility(!panelOpenRef.current)
  }, [setPanelVisibility])

  useEffect(() => {
    if (!isContextPageKind(ctx.route.pageKind)) {
      setContextState({ status: 'error', message: '当前页面类型暂未支持完整工具箱信息' })
      return
    }
    let active = true
    setContextState({ status: 'loading' })
    resolveVideoContext(ctx.route, ctx.api, ctx.signal, ctx.bridge).then(
      (context) => {
        if (!active || ctx.signal.aborted) return
        setContextState({ status: 'ready', context })
      },
      (error: unknown) => {
        if (!active || ctx.signal.aborted || isAbortError(error)) return
        setContextState({ status: 'error', message: describeError(error) })
      },
    )
    return () => {
      active = false
    }
  }, [ctx.route, ctx.api, ctx.signal])

  useEffect(() => {
    viewportRef.current = viewport
  }, [viewport])

  useEffect(() => {
    draggingRef.current = dragging
  }, [dragging])

  useEffect(() => {
    if (draggingRef.current) return
    setLauncherPosition(
      resolveLauncherPosition(settings.launcherPosition, viewportRef.current),
    )
  }, [settings.launcherPosition])

  useEffect(() => {
    const refreshViewport = () => {
      const next = getToolboxViewport(settings.commentsWidth)
      const previous = viewportRef.current
      if (next.width === previous.width && next.height === previous.height) return
      viewportRef.current = next
      setViewport(next)
      setLauncherPosition((current) => clampLauncherPosition(current, next))
    }
    refreshViewport()
    window.addEventListener('resize', refreshViewport)
    window.addEventListener('orientationchange', refreshViewport)
    const observer = new MutationObserver(refreshViewport)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['class'],
    })
    const container = document.querySelector<HTMLElement>('.bpx-player-container')
    if (container) {
      observer.observe(container, {
        attributes: true,
        attributeFilter: ['data-screen'],
      })
    }
    return () => {
      window.removeEventListener('resize', refreshViewport)
      window.removeEventListener('orientationchange', refreshViewport)
      observer.disconnect()
    }
  }, [settings.commentsWidth])

  useEffect(() => {
    const syncFullscreen = () => {
      setNativeFullscreen(Boolean(document.fullscreenElement))
    }
    document.addEventListener('fullscreenchange', syncFullscreen)
    return () => {
      document.removeEventListener('fullscreenchange', syncFullscreen)
    }
  }, [])

  useEffect(() => {
    host.style.display = nativeFullscreen ? 'none' : 'block'
    return () => {
      host.style.display = 'block'
    }
  }, [host, nativeFullscreen])

  useEffect(() => {
    if (!panelOpen || settingsOpen) return
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      event.stopImmediatePropagation()
      setPanelVisibility(false)
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [panelOpen, settingsOpen, setPanelVisibility])

  useEffect(() => {
    if (!panelEverOpened || !panelOpen) return
    const panel = panelRef.current
    if (!panel) return
    const measure = () => {
      // 使用 offsetHeight 避免入场 scale 动画影响测量，导致面板定位按缩放后的高度计算。
      const height = panel.offsetHeight
      if (height <= 0) return
      setPanelHeight((previous) => (Math.abs(previous - height) > 0.5 ? height : previous))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(panel)
    return () => {
      observer.disconnect()
    }
  }, [panelEverOpened, panelOpen])

  useEffect(() => {
    return () => {
      dragRef.current?.stopSelectionGuard?.()
      dragRef.current = null
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    }
  }, [])

  const showToast = useCallback<ShowToast>((message, kind = 'info') => {
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current)
    setToast({ id: Date.now(), message, kind })
    toastTimerRef.current = window.setTimeout(() => {
      setToast(null)
      toastTimerRef.current = null
    }, 2600)
  }, [])

  const handleLauncherPointerDown = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (dragRef.current) return
    event.preventDefault()
    event.stopPropagation()
    try {
      event.currentTarget.focus({ preventScroll: true })
    } catch {
      // 某些环境不支持 focus 选项时忽略。
    }
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // 不支持 Pointer Capture 时仍允许点击切换。
    }
    const startLauncher = launcherPosition
    dragRef.current = {
      pointerId: event.pointerId,
      startPointer: { x: event.clientX, y: event.clientY },
      startLauncher,
      moved: false,
      latest: startLauncher,
      stopSelectionGuard: null,
    }
  }

  const handleLauncherPointerMove = (event: ReactPointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    const current = { x: event.clientX, y: event.clientY }
    if (!drag.moved) {
      if (!isDragGesture(drag.startPointer, current)) return
      drag.moved = true
      drag.stopSelectionGuard = beginDragSelectionGuard()
      setDragging(true)
    }
    const next = dragLauncherPosition(
      drag.startLauncher,
      drag.startPointer,
      current,
      viewportRef.current,
    )
    drag.latest = next
    setLauncherPosition(next)
  }

  const finishLauncherDrag = (
    event: ReactPointerEvent<HTMLButtonElement>,
    cancelled: boolean,
  ) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    let moved = drag.moved
    let latest = drag.latest
    if (!cancelled) {
      const current = { x: event.clientX, y: event.clientY }
      if (!moved && isDragGesture(drag.startPointer, current)) {
        moved = true
        latest = dragLauncherPosition(
          drag.startLauncher,
          drag.startPointer,
          current,
          viewportRef.current,
        )
      } else if (moved) {
        latest = dragLauncherPosition(
          drag.startLauncher,
          drag.startPointer,
          current,
          viewportRef.current,
        )
      }
    }
    drag.stopSelectionGuard?.()
    drag.stopSelectionGuard = null
    dragRef.current = null
    try {
      if (event.currentTarget.hasPointerCapture(event.pointerId)) {
        event.currentTarget.releasePointerCapture(event.pointerId)
      }
    } catch {
      // 忽略释放捕获异常。
    }
    setDragging(false)
    if (!moved) {
      if (!cancelled) togglePanel()
      return
    }
    setLauncherPosition(latest)
    void updateSettings({ launcherPosition: latest })
  }

  const handleLauncherPointerUp = (event: ReactPointerEvent<HTMLButtonElement>) => {
    finishLauncherDrag(event, false)
  }

  const handleLauncherPointerCancel = (event: ReactPointerEvent<HTMLButtonElement>) => {
    finishLauncherDrag(event, true)
  }

  const handleLauncherLostPointerCapture = (event: ReactPointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId === event.pointerId) {
      finishLauncherDrag(event, true)
    }
  }

  const handleLauncherClick = (event: ReactMouseEvent<HTMLButtonElement>) => {
    if (event.detail !== 0) return
    togglePanel()
  }

  const toggleListening = useCallback(() => {
    if (!listening && !findVideoArea()) {
      showToast('当前页面没有可用的视频区域', 'error')
      return
    }
    setListening((value) => !value)
  }, [listening, showToast])

  const exitListening = useCallback(() => {
    setListening(false)
  }, [])

  const context = contextState.status === 'ready' ? contextState.context : null
  const listeningTitle = context?.title || document.title || 'Bilibili 视频'
  const listeningCover = context?.cover ?? null
  const launcherLabel = panelOpen ? '关闭 Bilix 工具箱' : '打开 Bilix 工具箱'

  return (
    <>
      {listening ? (
        <ListeningOverlayPortal
          title={listeningTitle}
          cover={listeningCover}
          onExit={exitListening}
        />
      ) : null}

      <button
        type="button"
        className={`bilix-launcher${panelOpen ? ' is-open' : ''}${dragging ? ' is-dragging' : ''}`}
        data-bilix-launcher="true"
        style={{
          left: `${launcherPosition.x}px`,
          top: `${launcherPosition.y}px`,
          width: LAUNCHER_SIZE,
          height: LAUNCHER_SIZE,
        }}
        onPointerDown={handleLauncherPointerDown}
        onPointerMove={handleLauncherPointerMove}
        onPointerUp={handleLauncherPointerUp}
        onPointerCancel={handleLauncherPointerCancel}
        onLostPointerCapture={handleLauncherLostPointerCapture}
        onClick={handleLauncherClick}
        onDragStart={(event) => event.preventDefault()}
        aria-label={`${launcherLabel}（可拖动调整位置）`}
        aria-expanded={panelOpen}
        aria-controls="bilix-toolbox-panel"
        aria-haspopup="dialog"
        title={`${launcherLabel} · 可拖动调整位置`}
      >
        <BilixLogo size={LAUNCHER_SIZE} className="bilix-launcher-logo" />
      </button>

      {panelEverOpened ? (
        <div
          ref={panelRef}
          id="bilix-toolbox-panel"
          className={`bilix-panel${panelOpen ? '' : ' is-hidden'}${dragging ? ' is-dragging' : ''}`}
          data-bilix-panel="true"
          style={{
            left: `${panelLayout.left}px`,
            top: `${panelLayout.top}px`,
            width: `${panelLayout.width}px`,
            maxHeight: `${panelLayout.maxHeight}px`,
          }}
          role="dialog"
          aria-label="Bilix 工具箱"
          aria-hidden={!panelOpen}
        >
          <div className="bilix-header">
            <div className="bilix-title-wrap">
              <BilixLogo size={24} className="bilix-logo" />
              <span className="bilix-title">Bilix 工具箱</span>
            </div>
            <div className="bilix-header-actions">
              <button
                type="button"
                className="bilix-icon-btn"
                onClick={() => setSettingsOpen(true)}
                aria-label="打开 Bilix 设置"
                title="设置"
              >
                <Icon name="settings" size={15} />
              </button>
              <button
                type="button"
                className="bilix-icon-btn"
                onClick={() => setPanelVisibility(false)}
                aria-label="关闭 Bilix 工具箱"
                title="关闭"
              >
                <Icon name="close" size={16} />
              </button>
            </div>
          </div>

          <div className="bilix-body">
            <QuickActions
              ctx={ctx}
              context={context}
              listening={listening}
              onToggleListening={toggleListening}
              onToast={showToast}
            />
            <VideoInfoSection contextState={contextState} onToast={showToast} />
            {context ? (
              <>
                <VideoDownloadSection ctx={ctx} context={context} onToast={showToast} />
                <SubtitleSection ctx={ctx} context={context} onToast={showToast} />
              </>
            ) : null}
          </div>

          <div className="bilix-footer">
            <div className="bilix-footer-left">
              <button
                type="button"
                className="bilix-link-btn"
                onClick={() => setSettingsOpen(true)}
                aria-label="打开工具箱设置"
                title="工具箱设置"
              >
                <Icon name="settings" size={14} />
                <span>设置</span>
              </button>
            </div>
            <span className="bilix-version">{`v${version}`}</span>
          </div>
        </div>
      ) : null}

      {settingsOpen ? (
        <SettingsDialog
          settings={settings}
          version={version}
          onChange={(patch) => void updateSettings(patch)}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}

      {toast ? (
        <div
          key={toast.id}
          className={`bilix-toast${toast.kind === 'error' ? ' is-error' : ''}`}
          role="status"
          aria-live="polite"
        >
          {toast.message}
        </div>
      ) : null}
    </>
  )
}
