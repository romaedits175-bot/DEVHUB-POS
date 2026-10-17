import { useCallback, useState } from 'react'
import Categories from './pages/Categories.tsx'
import Customers from './pages/Customers.tsx'
import Dashboard from './pages/Dashboard.tsx'
import POS from './pages/POS.tsx'
import Products from './pages/Products.tsx'
import SalesHistory from './pages/SalesHistory.tsx'
import Settings from './pages/Settings.tsx'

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

function App() {
  const [page, setPage] = useState<PageId>('dashboard')
  const [pendingBarcode, setPendingBarcode] = useState<string | null>(null)

  const handleAddProduct = useCallback((barcode: string) => {
    setPendingBarcode(barcode)
    setPage('products')
  }, [])

  const clearPendingBarcode = useCallback(() => setPendingBarcode(null), [])

  return (
    <div className="no-print flex min-h-screen bg-slate-50">
      <nav className="w-52 shrink-0 border-r border-slate-200 bg-white p-4">
        <p className="mb-4 px-2 text-sm font-semibold text-slate-900">
          DevHub POS
        </p>
        <ul className="space-y-1">
          {pages.map((p) => (
            <li key={p.id}>
              <button
                type="button"
                onClick={() => setPage(p.id)}
                className={`w-full rounded-lg px-3 py-2 text-left text-sm ${
                  page === p.id
                    ? 'bg-slate-900 font-medium text-white'
                    : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                {p.id === 'settings' ? (
                  <span className="flex items-center">
                    <SettingsIcon />
                    {p.label}
                  </span>
                ) : (
                  p.label
                )}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <main className="min-w-0 flex-1">
        {page === 'dashboard' && <Dashboard onNavigate={setPage} />}
        {page === 'pos' && <POS onAddProduct={handleAddProduct} />}
        {page === 'products' && (
          <Products
            prefillBarcode={pendingBarcode}
            onPrefillConsumed={clearPendingBarcode}
          />
        )}
        {page === 'categories' && <Categories />}
        {page === 'customers' && <Customers />}
        {page === 'sales' && <SalesHistory />}
        {page === 'settings' && <Settings />}
      </main>
    </div>
  )
}

export default App
