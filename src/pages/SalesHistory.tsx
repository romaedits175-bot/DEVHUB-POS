import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { SaleDetails, SaleSummary } from '../types/sale.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { formatPKR } from '../lib/format.ts'
import Receipt from '../components/Receipt.tsx'

type Preset = 'all' | 'today' | 'week' | 'month' | 'custom'

const presets: { id: Preset; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'today', label: 'Today' },
  { id: 'week', label: 'This Week' },
  { id: 'month', label: 'This Month' },
  { id: 'custom', label: 'Custom' },
]

function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate())
}

function startOfWeek(d: Date): Date {
  const s = startOfDay(d)
  const sinceMonday = (d.getDay() + 6) % 7
  s.setDate(s.getDate() - sinceMonday)
  return s
}

function startOfMonth(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), 1)
}

function formatDateTime(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  const date = d.toLocaleDateString('en-GB')
  const time = d.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })
  return `${date} ${time}`
}

function toLocalDateString(d: Date): string {
  const year = d.getFullYear()
  const month = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${year}-${month}-${day}`
}

export default function SalesHistory() {
  const [sales, setSales] = useState<SaleSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [preset, setPreset] = useState<Preset>('all')
  const [search, setSearch] = useState('')
  const [customFrom, setCustomFrom] = useState('')
  const [customTo, setCustomTo] = useState('')
  const [details, setDetails] = useState<SaleDetails | null>(null)
  const [deletingId, setDeletingId] = useState<number | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [exporting, setExporting] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const api = getElectronApi()
      if (!api) {
        setError(
          'Database API unavailable. Close the browser tab and run: npm run electron:dev',
        )
        setSales([])
        return
      }
      const rows = await api.getSales()
      setSales(rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load sales')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    let list = sales
    if (q) {
      list = list.filter((s) =>
        (s.invoice_number ?? '').toLowerCase().includes(q),
      )
    }

    const now = new Date()
    if (preset === 'today') {
      const start = startOfDay(now).getTime()
      list = list.filter((s) => new Date(s.created_at).getTime() >= start)
    } else if (preset === 'week') {
      const start = startOfWeek(now).getTime()
      list = list.filter((s) => new Date(s.created_at).getTime() >= start)
    } else if (preset === 'month') {
      const start = startOfMonth(now).getTime()
      list = list.filter((s) => new Date(s.created_at).getTime() >= start)
    } else if (preset === 'custom') {
      const from = customFrom
        ? new Date(`${customFrom}T00:00:00`).getTime()
        : null
      const to = customTo ? new Date(`${customTo}T23:59:59`).getTime() : null
      list = list.filter((s) => {
        const t = new Date(s.created_at).getTime()
        if (Number.isNaN(t)) return false
        if (from != null && t < from) return false
        if (to != null && t > to) return false
        return true
      })
    }
    return list
  }, [sales, search, preset, customFrom, customTo])

  const total = useMemo(
    () => filtered.reduce((sum, s) => sum + (Number(s.total) || 0), 0),
    [filtered],
  )

  async function openDetails(id: number) {
    const api = getElectronApi()
    if (!api) return
    setError(null)
    try {
      const data = await api.getSaleDetails(id)
      setDetails(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load sale details')
    }
  }

  async function handleDelete(id: number) {
    const api = getElectronApi()
    if (!api) return
    if (!confirm('Are you sure? This will restore stock.')) return
    setDeletingId(id)
    try {
      await api.deleteSale(id)
      await load()
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Delete failed')
    } finally {
      setDeletingId(null)
    }
  }

  async function handleExport() {
    const api = getElectronApi()
    if (!api) return
    setExporting(true)
    setSuccess(null)
    setError(null)
    try {
      const now = new Date()
      let from: string | undefined
      let to: string | undefined
      if (preset === 'today') {
        from = toLocalDateString(startOfDay(now))
        to = from
      } else if (preset === 'week') {
        from = toLocalDateString(startOfWeek(now))
        to = toLocalDateString(now)
      } else if (preset === 'month') {
        from = toLocalDateString(startOfMonth(now))
        to = toLocalDateString(now)
      } else if (preset === 'custom') {
        from = customFrom || undefined
        to = customTo || undefined
      }
      const result = await api.exportSales({
        from,
        to,
        search: search.trim() || undefined,
      })
      if (!result.canceled && result.ok) setSuccess('Sales exported.')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  return (
    <>
      <div className="min-h-screen bg-slate-50 p-6 dark:bg-zinc-950">
        <div className="mx-auto max-w-5xl">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h1 className="text-2xl font-semibold text-slate-900 dark:text-zinc-100">
              Sales History
            </h1>
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting || !getElectronApi()}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              {exporting ? 'Exporting…' : 'Export to Excel'}
            </button>
          </div>

          {error && (
            <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
              {error}
            </p>
          )}

          {success && (
            <p className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200">
              {success}
            </p>
          )}

          <div className="mb-3 flex flex-wrap items-center gap-2">
            {presets.map((p) => (
              <button
                key={p.id}
                type="button"
                onClick={() => setPreset(p.id)}
                className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
                  preset === p.id
                    ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                    : 'border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
                }`}
              >
                {p.label}
              </button>
            ))}
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search invoice…"
              className="ml-auto w-48 rounded-lg border border-slate-300 px-3 py-1.5 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
            />
          </div>

          {preset === 'custom' && (
            <div className="mb-4 flex items-center gap-4 text-sm text-slate-700 dark:text-zinc-400">
              <label className="flex items-center gap-2">
                From
                <input
                  type="date"
                  value={customFrom}
                  onChange={(e) => setCustomFrom(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                />
              </label>
              <label className="flex items-center gap-2">
                To
                <input
                  type="date"
                  value={customTo}
                  onChange={(e) => setCustomTo(e.target.value)}
                  className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                />
              </label>
            </div>
          )}

          {loading ? (
            <p className="text-slate-600 dark:text-zinc-400">Loading…</p>
          ) : (
            <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="px-4 py-3 font-medium">Invoice #</th>
                    <th className="px-4 py-3 font-medium">Date / Time</th>
                    <th className="px-4 py-3 font-medium">Total</th>
                    <th className="px-4 py-3 font-medium">Payment</th>
                    <th className="px-4 py-3 font-medium text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((s) => (
                    <tr
                      key={s.id}
                      onClick={() => void openDetails(s.id)}
                      className="cursor-pointer border-b border-slate-100 hover:bg-slate-50 dark:border-zinc-800 dark:hover:bg-zinc-800"
                    >
                      <td className="px-4 py-3 font-mono font-medium text-slate-900 dark:text-zinc-100">
                        {s.invoice_number}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-zinc-400">
                        {formatDateTime(s.created_at)}
                      </td>
                      <td className="px-4 py-3 font-medium text-slate-900 dark:text-zinc-100">
                        {formatPKR(Number(s.total) || 0)}
                      </td>
                      <td className="px-4 py-3 text-slate-600 dark:text-zinc-400">
                        {s.payment_method}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation()
                            void handleDelete(s.id)
                          }}
                          disabled={deletingId === s.id}
                          className="text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                  {filtered.length === 0 && !error && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-8 text-center text-slate-500 dark:text-zinc-400"
                      >
                        No sales found.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}

          {!loading && (
            <p className="mt-3 text-sm text-slate-600 dark:text-zinc-400">
              Showing {filtered.length} sale{filtered.length === 1 ? '' : 's'} —{' '}
              Total: <span className="font-semibold text-slate-900 dark:text-zinc-100">{formatPKR(total)}</span>
            </p>
          )}
        </div>
      </div>

      {details && (
        <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
          <div className="max-h-[90vh] w-[340px] overflow-y-auto rounded-xl bg-white p-4 shadow-lg dark:bg-zinc-900">
            <Receipt sale={details.sale} items={details.items} />
            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={() => window.print()}
                className="flex-1 rounded-lg bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                Print
              </button>
              <button
                type="button"
                onClick={() => setDetails(null)}
                className="flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {details &&
        createPortal(
          <div className="print-only">
            <Receipt sale={details.sale} items={details.items} />
          </div>,
          document.body,
        )}
    </>
  )
}
