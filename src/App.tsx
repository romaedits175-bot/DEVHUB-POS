import { useCallback, useEffect, useMemo, useState } from 'react'
import Categories from './pages/Categories.tsx'
import Customers from './pages/Customers.tsx'
import Dashboard from './pages/Dashboard.tsx'
import POS from './pages/POS.tsx'
import Products from './pages/Products.tsx'
import SalesHistory from './pages/SalesHistory.tsx'
import Settings from './pages/Settings.tsx'
import Login from './pages/Login.tsx'
import ChangePinModal from './components/ChangePinModal.tsx'
import ShortcutsModal, {
  type ShortcutRow,
} from './components/ShortcutsModal.tsx'
import { useAuth } from './contexts/AuthContext.tsx'
import {
  isTypingTarget,
  registerShortcuts,
  type Shortcut,
} from './lib/shortcuts.ts'

const pages = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'pos', label: 'POS' },
  { id: 'products', label: 'Products' },
  { id: 'categories', label: 'Categories' },
  { id: 'customers', label: 'Customers' },
  { id: 'sales', label: 'Sales History' },
  { id: 'settings', label: 'Settings' },
] as const

type PageId = (typeof pages)[number]['id']

const cashierPages: PageId[] = ['dashboard', 'pos', 'sales']

function SettingsIcon() {
  return (
    <svg
      className="mr-2 h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <circle cx="12" cy="12" r="3" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg
      className="h-4 w-4"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" />
    </svg>
  )
}

function App() {
  const { currentUser, logout } = useAuth()
  const [page, setPage] = useState<PageId>('dashboard')
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null)
  const [changePinOpen, setChangePinOpen] = useState(false)
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [dark, setDark] = useState(
    () => document.documentElement.classList.contains('dark'),
  )

  const handleAddProduct = useCallback((barcode: string) => {
    setPendingBarcode(barcode)
    setPage('products')
  }, [])

  const clearPendingBarcode = useCallback(() => setPendingBarcode(null), [])

  function toggleTheme() {
    const next = !dark
    setDark(next)
    document.documentElement.classList.toggle('dark', next)
    localStorage.setItem('pos-theme', next ? 'dark' : 'light')
  }

  const visiblePages = useMemo(() => {
    if (!currentUser) return []
    return currentUser.role === 'admin'
      ? Array.from(pages)
      : pages.filter((p) => cashierPages.includes(p.id))
  }, [currentUser])

  const handleLock = useCallback(() => {
    setPage('dashboard')
    logout()
  }, [logout])

  // Build shortcut rows for the help modal (always consistent with handlers).
  const shortcutRows: ShortcutRow[] = useMemo(() => {
    if (!currentUser) return []
    const rows: ShortcutRow[] = visiblePages.map((p, i) => ({
      keys: `Alt + ${i + 1}`,
      label: `Go to ${p.label}`,
      category: 'Navigation',
    }))
    rows.push(
      { keys: 'Ctrl + L', label: 'Lock / sign out', category: 'Actions' },
      {
        keys: 'Ctrl + P',
        label: 'Open Change PIN',
        category: 'Actions',
      },
      {
        keys: 'Ctrl + D',
        label: 'Toggle dark mode',
        category: 'Actions',
      },
      {
        keys: 'Ctrl + /',
        label: 'Open this shortcut help',
        category: 'General',
      },
      { keys: 'Esc', label: 'Close modal / dialog', category: 'General' },
    )
    return rows
  }, [currentUser, visiblePages])

  // Register the actual key handlers whenever the visible page list changes.
  useEffect(() => {
    if (!currentUser) return
    const shortcuts: Shortcut[] = visiblePages.map((p, i) => ({
      id: `nav-${p.id}`,
      label: `Go to ${p.label}`,
      keys: `Alt+${i + 1}`,
      category: 'Navigation',
      match: (e) =>
        e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.shiftKey &&
        e.key === String(i + 1),
      handler: () => setPage(p.id),
    }))

    shortcuts.push(
      {
        id: 'lock',
        label: 'Lock',
        keys: 'Ctrl+L',
        category: 'Actions',
        match: (e) =>
          (e.ctrlKey || e.metaKey) &&
          !e.altKey &&
          !e.shiftKey &&
          e.key.toLowerCase() === 'l',
        handler: handleLock,
      },
      {
        id: 'change-pin',
        label: 'Change PIN',
        keys: 'Ctrl+P',
        category: 'Actions',
        match: (e) =>
          (e.ctrlKey || e.metaKey) &&
          !e.altKey &&
          !e.shiftKey &&
          e.key.toLowerCase() === 'p',
        handler: () => setChangePinOpen(true),
      },
      {
        id: 'dark',
        label: 'Toggle dark mode',
        keys: 'Ctrl+D',
        category: 'Actions',
        match: (e) =>
          (e.ctrlKey || e.metaKey) &&
          !e.altKey &&
          !e.shiftKey &&
          e.key.toLowerCase() === 'd',
        handler: toggleTheme,
      },
      {
        id: 'help',
        label: 'Open shortcut help',
        keys: 'Ctrl+/',
        category: 'General',
        match: (e) =>
          (e.ctrlKey || e.metaKey) && !e.altKey && e.key === '/',
        handler: () => setShortcutsOpen((o) => !o),
      },
    )
    return registerShortcuts(shortcuts)
    // toggleTheme uses `dark` but we rebuild on login/page change; ESLint
    // would otherwise insist on including it which rebinds too often.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser, visiblePages, handleLock, dark])

  // Esc closes the shortcuts modal is handled inside the modal; here we
  // only wire a global ? (Shift+/) as an extra way to open help.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTypingTarget(e.target)) return
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault()
        setShortcutsOpen((o) => !o)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  if (!currentUser) {
    return <Login />
  }

  const currentPage: PageId = visiblePages.some((p) => p.id === page)
    ? page
    : 'dashboard'

  return (
    <div className="no-print flex min-h-screen bg-slate-50 dark:bg-zinc-950">
      <nav className="flex w-52 shrink-0 flex-col border-r border-slate-200 bg-white p-4 dark:border-zinc-800 dark:bg-zinc-900">
        <div className="mb-4 flex items-center justify-between">
          <p className="px-2 text-sm font-semibold text-slate-900 dark:text-zinc-100">
            DevHub POS
          </p>
          <button
            type="button"
            onClick={toggleTheme}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            className="rounded-lg p-2 text-slate-500 hover:bg-slate-100 hover:text-slate-700 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            {dark ? <SunIcon /> : <MoonIcon />}
          </button>
        </div>
        <ul className="flex-1 space-y-1">
          {visiblePages.map((p, i) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setPage(p.id)}
                title={`Alt+${i + 1}`}
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm ${
                  currentPage === p.id
                    ? 'bg-slate-900 font-medium text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
                }`}
              >
                {p.id === 'settings' ? (
                  <span className="flex items-center">
                    <SettingsIcon />
                    {p.label}
                  </span>
                ) : (
                  <span>{p.label}</span>
                )}
                <span
                  className={`ml-2 rounded px-1.5 py-0.5 text-[10px] font-mono ${
                    currentPage === p.id
                      ? 'bg-white/20 text-white dark:bg-zinc-900/20 dark:text-zinc-900'
                      : 'bg-slate-100 text-slate-500 dark:bg-zinc-800 dark:text-zinc-500'
                  }`}
                >
                  {i + 1}
                </span>
              </button>
            </li>
          ))}
        </ul>
        <div className="mt-4 border-t border-slate-200 pt-3 dark:border-zinc-800">
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <p className="truncate text-sm font-medium text-slate-900 dark:text-zinc-100">
              {currentUser.name}
            </p>
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
                currentUser.role === 'admin'
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'bg-slate-200 text-slate-700 dark:bg-zinc-800 dark:text-zinc-300'
              }`}
            >
              {currentUser.role}
            </span>
          </div>
          <button
            type="button"
            onClick={handleLock}
            title="Ctrl+L"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            🔒 Lock
          </button>
          <button
            type="button"
            onClick={() => setChangePinOpen(true)}
            title="Ctrl+P"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            🔑 Change PIN
          </button>
          <button
            type="button"
            onClick={() => setShortcutsOpen(true)}
            title="Ctrl+/"
            className="flex w-full items-center gap-2 rounded-lg px-2 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
          >
            ⌨️ Shortcuts
          </button>
        </div>
      </nav>

      <main className="min-w-0 flex-1">
        {currentPage === 'dashboard' && <Dashboard onNavigate={setPage} />}
        {currentPage === 'pos' && <POS onAddProduct={handleAddProduct} />}
        {currentPage === 'products' && (
          <Products
            prefillBarcode={pendingBarcode}
            onPrefillConsumed={clearPendingBarcode}
          />
        )}
        {currentPage === 'categories' && <Categories />}
        {currentPage === 'customers' && <Customers />}
        {currentPage === 'sales' && <SalesHistory />}
        {currentPage === 'settings' && <Settings />}
      </main>

      {changePinOpen && (
        <ChangePinModal
          userId={currentUser.id}
          onClose={() => setChangePinOpen(false)}
        />
      )}
      {shortcutsOpen && (
        <ShortcutsModal
          shortcuts={shortcutRows}
          onClose={() => setShortcutsOpen(false)}
        />
      )}
    </div>
  )
}

export default App
