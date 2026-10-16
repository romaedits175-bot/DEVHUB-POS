export type SaleItemInput = {
  product_id: number
  product_name: string
  quantity: number
  unit_price: number
}

export type SaleData = {
  items: SaleItemInput[]
  discount: number
  tax: number
  payment_method: string
}

export type Sale = {
  id: number
  invoice_number: string
  subtotal: number
  discount: number
  tax: number
  total: number
  payment_method: string
  created_at: string
}
