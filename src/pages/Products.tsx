import { useCallback, useEffect, useState } from 'react'
import type { Category } from '../types/category.ts'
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
  if (product.stock_qty <= 0) return 'bg-red-50'
  if (product.stock_qty <= threshold) return 'bg-amber-50'
  return ''
}

function inputClass() {
  return 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500'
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

  // A product saved before categories existed may hold a value that is no
  // longer in the list; keep it selectable so editing does not drop it.
  const categoryNames = categories.map((c) => c.name)
  const categoryOptions =
    form.category && !categoryNames.includes(form.category)
      ? [...categoryNames, form.category]
      : categoryNames

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-5xl">
        <div className="mb-4 flex items-center justify-between">
          <h1 className="text-2xl font-semibold text-slate-900">Products</h1>
          <button
            type="button"
            onClick={openAdd}
            disabled={!getElectronApi()}
            className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Add Product
          </button>
        </div>

        {error && (
          <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        {loading ? (
          <p className="text-slate-600">Loading…</p>
        ) : (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-200 bg-slate-100 text-slate-700">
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
                    className={`border-b border-slate-100 ${stockRowClass(p)}`}
                  >
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {p.name}
                    </td>
                    <td className="px-4 py-3 font-mono text-slate-600">
                      {p.barcode || '—'}
                    </td>
                    <td className="px-4 py-3">
                      {formatPKR(Number(p.sale_price) || 0)}
                    </td>
                    <td className="px-4 py-3">{p.stock_qty}</td>
                    <td className="space-x-2 px-4 py-3 text-right">
                      <button
                        type="button"
                        onClick={() => openEdit(p)}
                        className="text-slate-700 hover:underline"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleDelete(p.id)}
                        className="text-red-600 hover:underline"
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
                      className="px-4 py-8 text-center text-slate-500"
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
              className="max-h-[90vh] w-full max-w-md overflow-y-auto rounded-xl bg-white p-6 shadow-lg"
            >
              <h2 className="mb-4 text-lg font-semibold text-slate-900">
                {editingId == null ? 'Add Product' : 'Edit Product'}
              </h2>

              <label className="mb-3 block text-sm text-slate-700">
                Name *
                <input
                  required
                  value={form.name}
                  onChange={(e) => updateField('name', e.target.value)}
                  className={inputClass()}
                />
              </label>
              <label className="mb-3 block text-sm text-slate-700">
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
                  className={inputClass()}
                />
                {barcodeError && (
                  <span className="mt-1 block text-xs text-red-600">
                    {barcodeError}
                  </span>
                )}
              </label>
              <label className="mb-3 block text-sm text-slate-700">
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
              <label className="mb-3 block text-sm text-slate-700">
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
              <label className="mb-3 block text-sm text-slate-700">
                Sale price
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={form.sale_price}
                  onChange={(e) => updateField('sale_price', e.target.value)}
                  className={inputClass()}
                />
              </label>
              <label className="mb-6 block text-sm text-slate-700">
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
                  className="rounded-lg px-4 py-2 text-sm text-slate-700 hover:bg-slate-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    </div>
  )
}
