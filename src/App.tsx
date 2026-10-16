import { useState } from 'react'
import Categories from './pages/Categories.tsx'
import Dashboard from './pages/Dashboard.tsx'
import POS from './pages/POS.tsx'
import Products from './pages/Products.tsx'
import SalesHistory from './pages/SalesHistory.tsx'

const pages = [
  { id: 'dashboard', label: 'Dashboard' },
  { id: 'pos', label: 'POS' },
  { id: 'products', label: 'Products' },
  { id: 'categories', label: 'Categories' },
  { id: 'sales', label: 'Sales History' },
] as const

type PageId = (typeof pages)[number]['id']

function App() {
  const [page, setPage] = useState<PageId>('dashboard')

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
                {p.label}
              </button>
            </li>
          ))}
        </ul>
      </nav>

      <main className="min-w-0 flex-1">
        {page === 'dashboard' && <Dashboard onNavigate={setPage} />}
        {page === 'pos' && <POS />}
        {page === 'products' && <Products />}
        {page === 'categories' && <Categories />}
        {page === 'sales' && <SalesHistory />}
      </main>
    </div>
  )
}

export default App
