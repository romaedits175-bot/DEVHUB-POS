import { useEffect, useState } from 'react'
import type { Sale } from '../types/sale.ts'
import type { Settings } from '../types/settings.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { formatPKR } from '../lib/format.ts'

export type ReceiptItem = {
  product_name: string
  quantity: number
  unit_price: number
}

type ReceiptProps = {
  sale: Sale
  items: ReceiptItem[]
}

export default function Receipt({ sale, items }: ReceiptProps) {
  const [settings, setSettings] = useState<Settings | null>(null)

  useEffect(() => {
    const api = getElectronApi()
    if (!api) return
    void api
      .getSettings()
      .then(setSettings)
      .catch(() => {})
  }, [])

  const shopName = settings?.shop_name?.trim() || 'My Shop'
  const shopAddress = settings?.shop_address?.trim() || ''
  const shopPhone = settings?.shop_phone?.trim() || ''
  const footer = settings?.receipt_footer ?? 'Thank you for your business'

  const date = sale.created_at ? new Date(sale.created_at) : new Date()
  const dateStr = date.toLocaleDateString('en-GB')
  const timeStr = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })

  const buildWhatsAppText = () => {
    const lines: string[] = []
    lines.push(`*${shopName}*`)
    lines.push(`Invoice: ${sale.invoice_number}`)
    lines.push(`Date: ${dateStr} ${timeStr}`)
    lines.push('')
    for (const item of items) {
      lines.push(
        `${item.product_name}  ${item.quantity}x  ${formatPKR(
          item.unit_price,
        )}  ${formatPKR(item.quantity * item.unit_price)}`,
      )
    }
    lines.push('')
    lines.push('─────────────────')
    lines.push(`Subtotal:    ${formatPKR(sale.subtotal)}`)
    if (sale.discount > 0) lines.push(`Discount:    ${formatPKR(sale.discount)}`)
    if (sale.tax > 0) lines.push(`Tax:         ${formatPKR(sale.tax)}`)
    lines.push(`*Total:      ${formatPKR(sale.total)}*`)
    lines.push(`Payment:     ${sale.payment_method}`)
    if (sale.due_amount != null && sale.due_amount > 0) {
      if (sale.customer_name) lines.push(`Customer: ${sale.customer_name}`)
      lines.push(
        `Paid: ${formatPKR(sale.paid_amount ?? 0)}  Due: ${formatPKR(
          sale.due_amount,
        )}`,
      )
    }
    lines.push('─────────────────')
    lines.push('Thank you for your business!')
    return lines.join('\n')
  }

  const handleShare = () => {
    const url = `https://wa.me/?text=${encodeURIComponent(buildWhatsAppText())}`
    const api = getElectronApi()
    if (api) {
      void api.openExternal(url).catch(() => window.open(url, '_blank'))
    } else {
      window.open(url, '_blank')
    }
  }

  return (
    <>
      <div className="w-[80mm] bg-white p-2 font-mono text-[12px] leading-snug text-black">
      <p className="text-center text-sm font-bold">{shopName}</p>
      {shopAddress && <p className="text-center">{shopAddress}</p>}
      {shopPhone && <p className="text-center">{shopPhone}</p>}

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="flex justify-between">
        <span>Invoice</span>
        <span>{sale.invoice_number}</span>
      </div>
      <div className="flex justify-between">
        <span>Date</span>
        <span>{dateStr}</span>
      </div>
      <div className="flex justify-between">
        <span>Time</span>
        <span>{timeStr}</span>
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="flex justify-between font-semibold">
        <span>Item</span>
        <span>Total</span>
      </div>
      {items.map((item, idx) => (
        <div key={idx} className="mt-1">
          <p className="break-words">{item.product_name}</p>
          <div className="flex justify-between text-slate-700">
            <span>
              {item.quantity} x {formatPKR(item.unit_price)}
            </span>
            <span>{formatPKR(item.quantity * item.unit_price)}</span>
          </div>
        </div>
      ))}

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="flex justify-between">
        <span>Subtotal</span>
        <span>{formatPKR(sale.subtotal)}</span>
      </div>
      <div className="flex justify-between">
        <span>Discount</span>
        <span>-{formatPKR(sale.discount)}</span>
      </div>
      <div className="flex justify-between">
        <span>Tax</span>
        <span>{formatPKR(sale.tax)}</span>
      </div>
      <div className="mt-1 flex justify-between text-[14px] font-bold">
        <span>Total</span>
        <span>{formatPKR(sale.total)}</span>
      </div>

      <div className="my-2 border-t border-dashed border-slate-400" />

      <div className="flex justify-between">
        <span>Payment</span>
        <span>{sale.payment_method}</span>
      </div>

      {sale.due_amount != null && sale.due_amount > 0 && (
        <>
          <div className="my-2 border-t border-dashed border-slate-400" />
          <div className="flex justify-between">
            <span>Customer</span>
            <span>{sale.customer_name ?? '—'}</span>
          </div>
          <div className="flex justify-between">
            <span>Paid</span>
            <span>{formatPKR(sale.paid_amount ?? 0)}</span>
          </div>
          <div className="flex justify-between">
            <span>Due</span>
            <span>{formatPKR(sale.due_amount)}</span>
          </div>
          {sale.customer_total_due != null && (
            <div className="flex justify-between">
              <span>Balance</span>
              <span>{formatPKR(sale.customer_total_due)}</span>
            </div>
          )}
        </>
      )}

      <div className="my-2 border-t border-dashed border-slate-400" />

      {footer && <p className="text-center">{footer}</p>}
      </div>

      <button
        type="button"
        onClick={handleShare}
        className="no-print mt-3 flex w-[80mm] items-center justify-center gap-2 rounded-md bg-[#25D366] px-4 py-2 text-sm font-semibold text-white hover:bg-[#1fb457]"
      >
        <span aria-hidden="true">💬</span>
        Share via WhatsApp
      </button>
    </>
  )
}
