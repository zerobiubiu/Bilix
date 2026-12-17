export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard?.writeText) {
      const { promise, resolve } = Promise.withResolvers<boolean>()
      let settled = false
      const finish = (ok: boolean) => {
        if (settled) return
        settled = true
        window.clearTimeout(timer)
        resolve(ok)
      }
      const timer = window.setTimeout(() => finish(false), 700)
      navigator.clipboard.writeText(text).then(
        () => finish(true),
        () => finish(false),
      )
      if (await promise) return true
    }
  } catch {
    // 导航到剪贴板权限不可用时走 execCommand 兜底。
  }
  try {
    const textarea = document.createElement('textarea')
    textarea.value = text
    textarea.setAttribute('readonly', '')
    textarea.style.cssText =
      'position: fixed; top: 0; left: 0; width: 1px; height: 1px; opacity: 0; pointer-events: none;'
    ;(document.body ?? document.documentElement).appendChild(textarea)
    textarea.select()
    textarea.setSelectionRange(0, text.length)
    const ok = document.execCommand('copy')
    textarea.remove()
    return ok
  } catch {
    return false
  }
}
