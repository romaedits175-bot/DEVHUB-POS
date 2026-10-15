export type ProductInput = {
  name: string
  barcode?: string
  category?: string
  cost_price: number
  sale_price: number
  stock_qty: number
}

export type Product = ProductInput & {
  id: number
  low_stock_threshold?: number
}
