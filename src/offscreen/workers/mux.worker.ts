import { muxTracksToMp4 } from '../../core/media/mp4Mux'

interface MuxWorkerRequest {
  type: 'mux'
  video: ArrayBuffer
  audio: ArrayBuffer | null
  slice?: { startSec: number; endSec: number }
}

type MuxWorkerResponse =
  | { type: 'progress'; ratio: number; stage: string }
  | { type: 'result'; buffer: ArrayBuffer }
  | { type: 'error'; message: string }

const scope = self as unknown as {
  onmessage: ((event: MessageEvent<MuxWorkerRequest>) => void) | null
  postMessage(message: MuxWorkerResponse, transfer?: Transferable[]): void
}

scope.onmessage = (event) => {
  const message = event.data
  if (!message || message.type !== 'mux') return
  void (async () => {
    try {
      const result = await muxTracksToMp4(
        message.video,
        message.audio,
        (progress) => {
          scope.postMessage({ type: 'progress', ratio: progress.ratio, stage: progress.stage })
        },
        message.slice ? { slice: message.slice } : undefined,
      )
      const buffer = result.buffer.slice(result.byteOffset, result.byteOffset + result.byteLength) as ArrayBuffer
      scope.postMessage({ type: 'result', buffer }, [buffer])
    } catch (error) {
      scope.postMessage({
        type: 'error',
        message: error instanceof Error ? error.message : String(error || 'MP4 混流失败'),
      })
    }
  })()
}
