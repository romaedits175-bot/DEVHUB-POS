import { useCallback, useEffect, useRef, useState } from 'react'
import type { Category } from '../types/category.ts'
import type {
  ImportMode,
  ImportPreview,
} from '../types/import.ts'
import type { Product, ProductInput } from '../types/product.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { formatPKR } from '../lib/format.ts'

type FormState = {
  name: string
  barcode: string
  category: string
  cost_price: string
  sale_price: string
  stock_qty: string
}

const emptyForm: FormState = {
  name: '',
  barcode: '',
  category: '',
  cost_price: '',
  sale_price: '',
  stock_qty: '',
}

function stockRowClass(product: Product) {
  const threshold = product.low_stock_threshold ?? 5
  if (product.stock_qty <= 0) return 'bg-red-50 dark:bg-red-900/20'
  if (product.stock_qty <= threshold) return 'bg-amber-50 dark:bg-amber-900/20'
  return ''
}

function inputClass() {
  return 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500'
}

type ProductsProps = {
  prefillBarcode?: string | null
  onPrefillConsumed?: () => void
}

export default function Products({
  prefillBarcode,
  onPrefillConsumed,
}: ProductsProps) {
  const [products, setProducts] = useState<Product[]>([])
  const [categories, setCategories] = useState<Category[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [modalOpen, setModalOpen] = useState(() => prefillBarcode != null)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [form, setForm] = useState<FormState>(() =>
    prefillBarcode ? { ...emptyForm, barcode: prefillBarcode } : emptyForm,
  )
  const [saving, setSaving] = useState(false)
  const [barcodeError, setBarcodeError] = useState<string | null>(null)
  const [success, setSuccess] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null)
  const [importMode, setImportMode] = useState<ImportMode>('skip')
  const [importing, setImporting] = useState(false)
  const [duplicateWarning, setDuplicateWarning] = useState<{
    code: string
    name: string
  } | null>(null)
  const salePriceRef = useRef<HTMLInputElement>(null)
  const audioCtx = useRef<AudioContext | null>(null)
  const scanBuffer = useRef('')
  const lastKeyTime = useRef(0)

  const isFormOpen = modalOpen

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const api = getElectronApi()
      if (!api) {
        setError(
          'Database API unavailable. Close the browser tab and run: npm run electron:dev',
        )
        setProducts([])
        setCategories([])
        return
      }
      const [productRows, categoryRows] = await Promise.all([
        api.getProducts(),
        api.getCategories(),
      ])
      setProducts(productRows)
      setCategories(categoryRows)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load products')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (prefillBarcode) onPrefillConsumed?.()
  }, [prefillBarcode, onPrefillConsumed])

  function openAdd() {
    setEditingId(null)
    setForm(emptyForm)
    setBarcodeError(null)
    setDuplicateWarning(null)
    setModalOpen(true)
  }

  function openEdit(product: Product) {
    setEditingId(product.id)
    setForm({
      name: product.name ?? '',
      barcode: product.barcode ?? '',
      category: product.category ?? '',
      cost_price: String(product.cost_price ?? ''),
      sale_price: String(product.sale_price ?? ''),
      stock_qty: String(product.stock_qty ?? ''),
    })
    setBarcodeError(null)
    setDuplicateWarning(null)
    setModalOpen(true)
  }

  function updateField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }))
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return

    const payload: ProductInput = {
      name: form.name.trim(),
      barcode: form.barcode.trim() || undefined,
      category: form.category.trim() || undefined,
      cost_price: Number(form.cost_price) || 0,
      sale_price: Number(form.sale_price) || 0,
      stock_qty: Number(form.stock_qty) || 0,
    }
    if (!payload.name) return

    if (payload.barcode) {
      const dup = products.find(
        (p) =>
          p.id !== editingId &&
          p.barcode != null &&
          p.barcode.trim().toLowerCase() === payload.barcode!.toLowerCase(),
      )
      if (dup) {
        setBarcodeError(
          `Barcode "${payload.barcode}" is already used by "${dup.name}".`,
        )
        return
      }
    }

    setSaving(true)
    try {
      if (editingId == null) {
        await api.addProduct(payload)
      } else {
        await api.updateProduct(editingId, payload)
      }
      setModalOpen(false)
      setBarcodeError(null)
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
    if (!confirm('Delete this product?')) return
    try {
      await api.deleteProduct(id)
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed')
    }
  }

  async function handleExport() {
    const api = getElectronApi()
    if (!api) return
    setBusy(true)
    setSuccess(null)
    setError(null)
    try {
      const result = await api.exportProducts()
      if (!result.canceled && result.ok) setSuccess('Products exported.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleDownloadTemplate() {
    const api = getElectronApi()
    if (!api) return
    setBusy(true)
    setSuccess(null)
    setError(null)
    try {
      const result = await api.downloadProductTemplate()
      if (!result.canceled && result.ok) setSuccess('Template downloaded.')
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download failed')
    } finally {
      setBusy(false)
    }
  }

  async function handleImportOpen() {
    const api = getElectronApi()
    if (!api) return
    setSuccess(null)
    setError(null)
    try {
      const preview = await api.importProductsPreview()
      if (preview) {
        setImportPreview(preview)
        setImportMode('skip')
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
    }
  }

  async function handleImportConfirm() {
    const api = getElectronApi()
    if (!api || !importPreview) return
    setImporting(true)
    setError(null)
    try {
      const result = await api.importProductsConfirm({
        rows: importPreview.validRows,
        mode: importMode,
      })
      setImportPreview(null)
      setSuccess(
        `${result.inserted} added, ${result.updated} updated, ${result.skipped} skipped`,
      )
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Import failed')
    } finally {
      setImporting(false)
    }
  }

  const playBeep = useCallback((freq: number) => {
    try {
      const ctx = audioCtx.current ?? new AudioContext()
      audioCtx.current = ctx
      if (ctx.state === 'suspended') void ctx.resume()
      const osc = ctx.createOscillator()
      const gain = ctx.createGain()
      osc.type = 'square'
      osc.frequency.value = freq
      const now = ctx.currentTime
      gain.gain.setValueAtTime(0.08, now)
      gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.12)
      osc.connect(gain)
      gain.connect(ctx.destination)
      osc.start(now)
      osc.stop(now + 0.12)
    } catch {
      // Audio unavailable; beeps are best-effort.
    }
  }, [])

  const handleScannedBarcode = useCallback(
    async (code: string) => {
      setForm((prev) => ({ ...prev, barcode: code }))
      setBarcodeError(null)
      setDuplicateWarning(null)
      playBeep(880)

      const api = getElectronApi()
      if (!api) return

      try {
        const rows = await api.getProducts()
        const dup = rows.find(
          (p) =>
            p.id !== editingId &&
            p.barcode != null &&
            p.barcode.trim().toLowerCase() === code.toLowerCase(),
        )
        if (dup) {
          playBeep(220)
          setDuplicateWarning({ code, name: dup.name })
        } else {
          salePriceRef.current?.focus()
        }
      } catch {
        salePriceRef.current?.focus()
      }
    },
    [editingId, playBeep],
  )

  useEffect(() => {
    if (!isFormOpen) return

    scanBuffer.current = ''
    lastKeyTime.current = 0

    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      if (e.key.length === 1) {
        const now = Date.now()
        if (now - lastKeyTime.current < 100) {
          scanBuffer.current += e.key
        } else {
          scanBuffer.current = e.key
        }
        lastKeyTime.current = now
        return
      }

      if (e.key === 'Enter') {
        const code = scanBuffer.current
        scanBuffer.current = ''
        lastKeyTime.current = 0
        if (code.length < 3) return
        void handleScannedBarcode(code)
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [isFormOpen, handleScannedBarcode])

  function confirmDuplicateBarcode() {
    setDuplicateWarning(null)
    salePriceRef.current?.focus()
  }

  function cancelDuplicateBarcode() {
    setDuplicateWarning(null)
    updateField('barcode', '')
  }

  // A product saved before categories existed may hold a value that is no
  // longer in the list; keep it selectable so editing does not drop it.
  const categoryNames = categories.map((c) => c.name)
  const categoryOptions =
    form.category && !categoryNames.includes(form.category)
      ? [...categoryNames, form.category]
      : categoryNames

  return (
    <div className="min-h-screen bg-slate-50 p-6 dark:bg-zinc-950">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold text-slate-900 dark:text-zinc-100">Products</h1>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleImportOpen()}
              disabled={busy || !getElectronApi()}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              Import from Excel
            </button>
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={busy || !getElectronApi()}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              Export to Excel
            </button>
            <button
              type="button"
              onClick={() => void handleDownloadTemplate()}
              disabled={busy || !getElectronApi()}
              className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              Download Template
            </button>
            <button
              type="button"
              onClick={openAdd}
              disabled={!getElectronApi()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Add Product
            </button>
          </div>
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
          <div className="overflow-hidden rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-3 font-medium">Name</th>
                  <th className="px-4 py-3 font-medium">Barcode</th>
                  <th className="px-4 py-3 font-medium">Price</th>
                  <th className="px-4 py-3 font-medium">Stock</th>
                  <th className="px-4 py-3 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {products.map((p) => (
                  <tr
                    key={p.id}
                    className={`border-b border-slate-100 dark:border-zinc-800 ${stockRowClass(p)}`}
                  >
                    <td className="px-4 py-3 font-medium text-slate-900 dark:text-zinc-100">
                      {p.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600 dark:text-zinc-400">
                      {p.barcode || '—'}
                    </td>
                    <td className="px-4 py-3 dark:text-zinc-100">
                      {formatPKR(Number(p.sale_price) || 0)}
                    </td>
                    <td className="px-4 py-3 dark:text-zinc-100">{p.stock_qty}</td>
                    <td className="space-x-2 px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="text-slate-700 dark:text-zinc-400 hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        className="text-red-600 dark:text-red-400 hover:underline"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
                {products.length === 0 && !error && (
                  <tr>
                    <td
                      colSpan={5}
                      className="px-4 py-8 text-center text-slate-500 dark:text-zinc-400"
                    >
                      No products yet. Add your first product.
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
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white dark:bg-zinc-900 p-6 shadow-lg"
            >
              <h2 className="mb-4 text-lg font-semibold text-slate-900 dark:text-zinc-100">
                {editingId == null ? 'Add Product' : 'Edit Product'}
              </h2>

              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Name *
                <input
                  required
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  className={inputClass()}
                />
              </label>
              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Barcode
                <input
                  value={form.barcode}
                  onChange={(e) => {
                    updateField('barcode', e.target.value)
                    setBarcodeError(null)
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.preventDefault()
                  }}
                  className={`${inputClass()} barcode-field`}
                />
                {barcodeError && (
                  <span className="mt-1 block text-xs text-red-600 dark:text-red-400">
                    {barcodeError}
                  </span>
                )}
              </label>

              {duplicateWarning && form.barcode === duplicateWarning.code && (
                <div className="mb-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200">
                  <p className="mb-2">
                    This barcode already exists — belongs to:{' '}
                    <span className="font-medium">{duplicateWarning.name}</span>
                    . Save anyway?
                  </p>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={confirmDuplicateBarcode}
                      className="rounded-lg bg-amber-600 px-3 py-1 text-xs font-medium text-white hover:bg-amber-700"
                    >
                      Confirm
                    </button>
                    <button
                      type="button"
                      onClick={cancelDuplicateBarcode}
                      className="rounded-lg border border-amber-300 px-3 py-1 text-xs font-medium text-amber-800 hover:bg-amber-100 dark:border-amber-700 dark:text-amber-200 dark:hover:bg-amber-900/40"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              )}
              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Category
                <select
                  value={form.category}
                  onChange={(e) => updateField('category', e.target.value)}
                  className={inputClass()}
                >
                  <option value="">— None —</option>
                  {categoryOptions.map((name) => (
                    <option key={name} value={name}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Cost price
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.cost_price}
                  onChange={(e) => updateField('cost_price', e.target.value)}
                  className={inputClass()}
                />
              </label>
              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Sale price
                <input
                  ref={salePriceRef}
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.sale_price}
                  onChange={(e) => updateField('sale_price', e.target.value)}
                  className={inputClass()}
                />
              </label>
              <label className="mb-6 block text-sm text-slate-700 dark:text-zinc-400">
                Stock qty
                <input
                  type="number"
                  min="0"
                  step="1"
                  value={form.stock_qty}
                  onChange={(e) => updateField('stock_qty', e.target.value)}
                  className={inputClass()}
                />
              </label>

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="rounded-lg px-4 py-2 text-sm text-slate-700 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 dark:bg-zinc-800"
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

        {importPreview && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
            <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl bg-white dark:bg-zinc-900 p-6 shadow-lg">
              <h2 className="mb-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
                Import Products
              </h2>
              <p className="mb-4 text-sm text-slate-600 dark:text-zinc-400">
                {importPreview.validRows.length} valid row
                {importPreview.validRows.length === 1 ? '' : 's'} found.
              </p>

              {importPreview.errors.length > 0 && (
                <div className="mb-4 max-h-40 overflow-y-auto rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
                  <p className="mb-1 font-medium">Errors</p>
                  <ul className="list-inside list-disc space-y-0.5">
                    {importPreview.errors.map((err, i) => (
                      <li key={i}>
                        Row {err.row}: {err.reason}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {importPreview.validRows.length > 0 && (
                <>
                  <div className="mb-4 overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-800">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-800 text-slate-700 dark:text-zinc-400">
                        <tr>
                          <th className="px-3 py-2 font-medium">Name</th>
                          <th className="px-3 py-2 font-medium">Barcode</th>
                          <th className="px-3 py-2 font-medium">Category</th>
                          <th className="px-3 py-2 font-medium text-right">Sale Price</th>
                          <th className="px-3 py-2 font-medium text-right">Stock</th>
                        </tr>
                      </thead>
                      <tbody>
                        {importPreview.validRows.slice(0, 10).map((row, i) => (
                          <tr
                            key={i}
                            className="border-b border-slate-100 dark:border-zinc-800"
                          >
                            <td className="px-3 py-2 font-medium text-slate-900 dark:text-zinc-100">
                              {row.name}
                            </td>
                            <td className="px-3 py-2 font-mono text-slate-600 dark:text-zinc-400">
                              {row.barcode || '—'}
                            </td>
                            <td className="px-3 py-2 text-slate-600 dark:text-zinc-400">
                              {row.category || '—'}
                            </td>
                            <td className="px-3 py-2 text-right dark:text-zinc-100">
                              {formatPKR(row.sale_price)}
                            </td>
                            <td className="px-3 py-2 text-right dark:text-zinc-100">
                              {row.stock_qty}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {importPreview.validRows.length > 10 && (
                      <p className="border-t border-slate-200 dark:border-zinc-800 px-3 py-2 text-xs text-slate-500 dark:text-zinc-400">
                        …and {importPreview.validRows.length - 10} more.
                      </p>
                    )}
                  </div>

                  <fieldset className="mb-4">
                    <legend className="mb-2 text-sm text-slate-700 dark:text-zinc-400">
                      On duplicate barcode
                    </legend>
                    <label className="mr-4 text-sm text-slate-700 dark:text-zinc-300">
                      <input
                        type="radio"
                        name="import-mode"
                        checked={importMode === 'skip'}
                        onChange={() => setImportMode('skip')}
                        className="mr-1"
                      />
                      Skip existing
                    </label>
                    <label className="text-sm text-slate-700 dark:text-zinc-300">
                      <input
                        type="radio"
                        name="import-mode"
                        checked={importMode === 'update'}
                        onChange={() => setImportMode('update')}
                        className="mr-1"
                      />
                      Update price/stock/category
                    </label>
                  </fieldset>
                </>
              )}

              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setImportPreview(null)}
                  className="rounded-lg px-4 py-2 text-sm text-slate-700 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-800 dark:bg-zinc-800"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleImportConfirm()}
                  disabled={importing || importPreview.validRows.length === 0}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {importing ? 'Importing…' : 'Confirm Import'}
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}
