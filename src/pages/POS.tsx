import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Product } from '../types/product.ts'
import type { Sale } from '../types/sale.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { formatPKR } from '../lib/format.ts'
import Receipt from '../components/Receipt.tsx'

type CartItem = {
  product_id: number
  product_name: string
  unit_price: number
  quantity: number
}

type PaymentMethod = 'Cash' | 'Card' | 'EasyPaisa' | 'JazzCash'

const paymentMethods: PaymentMethod[] = ['Cash', 'Card', 'EasyPaisa', 'JazzCash']

export default function POS() {
  const [products, setProducts] = useState<Product[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [query, setQuery] = useState('')
  const [cart, setCart] = useState<CartItem[]>([])
  const [discountType, setDiscountType] = useState<'amount' | 'percent'>(
    'amount',
  )
  const [discountValue, setDiscountValue] = useState('')
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('Cash')
  const [receipt, setReceipt] = useState<{
    sale: Sale
    items: CartItem[]
  } | null>(null)
  const [completing, setCompleting] = useState(false)
  const [taxPercent, setTaxPercent] = useState(0)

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
        return
      }
      const [rows, settings] = await Promise.all([
        api.getProducts(),
        api.getSettings(),
      ])
      setProducts(rows)
      setTaxPercent(Number(settings.tax_percent) || 0)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load products')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (!q) return products
    return products.filter(
      (p) =>
        p.name.toLowerCase().includes(q) ||
        (p.barcode ?? '').toLowerCase().includes(q),
    )
  }, [products, query])

  const subtotal = useMemo(
    () => cart.reduce((sum, i) => sum + i.quantity * i.unit_price, 0),
    [cart],
  )

  const discountAmount = useMemo(() => {
    const raw = Number(discountValue) || 0
    const amount = discountType === 'percent' ? (subtotal * raw) / 100 : raw
    return Math.max(0, Math.min(amount, subtotal))
  }, [discountValue, discountType, subtotal])

  const total = subtotal - discountAmount

  const taxAmount = useMemo(() => {
    const taxable = subtotal - discountAmount
    return Math.max(0, (taxable * taxPercent) / 100)
  }, [subtotal, discountAmount, taxPercent])

  const grandTotal = total + taxAmount

  function addToCart(product: Product) {
    setCart((prev) => {
      const existing = prev.find((i) => i.product_id === product.id)
      const stock = product.stock_qty
      const currentQty = existing?.quantity ?? 0
      if (stock != null && currentQty >= stock) return prev
      if (existing) {
        return prev.map((i) =>
          i.product_id === product.id ? { ...i, quantity: i.quantity + 1 } : i,
        )
      }
      return [
        ...prev,
        {
          product_id: product.id,
          product_name: product.name,
          unit_price: Number(product.sale_price) || 0,
          quantity: 1,
        },
      ]
    })
  }

  function changeQty(productId: number, delta: number) {
    setCart((prev) =>
      prev.map((i) => {
        if (i.product_id !== productId) return i
        const product = products.find((p) => p.id === productId)
        const stock = product?.stock_qty
        const next = i.quantity + delta
        if (next < 1) return i
        if (stock != null && next > stock) return i
        return { ...i, quantity: next }
      }),
    )
  }

  function removeItem(productId: number) {
    setCart((prev) => prev.filter((i) => i.product_id !== productId))
  }

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    const q = query.trim()
    if (!q) return
    const byBarcode = products.find(
      (p) => p.barcode && p.barcode.trim() === q,
    )
    if (byBarcode) {
      addToCart(byBarcode)
      setQuery('')
      return
    }
    if (filtered.length === 1) {
      addToCart(filtered[0])
      setQuery('')
    }
  }

  async function handleCompleteSale() {
    const api = getElectronApi()
    if (!api || cart.length === 0) return

    setCompleting(true)
    setError(null)
    try {
      const sale = await api.completeSale({
        items: cart.map((i) => ({
          product_id: i.product_id,
          product_name: i.product_name,
          quantity: i.quantity,
          unit_price: i.unit_price,
        })),
        discount: discountAmount,
        tax: taxAmount,
        payment_method: paymentMethod,
      })
      setReceipt({ sale, items: cart })
      setCart([])
      setDiscountValue('')
      setDiscountType('amount')
      setPaymentMethod('Cash')
      await load()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sale failed')
    } finally {
      setCompleting(false)
    }
  }

  function startNewSale() {
    setReceipt(null)
  }

  return (
    <>
      <div className="flex h-screen bg-slate-50">
      {/* Left: product picker */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-slate-200 bg-white p-3">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search name or scan barcode…"
            className="w-full rounded-lg border border-slate-300 px-4 py-3 text-lg focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
          />
        </div>

        {error && (
          <p className="mx-3 mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
            {error}
          </p>
        )}

        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <p className="text-slate-600">Loading…</p>
          ) : (
            <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-4">
              {filtered.map((p) => {
                const out = p.stock_qty <= 0
                const cartQty =
                  cart.find((i) => i.product_id === p.id)?.quantity ?? 0
                return (
                  <div
                    key={p.id}
                    className={`rounded-xl border p-3 shadow-sm transition ${
                      out
                        ? 'border-slate-200 bg-slate-100 opacity-50'
                        : 'border-slate-200 bg-white'
                    }`}
                  >
                    <button
                      type="button"
                      disabled={out}
                      onClick={() => addToCart(p)}
                      className={`block w-full text-left ${
                        out ? 'cursor-not-allowed' : 'cursor-pointer'
                      }`}
                    >
                      <p className="truncate font-medium text-slate-900">
                        {p.name}
                      </p>
                      <p className="mt-1 text-lg font-semibold text-slate-900">
                        {formatPKR(Number(p.sale_price) || 0)}
                      </p>
                      <p
                        className={`mt-1 text-xs ${out ? 'text-red-600' : 'text-slate-500'}`}
                      >
                        {out ? 'Out of stock' : `Stock: ${p.stock_qty}`}
                      </p>
                    </button>

                    {cartQty > 0 && (
                      <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 p-1">
                        <button
                          type="button"
                          onClick={() => changeQty(p.id, -1)}
                          disabled={cartQty <= 1}
                          className="h-9 w-9 rounded-lg text-lg font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                          aria-label={`Decrease ${p.name}`}
                        >
                          −
                        </button>
                        <span className="font-semibold text-slate-900">
                          {cartQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => changeQty(p.id, 1)}
                          disabled={p.stock_qty != null && cartQty >= p.stock_qty}
                          className="h-9 w-9 rounded-lg text-lg font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                          aria-label={`Increase ${p.name}`}
                        >
                          +
                        </button>
                      </div>
                    )}
                  </div>
                )
              })}
              {filtered.length === 0 && !error && (
                <p className="col-span-full py-8 text-center text-slate-500">
                  No products match your search.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: cart */}
      <div className="flex w-96 shrink-0 flex-col border-l border-slate-200 bg-white">
        <div className="flex items-center justify-between border-b border-slate-200 p-4">
          <h2 className="text-lg font-semibold text-slate-900">Cart</h2>
          <button
            type="button"
            onClick={() => setCart([])}
            disabled={cart.length === 0}
            className="text-sm text-red-600 hover:underline disabled:opacity-50"
          >
            Clear
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          {cart.length === 0 ? (
            <p className="py-8 text-center text-slate-500">
              No items yet. Tap a product to add it.
            </p>
          ) : (
            <ul className="space-y-3">
              {cart.map((i) => (
                <li
                  key={i.product_id}
                  className="rounded-lg border border-slate-200 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-slate-900">
                      {i.product_name}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeItem(i.product_id)}
                      className="text-red-600 hover:underline"
                      aria-label={`Remove ${i.product_name}`}
                    >
                      ×
                    </button>
                  </div>
                  <div className="mt-2 flex items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => changeQty(i.product_id, -1)}
                        disabled={i.quantity <= 1}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-lg font-semibold text-slate-900">
                        {i.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => changeQty(i.product_id, 1)}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg font-semibold text-slate-700 hover:bg-slate-100"
                      >
                        +
                      </button>
                    </div>
                    <p className="text-lg font-semibold text-slate-900">
                      {formatPKR(i.quantity * i.unit_price)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200 p-4">
          <div className="flex items-center justify-between text-sm text-slate-700">
            <span>Subtotal</span>
            <span className="font-medium">{formatPKR(subtotal)}</span>
          </div>

          <div className="text-sm text-slate-700">
            <div className="flex items-center justify-between gap-2">
              <span>Discount</span>
              <div className="flex items-center gap-2">
                <div className="flex overflow-hidden rounded-lg border border-slate-300">
                  <button
                    type="button"
                    onClick={() => setDiscountType('amount')}
                    className={`px-2 py-1 text-xs ${
                      discountType === 'amount'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    Rs.
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`px-2 py-1 text-xs ${
                      discountType === 'percent'
                        ? 'bg-slate-900 text-white'
                        : 'bg-white text-slate-700 hover:bg-slate-100'
                    }`}
                  >
                    %
                  </button>
                </div>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={discountValue}
                  onChange={(e) => setDiscountValue(e.target.value)}
                  placeholder="0"
                  className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500"
                />
              </div>
            </div>
            {discountAmount > 0 && (
              <p className="mt-1 text-right font-medium text-slate-900">
                − {formatPKR(discountAmount)}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between text-sm text-slate-700">
            <span>Tax ({taxPercent}%)</span>
            <span className="font-medium">{formatPKR(taxAmount)}</span>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-3">
            <span className="text-base font-semibold text-slate-900">
              Total
            </span>
            <span className="text-2xl font-bold text-slate-900">
              {formatPKR(grandTotal)}
            </span>
          </div>

          <div>
            <p className="mb-1 text-sm text-slate-700">Payment</p>
            <div className="grid grid-cols-2 gap-2">
              {paymentMethods.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                    paymentMethod === m
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleCompleteSale()}
            disabled={cart.length === 0 || completing}
            className="w-full rounded-xl bg-slate-900 px-4 py-4 text-lg font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {completing ? 'Processing…' : `Complete Sale — ${formatPKR(grandTotal)}`}
          </button>
        </div>
      </div>
    </div>

    {receipt && (
      <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="max-h-[90vh] w-[340px] overflow-y-auto rounded-xl bg-white p-4 shadow-lg">
          <Receipt sale={receipt.sale} items={receipt.items} />
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex-1 rounded-lg bg-slate-900 px-4 py-3 text-sm font-medium text-white hover:bg-slate-800"
            >
              Print
            </button>
            <button
              type="button"
              onClick={startNewSale}
              className="flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100"
            >
              New Sale
            </button>
          </div>
        </div>
      </div>
    )}

    {receipt &&
      createPortal(
        <div className="print-only">
          <Receipt sale={receipt.sale} items={receipt.items} />
        </div>,
        document.body,
      )}
    </>
  )
}
