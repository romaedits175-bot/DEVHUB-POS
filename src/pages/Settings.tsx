import { useCallback, useEffect, useRef, useState } from 'react'
import type { Settings, SettingsInput } from '../types/settings.ts'
import { getElectronApi } from '../lib/electronApi.ts'

function inputClass() {
  return 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500'
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [saving, setSaving] = useState(false)
  const [shopName, setShopName] = useState('')
  const [shopAddress, setShopAddress] = useState('')
  const [shopPhone, setShopPhone] = useState('')
  const [taxPercent, setTaxPercent] = useState('')
  const [receiptFooter, setReceiptFooter] = useState('')
  const [logo, setLogo] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const api = getElectronApi()
      if (!api) {
        setError(
          'Database API unavailable. Close the browser tab and run: npm run electron:dev',
        )
        return
      }
      const s: Settings = await api.getSettings()
      setShopName(s.shop_name ?? '')
      setShopAddress(s.shop_address ?? '')
      setShopPhone(s.shop_phone ?? '')
      setTaxPercent(String(s.tax_percent ?? ''))
      setReceiptFooter(s.receipt_footer ?? '')
      setLogo(s.logo_path ?? '')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (!success) return
    const t = setTimeout(() => setSuccess(false), 3000)
    return () => clearTimeout(t)
  }, [success])

  function handleFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const reader = new FileReader()
    reader.onload = () => {
      if (typeof reader.result === 'string') setLogo(reader.result)
    }
    reader.readAsDataURL(file)
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return

    setSaving(true)
    setError(null)
    setSuccess(false)
    try {
      const payload: SettingsInput = {
        shop_name: shopName.trim(),
        shop_address: shopAddress.trim(),
        shop_phone: shopPhone.trim(),
        tax_percent: Number(taxPercent) || 0,
        logo_path: logo,
        receipt_footer: receiptFooter,
      }
      await api.updateSettings(payload)
      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="min-h-screen bg-slate-50 p-6">
      <div className="mx-auto max-w-xl">
        <h1 className="mb-4 text-2xl font-semibold text-slate-900">Settings</h1>

        {error && (
          <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">
            {error}
          </p>
        )}
        {success && (
          <p className="mb-4 rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800">
            Settings saved.
          </p>
        )}

        {loading ? (
          <p className="text-slate-600">Loading…</p>
        ) : (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm"
          >
            <label className="mb-3 block text-sm text-slate-700">
              Shop Name
              <input
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-3 block text-sm text-slate-700">
              Address
              <input
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-3 block text-sm text-slate-700">
              Phone Number
              <input
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-3 block text-sm text-slate-700">
              Tax Percentage (%)
              <input
                type="number"
                min="0"
                step="0.01"
                value={taxPercent}
                onChange={(e) => setTaxPercent(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-6 block text-sm text-slate-700">
              Receipt Footer Text
              <textarea
                rows={2}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className={inputClass()}
              />
            </label>

            <div className="mb-6">
              <p className="text-sm text-slate-700">Logo</p>
              {logo ? (
                <div className="mt-1 flex items-center gap-3">
                  <img
                    src={logo}
                    alt="Logo preview"
                    className="h-20 w-20 rounded-lg border border-slate-200 object-contain"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setLogo('')
                      if (fileRef.current) fileRef.current.value = ''
                    }}
                    className="text-sm text-red-600 hover:underline"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <p className="mt-1 text-sm text-slate-500">No logo uploaded.</p>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleFile}
                className="mt-2 block text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-slate-800"
              />
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || !getElectronApi()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50"
              >
                {saving ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  )
}
