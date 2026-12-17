function isEditableNode(node: unknown): boolean {
  if (!(node instanceof HTMLElement)) return false
  if (node.isContentEditable) return true
  return node.tagName === 'INPUT' || node.tagName === 'TEXTAREA' || node.tagName === 'SELECT'
}

export function installInputIsolation(shadowRoot: ShadowRoot, signal: AbortSignal): void {
  const stopIfEditable = (event: Event) => {
    const path = typeof event.composedPath === 'function' ? event.composedPath() : []
    if (!path.some((node) => isEditableNode(node))) return
    event.stopPropagation()
  }
  for (const type of ['keydown', 'keyup', 'keypress'] as const) {
    shadowRoot.addEventListener(type, stopIfEditable, { signal })
  }
}
