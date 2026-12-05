export type UserRole = 'admin' | 'cashier'

export type AuthUser = {
  id: number
  name: string
  role: UserRole
}

export type User = {
  id: number
  name: string
  pin: string
  role: UserRole
  last_login: string | null
  created_at: string
}

export type UserInput = {
  name: string
  pin?: string
  role?: UserRole
}

export type VerifyPinResult = {
  success: boolean
  user?: AuthUser
}

export type SyncStatus = {
  last_sync: string | null
  auto_sync: boolean
  configured: boolean
}

export type SyncResult = {
  success: boolean
  synced?: number
  pushed?: number
  pulled?: Record<string, number>
  timestamp?: string
  error?: string
}

export type ReceiptDetail = {
  sale: {
    id: number
    invoice_number: string
    subtotal: number
    discount: number
    tax: number
    total: number
    payment_method: string
    created_at: string
    customer_id: number | null
    paid_amount: number | null
    due_amount: number | null
  }
  items: {
    id: number
    sale_id: number
    product_id: number | null
    product_name: string
    quantity: number
    unit_price: number
    line_total: number
  }[]
  customer: { name: string; phone: string | null; total_due: number } | null
  shop: { shop_name: string; shop_address: string; shop_phone: string }
}
