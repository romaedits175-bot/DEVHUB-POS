import type { Sale } from '../types/sale.ts'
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
  const date = sale.created_at ? new Date(sale.created_at) : new Date()
  const dateStr = date.toLocaleDateString('en-GB')
  const timeStr = date.toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  })

  return (
    <div className="w-[80mm] bg-white p-2 font-mono text-[12px] leading-snug text-black">
      <p className="text-center text-sm font-bold">Devhub Solutions POS</p>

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

      <div className="my-2 border-t border-dashed border-slate-400" />

      <p className="text-center">Thank you for your business</p>
    </div>
  )
}
