const OFFSCREEN_PATH = 'pages/offscreen.html'
let creating: Promise<void> | null = null

interface ContextQueryOptions {
  contextTypes: string[]
}

type ContextAwareRuntime = typeof chrome.runtime & {
  getContexts?: (options: ContextQueryOptions) => Promise<Array<{ contextType?: string }>>
}

async function hasOffscreenDocument(): Promise<boolean> {
  const runtime = chrome.runtime as ContextAwareRuntime
  if (typeof runtime.getContexts !== 'function') return false
  const contexts = await runtime.getContexts({
    contextTypes: ['OFFSCREEN_DOCUMENT'],
  })
  return contexts.length > 0
}

export async function ensureOffscreenDocument(): Promise<void> {
  if (!chrome.offscreen?.createDocument) {
    throw new Error('当前浏览器不支持 offscreen 下载组件')
  }
  if (await hasOffscreenDocument()) return

  if (!creating) {
    creating = chrome.offscreen
      .createDocument({
        url: OFFSCREEN_PATH,
        reasons: [chrome.offscreen.Reason.BLOBS, chrome.offscreen.Reason.WORKERS],
        justification: '拉取媒体/字幕并在本地 Worker 中转换、混流后交给下载管理器保存',
      })
      .catch((error: unknown) => {
        const message = error instanceof Error ? error.message : String(error)
        if (/single offscreen|already exists|Only a single offscreen/i.test(message)) return
        throw error
      })
      .finally(() => {
        creating = null
      })
  }
  await creating
}
