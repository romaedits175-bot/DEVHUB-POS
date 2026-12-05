import { useEffect } from 'react'

export type ShortcutRow = {
  keys: string
  label: string
  category: string
}

type Props = {
  shortcuts: ShortcutRow[]
  onClose: () => void
}

function KeyChip({ children }: { children: React.ReactNode }) {
  return (
    <kbd className="inline-block rounded-md border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-mono font-medium text-slate-700 shadow-sm dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
      {children}
    </kbd>
  )
}

function renderKeys(keys: string) {
  return keys.split(' + ').map((k, i, arr) => (
    <span key={i} className="inline-flex items-center">
      <KeyChip>{k}</KeyChip>
      {i < arr.length - 1 && (
        <span className="mx-1 text-slate-400 dark:text-zinc-500">+</span>
      )}
    </span>
  ))
}

export default function ShortcutsModal({ shortcuts, onClose }: Props) {
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const grouped = shortcuts.reduce<Record<string, ShortcutRow[]>>((acc, s) => {
    ;(acc[s.category] ??= []).push(s)
    return acc
  }, {})

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
            Keyboard Shortcuts
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            ✕
          </button>
        </div>

        <div className="max-h-[70vh] space-y-4 overflow-y-auto">
          {Object.entries(grouped).map(([category, items]) => (
            <section key={category}>
              <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-zinc-500">
                {category}
              </h3>
              <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 dark:divide-zinc-800 dark:border-zinc-800">
                {items.map((s) => (
                  <li
                    key={s.keys + s.label}
                    className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
                  >
                    <span className="text-slate-700 dark:text-zinc-300">
                      {s.label}
                    </span>
                    <span className="flex items-center">
                      {renderKeys(s.keys)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>

        <p className="mt-4 text-xs text-slate-500 dark:text-zinc-500">
          Press <KeyChip>Esc</KeyChip> to close.
        </p>
      </div>
    </div>
  )
}
