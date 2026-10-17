export type Settings = {
  id: number
  shop_name: string
  shop_address: string
  shop_phone: string
  tax_percent: number
  logo_path: string
  receipt_footer: string
}

export type SettingsInput = {
  shop_name: string
  shop_address: string
  shop_phone: string
  tax_percent: number
  logo_path: string
  receipt_footer: string
}
