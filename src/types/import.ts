export type ImportProductRow = {
  name: string
  barcode?: string
  category?: string
  cost_price: number
  sale_price: number
  stock_qty: number
  low_stock_threshold: number
}

export type ImportError = {
  row: number
  reason: string
}

export type ImportPreview = {
  validRows: ImportProductRow[]
  errors: ImportError[]
}

export type ImportMode = 'skip' | 'update'

export type ImportResult = {
  inserted: number
  updated: number
  skipped: number
}

export type ExportResult = {
  ok: boolean
  canceled: boolean
  path?: string
}

export type SalesExportRange = {
  from?: string
  to?: string
  search?: string
}
