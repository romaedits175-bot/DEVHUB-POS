import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import type { Customer } from '../types/customer.ts'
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

type PaymentMethod = 'Cash' | 'Card' | 'EasyPaisa' | 'JazzCash' | 'Udhaar'

const paymentMethods: PaymentMethod[] = [
  'Cash',
  'Card',
  'EasyPaisa',
  'JazzCash',
  'Udhaar',
]

type POSProps = {
  onAddProduct: (barcode: string) => void
}

export default function POS({ onAddProduct }: POSProps) {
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
  const [customers, setCustomers] = useState<Customer[]>([])
  const [customerQuery, setCustomerQuery] = useState('')
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(
    null,
  )
  const [paidNow, setPaidNow] = useState('')
  const [showAddCustomer, setShowAddCustomer] = useState(false)
  const [newCustomerName, setNewCustomerName] = useState('')
  const [newCustomerPhone, setNewCustomerPhone] = useState('')
  const [addingCustomer, setAddingCustomer] = useState(false)
  const [scanError, setScanError] = useState<string | null>(null)
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null)
  const [lastScanned, setLastScanned] = useState<string | null>(null)
  const lastScannedTimer = useRef<number | null>(null)
  const audioCtx = useRef<AudioContext | null>(null)
  const scanBuffer = useRef('')
  const scanLastKey = useRef(0)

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
      const [rows, settings, custRows] = await Promise.all([
        api.getProducts(),
        api.getSettings(),
        api.getCustomers(),
      ])
      setProducts(rows)
      setTaxPercent(Number(settings.tax_percent) || 0)
      setCustomers(custRows)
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

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === selectedCustomerId) ?? null,
    [customers, selectedCustomerId],
  )

  const customerMatches = useMemo(() => {
    const q = customerQuery.trim().toLowerCase()
    const list = q
      ? customers.filter(
          (c) =>
            c.name.toLowerCase().includes(q) ||
            (c.phone ?? '').toLowerCase().includes(q),
        )
      : customers
    return list.slice(0, 8)
  }, [customers, customerQuery])

  const paidNowAmount = useMemo(() => {
    const raw = Number(paidNow) || 0
    return Math.max(0, Math.min(raw, grandTotal))
  }, [paidNow, grandTotal])

  const udhaarRemaining = grandTotal - paidNowAmount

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

  const showLastScanned = useCallback((name: string) => {
    setLastScanned(name)
    if (lastScannedTimer.current != null) {
      window.clearTimeout(lastScannedTimer.current)
    }
    lastScannedTimer.current = window.setTimeout(() => setLastScanned(null), 2000)
  }, [])

  const handleScannedCode = useCallback(
    (raw: string) => {
      const code = raw.trim()
      if (!code) return

      const product = products.find(
        (p) => p.barcode != null && p.barcode.trim() === code,
      )
      if (!product) {
        playBeep(220)
        setScanError(`Barcode not found: ${code}`)
        setNotFoundCode(code)
        return
      }

      const stock = product.stock_qty
      const cartQty =
        cart.find((i) => i.product_id === product.id)?.quantity ?? 0
      if (
        (stock != null && stock <= 0) ||
        (stock != null && cartQty >= stock)
      ) {
        playBeep(220)
        setScanError('Out of stock')
        setNotFoundCode(null)
        return
      }

      setCart((prev) => {
        const existing = prev.find((i) => i.product_id === product.id)
        if (existing) {
          return prev.map((i) =>
            i.product_id === product.id
              ? { ...i, quantity: i.quantity + 1 }
              : i,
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
      playBeep(880)
      setScanError(null)
      setNotFoundCode(null)
      showLastScanned(product.name)
    },
    [products, cart, playBeep, showLastScanned],
  )

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null
      const tag = target?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.ctrlKey || e.metaKey || e.altKey) return

      if (e.key.length === 1) {
        const now = Date.now()
        if (now - scanLastKey.current < 50) {
          scanBuffer.current += e.key
        } else {
          scanBuffer.current = e.key
        }
        scanLastKey.current = now
        return
      }

      if (e.key === 'Enter') {
        const code = scanBuffer.current
        scanBuffer.current = ''
        if (!code) return
        if (Date.now() - scanLastKey.current > 200) {
          scanLastKey.current = 0
          return
        }
        scanLastKey.current = 0
        handleScannedCode(code)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [handleScannedCode])

  useEffect(() => {
    return () => {
      if (lastScannedTimer.current != null) {
        window.clearTimeout(lastScannedTimer.current)
      }
    }
  }, [])

  function handleSearchKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key !== 'Enter') return
    const q = query.trim()
    if (!q) return
    const byBarcode = products.find(
      (p) => p.barcode && p.barcode.trim() === q,
    )
    if (byBarcode) {
      handleScannedCode(q)
      setQuery('')
      return
    }
    if (filtered.length === 1) {
      addToCart(filtered[0])
      setQuery('')
      return
    }
    handleScannedCode(q)
    setQuery('')
  }

  async function handleAddCustomer(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return
    const name = newCustomerName.trim()
    if (!name) return

    setAddingCustomer(true)
    try {
      const c = await api.addCustomer({
        name,
        phone: newCustomerPhone.trim() || undefined,
      })
      setCustomers((prev) => [...prev, c])
      setSelectedCustomerId(c.id)
      setNewCustomerName('')
      setNewCustomerPhone('')
      setShowAddCustomer(false)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add customer')
    } finally {
      setAddingCustomer(false)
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
        customer_id: paymentMethod === 'Udhaar' ? selectedCustomerId : undefined,
        paid_amount: paymentMethod === 'Udhaar' ? paidNowAmount : undefined,
      })
      setReceipt({ sale, items: cart })
      setCart([])
      setDiscountValue('')
      setDiscountType('amount')
      setPaymentMethod('Cash')
      setSelectedCustomerId(null)
      setCustomerQuery('')
      setPaidNow('')
      setShowAddCustomer(false)
      setNewCustomerName('')
      setNewCustomerPhone('')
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
      <div className="flex h-screen bg-slate-50 dark:bg-zinc-950">
      {/* Left: product picker */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="border-b border-slate-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-900">
          <input
            autoFocus
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleSearchKeyDown}
            placeholder="Search name or scan barcode…"
            className="w-full rounded-lg border border-slate-300 px-4 py-3 text-lg focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
          />
        </div>

        {scanError && (
          <div className="mx-3 mt-3 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
            <span>{scanError}</span>
            {notFoundCode && (
              <button
                type="button"
                onClick={() => onAddProduct(notFoundCode)}
                className="shrink-0 rounded-lg bg-red-600 px-3 py-1 text-xs font-medium text-white hover:bg-red-700"
              >
                Add product
              </button>
            )}
          </div>
        )}

        {error && (
          <p className="mx-3 mt-3 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
            {error}
          </p>
        )}

        <div className="flex-1 overflow-y-auto p-3">
          {loading ? (
            <p className="text-slate-600 dark:text-zinc-400">Loading…</p>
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
                        ? 'border-slate-200 bg-slate-100 opacity-50 dark:border-zinc-800 dark:bg-zinc-900'
                        : 'border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900'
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
                      <p className="truncate font-medium text-slate-900 dark:text-zinc-100">
                        {p.name}
                      </p>
                      <p className="mt-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
                        {formatPKR(Number(p.sale_price) || 0)}
                      </p>
                      <p
                        className={`mt-1 text-xs ${out ? 'text-red-600 dark:text-red-400' : 'text-slate-500 dark:text-zinc-400'}`}
                      >
                        {out ? 'Out of stock' : `Stock: ${p.stock_qty}`}
                      </p>
                    </button>

                    {cartQty > 0 && (
                      <div className="mt-2 flex items-center justify-between rounded-lg border border-slate-200 p-1 dark:border-zinc-800">
                        <button
                          type="button"
                          onClick={() => changeQty(p.id, -1)}
                          disabled={cartQty <= 1}
                          className="h-9 w-9 rounded-lg text-lg font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800"
                          aria-label={`Decrease ${p.name}`}
                        >
                          −
                        </button>
                        <span className="font-semibold text-slate-900 dark:text-zinc-100">
                          {cartQty}
                        </span>
                        <button
                          type="button"
                          onClick={() => changeQty(p.id, 1)}
                          disabled={p.stock_qty != null && cartQty >= p.stock_qty}
                          className="h-9 w-9 rounded-lg text-lg font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:text-zinc-400 dark:hover:bg-zinc-800"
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
                <p className="col-span-full py-8 text-center text-slate-500 dark:text-zinc-400">
                  No products match your search.
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Right: cart */}
      <div className="flex w-96 shrink-0 flex-col border-l border-slate-200 bg-white dark:border-zinc-800 dark:bg-zinc-900">
        <div className="flex items-center justify-between border-b border-slate-200 p-4 dark:border-zinc-800">
          <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">Cart</h2>
          <button
            type="button"
            onClick={() => setCart([])}
            disabled={cart.length === 0}
            className="text-sm text-red-600 hover:underline disabled:opacity-50 dark:text-red-400"
          >
            Clear
          </button>
        </div>

        {lastScanned && (
          <p className="border-b border-slate-200 bg-emerald-50 px-4 py-1.5 text-sm font-medium text-emerald-700 dark:border-zinc-800 dark:bg-emerald-900/30 dark:text-emerald-300">
            Last scanned: {lastScanned}
          </p>
        )}

        <div className="flex-1 overflow-y-auto p-4">
          {cart.length === 0 ? (
            <p className="py-8 text-center text-slate-500 dark:text-zinc-400">
              No items yet. Tap a product to add it.
            </p>
          ) : (
            <ul className="space-y-3">
              {cart.map((i) => (
                <li
                  key={i.product_id}
                  className="rounded-lg border border-slate-200 p-3 dark:border-zinc-800"
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="font-medium text-slate-900 dark:text-zinc-100">
                      {i.product_name}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeItem(i.product_id)}
                      className="text-red-600 hover:underline dark:text-red-400"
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
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                      >
                        −
                      </button>
                      <span className="w-8 text-center text-lg font-semibold text-slate-900 dark:text-zinc-100">
                        {i.quantity}
                      </span>
                      <button
                        type="button"
                        onClick={() => changeQty(i.product_id, 1)}
                        className="h-9 w-9 rounded-lg border border-slate-300 text-lg font-semibold text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                      >
                        +
                      </button>
                    </div>
                    <p className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                      {formatPKR(i.quantity * i.unit_price)}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="space-y-3 border-t border-slate-200 p-4 dark:border-zinc-800">
          <div className="flex items-center justify-between text-sm text-slate-700 dark:text-zinc-400">
            <span>Subtotal</span>
            <span className="font-medium">{formatPKR(subtotal)}</span>
          </div>

          <div className="text-sm text-slate-700 dark:text-zinc-400">
            <div className="flex items-center justify-between gap-2">
              <span>Discount</span>
              <div className="flex items-center gap-2">
                <div className="flex overflow-hidden rounded-lg border border-slate-300 dark:border-zinc-700">
                  <button
                    type="button"
                    onClick={() => setDiscountType('amount')}
                    className={`px-2 py-1 text-xs ${
                      discountType === 'amount'
                        ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-white text-slate-700 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
                    }`}
                  >
                    Rs.
                  </button>
                  <button
                    type="button"
                    onClick={() => setDiscountType('percent')}
                    className={`px-2 py-1 text-xs ${
                      discountType === 'percent'
                        ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                        : 'bg-white text-slate-700 hover:bg-slate-100 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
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
                  className="w-24 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                />
              </div>
            </div>
            {discountAmount > 0 && (
              <p className="mt-1 text-right font-medium text-slate-900 dark:text-zinc-100">
                − {formatPKR(discountAmount)}
              </p>
            )}
          </div>

          <div className="flex items-center justify-between text-sm text-slate-700 dark:text-zinc-400">
            <span>Tax ({taxPercent}%)</span>
            <span className="font-medium">{formatPKR(taxAmount)}</span>
          </div>

          <div className="flex items-center justify-between border-t border-slate-200 pt-3 dark:border-zinc-800">
            <span className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              Total
            </span>
            <span className="text-2xl font-bold text-slate-900 dark:text-zinc-100">
              {formatPKR(grandTotal)}
            </span>
          </div>

          <div>
            <p className="mb-1 text-sm text-slate-700 dark:text-zinc-400">Payment</p>
            <div className="grid grid-cols-2 gap-2">
              {paymentMethods.map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => setPaymentMethod(m)}
                  className={`rounded-lg border px-3 py-2 text-sm font-medium ${
                    paymentMethod === m
                      ? 'border-slate-900 bg-slate-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900'
                      : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-400 dark:hover:bg-zinc-800'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>

          {paymentMethod === 'Udhaar' && (
            <div className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm dark:border-zinc-800">
              <p className="font-medium text-slate-700 dark:text-zinc-400">Customer</p>

              {selectedCustomer ? (
                <div className="flex items-center justify-between rounded-lg bg-slate-100 px-3 py-2 dark:bg-zinc-800">
                  <span className="font-medium text-slate-900 dark:text-zinc-100">
                    {selectedCustomer.name}
                    {selectedCustomer.phone
                      ? ` · ${selectedCustomer.phone}`
                      : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => setSelectedCustomerId(null)}
                    className="text-red-600 hover:underline dark:text-red-400"
                  >
                    Change
                  </button>
                </div>
              ) : (
                <>
                  <input
                    value={customerQuery}
                    onChange={(e) => setCustomerQuery(e.target.value)}
                    placeholder="Search customer name or phone…"
                    className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                  />
                  {customerMatches.length > 0 && (
                    <ul className="max-h-40 overflow-y-auto rounded-lg border border-slate-200 dark:border-zinc-800">
                      {customerMatches.map((c) => (
                        <li key={c.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomerId(c.id)
                              setCustomerQuery('')
                            }}
                            className="flex w-full items-center justify-between px-3 py-2 text-left hover:bg-slate-100 dark:hover:bg-zinc-800"
                          >
                            <span className="font-medium text-slate-900 dark:text-zinc-100">
                              {c.name}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-zinc-400">
                              {c.phone ?? ''}
                              {c.total_due > 0
                                ? ` · Due ${formatPKR(c.total_due)}`
                                : ''}
                            </span>
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {!showAddCustomer ? (
                    <button
                      type="button"
                      onClick={() => setShowAddCustomer(true)}
                      className="text-sm text-slate-700 underline hover:text-slate-900 dark:text-zinc-400 dark:hover:text-zinc-100"
                    >
                      + Add new customer
                    </button>
                  ) : (
                    <form
                      onSubmit={(e) => void handleAddCustomer(e)}
                      className="space-y-2"
                    >
                      <input
                        value={newCustomerName}
                        onChange={(e) => setNewCustomerName(e.target.value)}
                        placeholder="Customer name"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                      />
                      <input
                        value={newCustomerPhone}
                        onChange={(e) => setNewCustomerPhone(e.target.value)}
                        placeholder="Phone (optional)"
                        className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                      />
                      <div className="flex gap-2">
                        <button
                          type="submit"
                          disabled={addingCustomer}
                          className="flex-1 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                        >
                          {addingCustomer ? 'Adding…' : 'Save Customer'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowAddCustomer(false)}
                          className="rounded-lg border border-slate-300 px-3 py-2 text-sm text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                        >
                          Cancel
                        </button>
                      </div>
                    </form>
                  )}
                </>
              )}

              <div className="flex items-center justify-between gap-2 pt-1">
                <span className="text-slate-700 dark:text-zinc-400">Paid now</span>
                <input
                  type="number"
                  min="0"
                  step="0.01"
                  value={paidNow}
                  onChange={(e) => setPaidNow(e.target.value)}
                  placeholder="0"
                  className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-right text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500"
                />
              </div>

              <div className="flex items-center justify-between border-t border-slate-200 pt-1 font-medium text-slate-900 dark:border-zinc-800 dark:text-zinc-100">
                <span>Udhaar remaining</span>
                <span>{formatPKR(udhaarRemaining)}</span>
              </div>
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleCompleteSale()}
            disabled={
              cart.length === 0 ||
              completing ||
              (paymentMethod === 'Udhaar' && !selectedCustomerId)
            }
            className="w-full rounded-xl bg-slate-900 px-4 py-4 text-lg font-semibold text-white hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            {completing ? 'Processing…' : `Complete Sale — ${formatPKR(grandTotal)}`}
          </button>
        </div>
      </div>
    </div>

    {receipt && (
      <div className="no-print fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
        <div className="max-h-[90vh] w-[340px] overflow-y-auto rounded-xl bg-white p-4 shadow-lg dark:bg-zinc-900">
          <Receipt sale={receipt.sale} items={receipt.items} />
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
              onClick={startNewSale}
              className="flex-1 rounded-lg border border-slate-300 px-4 py-3 text-sm font-medium text-slate-700 hover:bg-slate-100 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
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
