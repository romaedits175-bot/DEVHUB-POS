export type Shortcut = {
  id: string
  label: string
  keys: string
  category: 'Navigation' | 'Actions' | 'General'
  match: (e: KeyboardEvent) => boolean
  handler: (e: KeyboardEvent) => void
}

// Keep focus-safe: never swallow a key the user is typing into an input,
// unless the combo is clearly a chord (Ctrl/Alt/Meta).
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true
  if (target.isContentEditable) return true
  return false
}

export function registerShortcuts(shortcuts: Shortcut[]): () => void {
  function onKeyDown(e: KeyboardEvent) {
    const typing = isTypingTarget(e.target)
    for (const s of shortcuts) {
      if (!s.match(e)) continue
      if (typing && !(e.ctrlKey || e.metaKey || e.altKey)) return
      e.preventDefault()
      s.handler(e)
      return
    }
  }
  window.addEventListener('keydown', onKeyDown)
  return () => window.removeEventListener('keydown', onKeyDown)
}
