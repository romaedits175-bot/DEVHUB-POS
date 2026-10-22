export type Settings = {
  id: number
  shop_name: string
  shop_address: string
  shop_phone: string
  tax_percent: number
  logo_path: string
  receipt_footer: string
  supabase_url: string
  supabase_key: string
  auto_sync: number
  last_sync: string
}

export type SettingsInput = {
  shop_name: string
  shop_address: string
  shop_phone: string
  tax_percent: number
  logo_path: string
  receipt_footer: string
  supabase_url?: string
  supabase_key?: string
  auto_sync?: number
}
