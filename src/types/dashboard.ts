export type LowStockProduct = {
  id: number
  name: string
  stock_qty: number
  low_stock_threshold: number | null
}

export type TopSellingItem = {
  product_name: string
  qty: number
}

export type DailySales = {
  date: string
  total: number
}

export type DashboardStats = {
  today_total: number
  today_transactions: number
  today_profit: number
  low_stock_products: LowStockProduct[]
  top_selling_today: TopSellingItem[]
  last_7_days_sales: DailySales[]
  total_udhaar: number
}
