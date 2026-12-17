import type { VideoPageContext } from '../../core/runtime/pageContext'

export type ToolboxContextState =
  | { status: 'loading' }
  | { status: 'ready'; context: VideoPageContext }
  | { status: 'error'; message: string }

export type ToastKind = 'info' | 'error'

export type ShowToast = (message: string, kind?: ToastKind) => void
