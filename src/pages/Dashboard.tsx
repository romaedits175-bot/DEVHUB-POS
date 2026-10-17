import { useCallback, useEffect, useMemo, useState } from 'react'
import type { DashboardStats } from '../types/dashboard.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { formatPKR } from '../lib/format.ts'

type DashboardProps = {
  onNavigate: (page: 'pos' | 'products') => void
}

function dayLabel(dateStr: string): string {
  const d = new Date(`${dateStr}T00:00:00`)
  if (Number.isNaN(d.getTime())) return dateStr
  return d.toLocaleDateString('en-GB', { day: '2-digit', month: 'short' })
}

export default function Dashboard({ onNavigate }: DashboardProps) {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const api = getElectronApi()
      if (!api) {
        setError(
          'Database API unavailable. Close the browser tab and run: npm run electron:dev',
        )
        setStats(null)
        return
      }
      const data = await api.getDashboardStats()
      setStats(data)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load dashboard')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const maxDaily = useMemo(() => {
    if (!stats) return 0
    return Math.max(
      1,
      ...stats.last_7_days_sales.map((d) => Number(d.total) || 0),
    )
  }, [stats])

  return (
    <div className="min-h-screen bg-slate-50 p-6 dark:bg-zinc-950">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-zinc-100">Dashboard</h1>
          <button
            type="button"
            onClick={() => onNavigate('pos')}
            className="rounded-lg bg-slate-900 px-6 py-3 text-base font-semibold text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            New Sale
          </button>
        </div>

        {error && (
          <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-slate-600 dark:text-zinc-400">Loading…</p>
        ) : stats ? (
          <>
            <div className="mb-4 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
                <p className="text-sm text-slate-600 dark:text-zinc-400">Today's Sales</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-zinc-100">
                  {formatPKR(stats.today_total)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
                <p className="text-sm text-slate-600 dark:text-zinc-400">Transactions Today</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-zinc-100">
                  {stats.today_transactions}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
                <p className="text-sm text-slate-600 dark:text-zinc-400">Today's Profit</p>
                <p className="mt-1 text-2xl font-bold text-slate-900 dark:text-zinc-100">
                  {formatPKR(stats.today_profit)}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-sm">
                <p className="text-sm text-slate-600 dark:text-zinc-400">Total Udhaar Outstanding</p>
                <p
                  className={`mt-1 text-2xl font-bold ${stats.total_udhaar > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-zinc-100'}`}
                >
                  {formatPKR(stats.total_udhaar)}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm">
                <h2 className="border-b border-slate-100 dark:border-zinc-800 px-5 py-3 text-sm font-semibold text-slate-700 dark:text-zinc-400">
                  Low Stock Alerts
                </h2>
                {stats.low_stock_products.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-slate-500 dark:text-zinc-400">
                    All products are sufficiently stocked.
                  </p>
                ) : (
                  <ul>
                    {stats.low_stock_products.map((p) => {
                      const out = p.stock_qty <= 0
                      return (
                        <li key={p.id}>
                          <button
                            type="button"
                            onClick={() => onNavigate('products')}
                            className={`flex w-full items-center justify-between px-5 py-3 text-left text-sm ${
                              out
                                ? 'bg-red-50 hover:bg-red-100 dark:bg-red-900/30 dark:hover:bg-red-900/50'
                                : 'bg-amber-50 hover:bg-amber-100 dark:bg-amber-900/30 dark:hover:bg-amber-900/50'
                            }`}
                          >
                            <span className="font-medium text-slate-900 dark:text-zinc-100">
                              {p.name}
                            </span>
                            <span
                              className={`font-medium ${
                                out
                                  ? 'text-red-700 dark:text-red-400'
                                  : 'text-amber-700 dark:text-amber-300'
                              }`}
                            >
                              {p.stock_qty} left
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                )}
              </section>

              <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm">
                <h2 className="border-b border-slate-100 dark:border-zinc-800 px-5 py-3 text-sm font-semibold text-slate-700 dark:text-zinc-400">
                  Top Selling Today
                </h2>
                {stats.top_selling_today.length === 0 ? (
                  <p className="px-5 py-4 text-sm text-slate-500 dark:text-zinc-400">
                    No sales yet today.
                  </p>
                ) : (
                  <ul>
                    {stats.top_selling_today.map((t, i) => (
                      <li
                        key={t.product_name}
                        className="flex items-center justify-between px-5 py-2.5 text-sm"
                      >
                        <span className="flex items-center gap-3">
                          <span className="w-5 text-center font-medium text-slate-400 dark:text-zinc-500">
                            {i + 1}
                          </span>
                          <span className="font-medium text-slate-900 dark:text-zinc-100">
                            {t.product_name}
                          </span>
                        </span>
                        <span className="text-slate-600 dark:text-zinc-400">{t.qty} sold</span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <section className="mt-4 rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm">
              <h2 className="border-b border-slate-100 dark:border-zinc-800 px-5 py-3 text-sm font-semibold text-slate-700 dark:text-zinc-400">
                Last 7 Days
              </h2>
              <div className="flex gap-3 px-5 py-4">
                {stats.last_7_days_sales.map((d) => {
                  const total = Number(d.total) || 0
                  const pct = maxDaily > 0 ? Math.round((total / maxDaily) * 100) : 0
                  return (
                    <div
                      key={d.date}
                      className="flex flex-1 flex-col items-center"
                    >
                      <span className="mb-1 h-4 text-[10px] font-medium text-slate-600 dark:text-zinc-400">
                        {total > 0 ? formatPKR(total) : ''}
                      </span>
                      <div className="flex h-36 w-full items-end">
                        <div
                          className={`w-full rounded-t ${
                            total > 0
                              ? 'bg-slate-900 dark:bg-zinc-100'
                              : 'bg-slate-200 dark:bg-zinc-700'
                          }`}
                          style={{
                            height: `${total > 0 ? Math.max(pct, 6) : 4}%`,
                          }}
                        />
                      </div>
                      <span className="mt-1 text-[11px] text-slate-500 dark:text-zinc-400">
                        {dayLabel(d.date)}
                      </span>
                    </div>
                  )
                })}
              </div>
            </section>
          </>
        ) : null}
      </div>
    </div>
  )
}
