import { useCallback, useEffect, useMemo, useState } from 'react'
import type {
  Customer,
  CustomerInput,
  LedgerEntry,
} from '../types/customer.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { formatPKR } from '../lib/format.ts'

function inputClass() {
  return 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500'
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

const emptyForm: CustomerInput = { name: '', phone: '' }

export default function Customers() {
  const [customers, setCustomers] = useState<Customer[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [search, setSearch] = useState('')
  const [modalOpen, setModalOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState<CustomerInput>(emptyForm)
  const [saving, setSaving] = useState(false)
  const [ledger, setLedger] = useState<{
    customer: Customer
    entries: LedgerEntry[]
  } | null>(null)
  const [payOpen, setPayOpen] = useState(false)
  const [payAmount, setPayAmount] = useState('')
  const [payNote, setPayNote] = useState('')
  const [paying, setPaying] = useState(false)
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
        setCustomers([])
        return
      }
      const rows = await api.getCustomers()
      setCustomers(rows)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load customers')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase()
    if (!q) return customers
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        (c.phone ?? '').toLowerCase().includes(q),
    )
  }, [customers, search])

  const outstanding = useMemo(
    () =>
      customers.reduce((sum, c) => sum + (Number(c.total_due) || 0), 0),
    [customers],
  )

  function openAdd() {
    setEditingId(null)
    setForm(emptyForm)
    setModalOpen(true)
  }

  function openEdit(c: Customer) {
    setEditingId(c.id)
    setForm({ name: c.name ?? '', phone: c.phone ?? '' })
    setModalOpen(true)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return
    const payload: CustomerInput = {
      name: form.name.trim(),
      phone: form.phone?.trim() || undefined,
    }
    if (!payload.name) return

    setSaving(true)
    try {
      if (editingId == null) {
        await api.addCustomer(payload)
      } else {
        await api.updateCustomer(editingId, payload)
      }
      setModalOpen(false)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  async function handleDelete(id: number) {
    const api = getElectronApi()
    if (!api) return
    if (!confirm('Delete this customer?')) return
    try {
      await api.deleteCustomer(id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleExport() {
    const api = getElectronApi()
    if (!api) return
    setExporting(true)
    setSuccess(null)
    setError(null)
    try {
      const result = await api.exportCustomers()
      if (!result.canceled && result.ok) setSuccess('Customers exported.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setExporting(false)
    }
  }

  async function openLedger(c: Customer) {
    const api = getElectronApi()
    if (!api) return
    setError(null)
    try {
      const entries = await api.getCustomerLedger(c.id)
      setLedger({ customer: c, entries })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load ledger')
    }
  }

  async function handleReceivePayment(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api || !ledger) return
    const amount = Number(payAmount) || 0
    if (amount <= 0) return

    setPaying(true)
    try {
      await api.receivePayment({
        customer_id: ledger.customer.id,
        amount,
        note: payNote.trim() || undefined,
      })
      setPayAmount('')
      setPayNote('')
      setPayOpen(false)
      await load()
      const entries = await api.getCustomerLedger(ledger.customer.id)
      const updated = customers.find((c) => c.id === ledger.customer.id)
      setLedger({ customer: updated ?? ledger.customer, entries })
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Payment failed')
    } finally {
      setPaying(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6 dark:bg-zinc-950">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-zinc-100">Customers</h1>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={exporting || !getElectronApi()}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              {exporting ? 'Exporting…' : 'Export to Excel'}
            </button>
            <button
              type="button"
              onClick={openAdd}
              disabled={!getElectronApi()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Add Customer
            </button>
          </div>
        </div>

        <div className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
          <span className="text-sm text-slate-600 dark:text-zinc-400">Total Udhaar Outstanding: </span>
          <span
            className={`text-sm font-semibold ${outstanding > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-zinc-100'}`}
          >
            {formatPKR(outstanding)}
          </span>
        </div>

        <div className="mb-3">
          <input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or phone…"
            className="w-64 rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
          />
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

        {loading ? (
          <p className="text-slate-600 dark:text-zinc-400">Loading…</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-zinc-800 dark:bg-zinc-900">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Phone</th>
                  <th className="px-4 py-3 font-medium">Total Due</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => (
                  <tr
                    key={c.id}
                    onClick={() => void openLedger(c)}
                    className="cursor-pointer border-b border-slate-100 hover:bg-slate-50 dark:border-zinc-800 dark:hover:bg-zinc-800"
                  >
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-zinc-100">
                      {c.name}
                    </td>
                    <td className="px-4 py-3 text-slate-600 dark:text-zinc-400">{c.phone || '—'}</td>
                    <td
                      className={`px-4 py-3 font-medium ${
                        c.total_due > 0
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-zinc-100'
                      }`}
                    >
                      {formatPKR(Number(c.total_due) || 0)}
                    </td>
                    <td className="space-x-2 px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void openLedger(c)
                        }}
                        className="text-slate-700 hover:underline dark:text-zinc-400"
                      >
                        Ledger
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          openEdit(c)
                        }}
                        className="text-slate-700 hover:underline dark:text-zinc-400"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation()
                          void handleDelete(c.id)
                        }}
                        className="text-red-600 hover:underline dark:text-red-400"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
                {filtered.length === 0 && !error && (
                  <tr>
                    <td
                      colSpan={4}
                      className="px-4 py-8 text-center text-slate-500 dark:text-zinc-400"
                    >
                      No customers found.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        )}

        {modalOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <form
              onSubmit={(e) => void handleSubmit(e)}
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-lg dark:bg-zinc-900"
            >
              <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-zinc-100">
                {editingId == null ? 'Add Customer' : 'Edit Customer'}
              </h2>

              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Name *
                <input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  className={inputClass()}
                />
              </label>
              <label className="mb-6 block text-sm text-slate-700 dark:text-zinc-400">
                Phone
                <input
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                  className={inputClass()}
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        )}

        {ledger && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-lg">
              <div className="mb-4 flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                    {ledger.customer.name}
                  </h2>
                  <p className="text-sm text-slate-500 dark:text-zinc-400">
                    {ledger.customer.phone || 'No phone'}
                  </p>
                </div>
                <p
                  className={`text-lg font-bold ${ledger.customer.total_due > 0 ? 'text-red-600 dark:text-red-400' : 'text-slate-900 dark:text-zinc-100'}`}
                >
                  {formatPKR(Number(ledger.customer.total_due) || 0)}
                </p>
              </div>

              <button
                type="button"
                onClick={() => setPayOpen((v) => !v)}
                className="mb-4 w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                Receive Payment
              </button>

              {payOpen && (
                <form
                  onSubmit={(e) => void handleReceivePayment(e)}
                  className="mb-4 space-y-3 rounded-lg border border-slate-200 p-3 dark:border-zinc-800"
                >
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={payAmount}
                    onChange={(e) => setPayAmount(e.target.value)}
                    placeholder="Amount"
                    className={inputClass()}
                  />
                  <input
                    value={payNote}
                    onChange={(e) => setPayNote(e.target.value)}
                    placeholder="Note (optional)"
                    className={inputClass()}
                  />
                  <button
                    type="submit"
                    disabled={paying}
                    className="w-full rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                  >
                    {paying ? 'Processing…' : 'Confirm Payment'}
                  </button>
                </form>
              )}

              {ledger.entries.length === 0 ? (
                <p className="py-8 text-center text-sm text-slate-500 dark:text-zinc-400">
                  No credit sales or payments yet.
                </p>
              ) : (
                <ul className="space-y-2">
                  {ledger.entries.map((entry) => (
                    <li
                      key={`${entry.type}-${entry.id}`}
                      className="rounded-lg border border-slate-200 p-3 text-sm dark:border-zinc-800"
                    >
                      {entry.type === 'sale' ? (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-slate-900 dark:text-zinc-100">
                              {entry.invoice_number}
                            </span>
                            <span className="font-medium text-slate-900 dark:text-zinc-100">
                              {formatPKR(entry.total)}
                            </span>
                          </div>
                          <div className="mt-1 flex justify-between text-xs text-slate-500 dark:text-zinc-400">
                            <span>
                              Paid {formatPKR(entry.paid)} · Due{' '}
                              {formatPKR(entry.due)}
                            </span>
                            <span>{formatDateTime(entry.created_at)}</span>
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-green-700 dark:text-green-400">
                              Payment
                            </span>
                            <span className="font-medium text-green-700 dark:text-green-400">
                              −{formatPKR(entry.amount)}
                            </span>
                          </div>
                          <div className="mt-1 flex justify-between text-xs text-slate-500 dark:text-zinc-400">
                            <span>{entry.note || ''}</span>
                            <span>{formatDateTime(entry.created_at)}</span>
                          </div>
                        </>
                      )}
                    </li>
                  ))}
                </ul>
              )}

              <div className="mt-4 flex justify-end">
                <button
                  type="button"
                  onClick={() => setLedger(null)}
                  className="rounded-lg px-4 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800 dark:bg-zinc-800"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
