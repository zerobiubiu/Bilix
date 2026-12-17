export type BrowserFamily = 'chromium' | 'firefox' | 'unknown'

export interface RuntimeCapabilities {
  browser: BrowserFamily
  hasFileSystemAccess: boolean
  hasOffscreenDocument: boolean
  hasDnrSessionRules: boolean
  hasDownloadsApi: boolean
}

export interface CapabilityProbe {
  userAgent?: string
  hasShowSaveFilePicker?: boolean
  hasOffscreen?: boolean
  hasDnr?: boolean
  hasDownloads?: boolean
}

export function detectBrowserFamily(userAgent: string): BrowserFamily {
  if (/firefox\//i.test(userAgent)) return 'firefox'
  if (/chrome\/|chromium\/|edg\//i.test(userAgent)) return 'chromium'
  return 'unknown'
}

export function computeCapabilities(probe: CapabilityProbe): RuntimeCapabilities {
  return {
    browser: detectBrowserFamily(probe.userAgent ?? ''),
    hasFileSystemAccess: probe.hasShowSaveFilePicker === true,
    hasOffscreenDocument: probe.hasOffscreen === true,
    hasDnrSessionRules: probe.hasDnr === true,
    hasDownloadsApi: probe.hasDownloads === true,
  }
}

function safePick<T>(read: () => T | undefined): T | undefined {
  try {
    return read()
  } catch {
    return undefined
  }
}

export function detectCapabilities(): RuntimeCapabilities {
  const userAgent = safePick(() => navigator.userAgent) ?? ''
  const browser = detectBrowserFamily(userAgent)
  const hasShowSaveFilePicker = safePick(
    () =>
      typeof (window as unknown as { showSaveFilePicker?: unknown }).showSaveFilePicker ===
      'function',
  )
  const chromeApi = safePick(
    () =>
      (globalThis as unknown as {
        chrome?: {
          runtime?: {
            getManifest?: () => { permissions?: unknown }
            getContexts?: unknown
          }
          offscreen?: { createDocument?: unknown }
          declarativeNetRequest?: {
            updateSessionRules?: unknown
            updateDynamicRules?: unknown
          }
          downloads?: { download?: unknown }
        }
      }).chrome,
  )
  const permissions = safePick(() => chromeApi?.runtime?.getManifest?.()?.permissions)
  const permissionList = Array.isArray(permissions)
    ? permissions.filter((item): item is string => typeof item === 'string')
    : []
  const offscreenByApi = Boolean(
    chromeApi?.offscreen?.createDocument && chromeApi.runtime?.getContexts,
  )
  // 内容脚本只能看到 chrome.runtime/storage 等子集，chrome.offscreen 仅在扩展页/SW 可见；
  // 因此在内容脚本里结合 manifest 权限与浏览器家族判断，Firefox 构建会移除 offscreen 权限。
  const offscreenByManifest =
    browser !== 'firefox' && permissionList.includes('offscreen')
  return computeCapabilities({
    userAgent,
    hasShowSaveFilePicker,
    hasOffscreen: offscreenByApi || offscreenByManifest,
    hasDnr: Boolean(
      chromeApi?.declarativeNetRequest?.updateSessionRules ||
        chromeApi?.declarativeNetRequest?.updateDynamicRules ||
        (browser !== 'firefox' &&
          permissionList.some((permission) =>
            permission.toLowerCase().startsWith('declarativenetrequest'),
          )),
    ),
    hasDownloads: Boolean(
      chromeApi?.downloads?.download ||
        (browser !== 'firefox' && permissionList.includes('downloads')),
    ),
  })
}

export function capabilityNotice(caps: RuntimeCapabilities): string | null {
  if (caps.browser === 'firefox' || !caps.hasOffscreenDocument) {
    return '当前浏览器不支持 offscreen 下载组件（Firefox / 受限环境）：依赖该组件的中转下载已收起；可使用高级模式分轨保存（需 FSA）或复制 curl / aria2c 命令外部下载。'
  }
  if (!caps.hasFileSystemAccess) {
    return '当前环境不支持 File System Access 直写：大文件流式保存不可用，可使用高级模式单轨中转保存或复制下载命令。'
  }
  return null
}
