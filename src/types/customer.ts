export type Customer = {
  id: number
  name: string
  phone: string | null
  total_due: number
}

export type CustomerInput = {
  name: string
  phone?: string
}

export type PaymentInput = {
  customer_id: number
  amount: number
  note?: string
}

export type LedgerSaleEntry = {
  id: number
  type: 'sale'
  invoice_number: string | null
  total: number
  paid: number
  due: number
  created_at: string
}

export type LedgerPaymentEntry = {
  id: number
  type: 'payment'
  amount: number
  note: string | null
  created_at: string
}

export type LedgerEntry = LedgerSaleEntry | LedgerPaymentEntry
