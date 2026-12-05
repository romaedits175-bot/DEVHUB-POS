import { useCallback, useEffect, useRef, useState } from 'react'
import type { Settings, SettingsInput } from '../types/settings.ts'
import type { User } from '../types/user.ts'
import { getElectronApi } from '../lib/electronApi.ts'
import { useAuth } from '../contexts/AuthContext.tsx'

type TabId = 'general' | 'advanced' | 'staff'

function inputClass() {
  return 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500'
}

function formatDateTime(value: string | null): string {
  if (!value) return '—'
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('en-GB')
}

function cardClass() {
  return 'rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-zinc-800 dark:bg-zinc-900'
}

function formatPulled(p: Record<string, number> | undefined): string {
  if (!p) return ''
  const parts = Object.entries(p)
    .filter(([, n]) => n > 0)
    .map(([k, n]) => `${n} ${k.replace(/_/g, ' ')}`)
  return parts.length ? parts.join(', ') : 'nothing new'
}

export default function SettingsPage() {
  const { currentUser } = useAuth()
  const isAdmin = currentUser?.role === 'admin'

  const [tab, setTab] = useState<TabId>('general')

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

  const [syncUrl, setSyncUrl] = useState('')
  const [syncKey, setSyncKey] = useState('')
  const [autoSync, setAutoSync] = useState(false)
  const [lastSync, setLastSync] = useState<string | null>(null)
  const [syncStatus, setSyncStatus] = useState<'never' | 'synced' | 'error'>(
    'never',
  )
  const [syncing, setSyncing] = useState(false)
  const [pulling, setPulling] = useState(false)
  const [advMsg, setAdvMsg] = useState<string | null>(null)
  const [advErr, setAdvErr] = useState<string | null>(null)

  const [users, setUsers] = useState<User[]>([])
  const [staffMsg, setStaffMsg] = useState<string | null>(null)
  const [staffErr, setStaffErr] = useState<string | null>(null)
  const [newUserName, setNewUserName] = useState('')
  const [newUserPin, setNewUserPin] = useState('')
  const [newUserRole, setNewUserRole] = useState<'cashier' | 'admin'>(
    'cashier',
  )
  const [addingUser, setAddingUser] = useState(false)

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
      setSyncUrl(s.supabase_url ?? '')
      setSyncKey(s.supabase_key ?? '')
      setAutoSync(Number(s.auto_sync) === 1)
      setLastSync(s.last_sync || null)
      setSyncStatus(s.last_sync ? 'synced' : 'never')
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to load settings')
    } finally {
      setLoading(false)
    }
  }, [])

  const loadUsers = useCallback(async () => {
    const api = getElectronApi()
    if (!api || !isAdmin) return
    try {
      setUsers(await api.getUsers())
    } catch (e) {
      setStaffErr(e instanceof Error ? e.message : 'Failed to load users')
    }
  }, [isAdmin])

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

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

  function buildPayload(): SettingsInput {
    return {
      shop_name: shopName.trim(),
      shop_address: shopAddress.trim(),
      shop_phone: shopPhone.trim(),
      tax_percent: Number(taxPercent) || 0,
      logo_path: logo,
      receipt_footer: receiptFooter,
      supabase_url: syncUrl.trim(),
      supabase_key: syncKey.trim(),
      auto_sync: autoSync ? 1 : 0,
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return
    setSaving(true)
    setError(null)
    setSuccess(false)
    try {
      await api.updateSettings(buildPayload())
      setSuccess(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  async function handleSaveAdvanced() {
    const api = getElectronApi()
    if (!api) return
    setSaving(true)
    setAdvMsg(null)
    setAdvErr(null)
    try {
      await api.updateSettings(buildPayload())
      setAdvMsg('Advanced settings saved.')
    } catch (err) {
      setAdvErr(err instanceof Error ? err.message : 'Save failed')
    } finally {
      setSaving(false)
    }
  }

  async function refreshSyncStatus() {
    const api = getElectronApi()
    if (!api) return
    const status = await api.getSyncStatus()
    setLastSync(status.last_sync)
  }

  async function handleSyncNow() {
    const api = getElectronApi()
    if (!api) return
    setSyncing(true)
    setAdvMsg(null)
    setAdvErr(null)
    try {
      const result = await api.triggerSync()
      if (result.success) {
        const pushedStr =
          typeof result.pushed === 'number' ? `${result.pushed} pushed` : ''
        const pulledStr = formatPulled(result.pulled)
        const parts = [pushedStr, pulledStr && `pulled ${pulledStr}`].filter(
          Boolean,
        )
        setAdvMsg(`Sync complete${parts.length ? ` — ${parts.join(', ')}` : ''}.`)
        setSyncStatus('synced')
        await refreshSyncStatus()
      } else {
        setAdvErr(result.error || 'Sync failed')
        setSyncStatus('error')
      }
    } catch (err) {
      setAdvErr(err instanceof Error ? err.message : 'Sync failed')
      setSyncStatus('error')
    } finally {
      setSyncing(false)
    }
  }

  async function handlePullNow() {
    const api = getElectronApi()
    if (!api) return
    setPulling(true)
    setAdvMsg(null)
    setAdvErr(null)
    try {
      const result = await api.pullSync()
      if (result.success) {
        setAdvMsg(`Pulled from cloud — ${formatPulled(result.pulled)}.`)
        setSyncStatus('synced')
      } else {
        setAdvErr(result.error || 'Pull failed')
        setSyncStatus('error')
      }
    } catch (err) {
      setAdvErr(err instanceof Error ? err.message : 'Pull failed')
      setSyncStatus('error')
    } finally {
      setPulling(false)
    }
  }

  async function handleAddUser(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return
    const name = newUserName.trim()
    const pin = newUserPin.trim()
    if (!name || !pin) {
      setStaffErr('Name and PIN are required.')
      return
    }
    setAddingUser(true)
    setStaffMsg(null)
    setStaffErr(null)
    try {
      await api.addUser({ name, pin, role: newUserRole })
      setNewUserName('')
      setNewUserPin('')
      setNewUserRole('cashier')
      setStaffMsg('User added.')
      await loadUsers()
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to add user')
    } finally {
      setAddingUser(false)
    }
  }

  async function handleResetPin(user: User) {
    const api = getElectronApi()
    if (!api) return
    const newPin = window.prompt(`Enter new 4-digit PIN for ${user.name}`)
    if (!newPin) return
    setStaffMsg(null)
    setStaffErr(null)
    try {
      await api.resetPin({ id: user.id, newPin })
      setStaffMsg(`PIN reset for ${user.name}.`)
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to reset PIN')
    }
  }

  async function handleDeleteUser(user: User) {
    const api = getElectronApi()
    if (!api) return
    if (!confirm(`Delete user "${user.name}"?`)) return
    setStaffMsg(null)
    setStaffErr(null)
    try {
      await api.deleteUser(user.id)
      setStaffMsg('User deleted.')
      await loadUsers()
    } catch (err) {
      setStaffErr(err instanceof Error ? err.message : 'Failed to delete user')
    }
  }

  const tabs: { id: TabId; label: string; adminOnly?: boolean }[] = [
    { id: 'general', label: 'General' },
    { id: 'advanced', label: 'Advanced', adminOnly: true },
    { id: 'staff', label: 'Staff', adminOnly: true },
  ]
  const visibleTabs = tabs.filter((t) => !t.adminOnly || isAdmin)
  const activeTab: TabId = visibleTabs.some((t) => t.id === tab)
    ? tab
    : 'general'

  return (
    <div className="min-h-screen bg-slate-50 p-6 dark:bg-zinc-950">
      <div className="mx-auto max-w-2xl space-y-6">
        <h1 className="text-2xl font-semibold text-slate-900 dark:text-zinc-100">
          Settings
        </h1>

        <div className="flex gap-1 rounded-lg border border-slate-200 bg-white p-1 text-sm dark:border-zinc-800 dark:bg-zinc-900">
          {visibleTabs.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`flex-1 rounded-md px-3 py-1.5 font-medium transition ${
                activeTab === t.id
                  ? 'bg-slate-900 text-white dark:bg-zinc-100 dark:text-zinc-900'
                  : 'text-slate-700 hover:bg-slate-100 dark:text-zinc-400 dark:hover:bg-zinc-800'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {error && (
          <p className="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
            {error}
          </p>
        )}
        {success && (
          <p className="rounded-lg border border-green-200 bg-green-50 px-4 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200">
            Settings saved.
          </p>
        )}

        {loading ? (
          <p className="text-slate-600 dark:text-zinc-400">Loading…</p>
        ) : activeTab === 'general' ? (
          <form
            onSubmit={(e) => void handleSubmit(e)}
            className={cardClass()}
          >
            <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
              Shop Name
              <input
                value={shopName}
                onChange={(e) => setShopName(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
              Address
              <input
                value={shopAddress}
                onChange={(e) => setShopAddress(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
              Phone Number
              <input
                value={shopPhone}
                onChange={(e) => setShopPhone(e.target.value)}
                className={inputClass()}
              />
            </label>
            <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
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
            <label className="mb-6 block text-sm text-slate-700 dark:text-zinc-400">
              Receipt Footer Text
              <textarea
                rows={2}
                value={receiptFooter}
                onChange={(e) => setReceiptFooter(e.target.value)}
                className={inputClass()}
              />
            </label>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={saving || !getElectronApi()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {saving ? 'Saving…' : 'Save Settings'}
              </button>
            </div>
          </form>
        ) : activeTab === 'advanced' && isAdmin ? (
          <div className="space-y-6">
            {advErr && (
              <p className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
                {advErr}
              </p>
            )}
            {advMsg && (
              <p className="rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200">
                {advMsg}
              </p>
            )}

            <section className={cardClass()}>
              <h2 className="mb-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
                App Logo
              </h2>
              <p className="mb-4 text-sm text-slate-500 dark:text-zinc-400">
                Shown on receipts and reports. PNG or JPG recommended, square.
              </p>
              {logo ? (
                <div className="mb-3 flex items-center gap-3">
                  <img
                    src={logo}
                    alt="Logo preview"
                    className="h-20 w-20 rounded-lg border border-slate-200 object-contain dark:border-zinc-800"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      setLogo('')
                      if (fileRef.current) fileRef.current.value = ''
                    }}
                    className="text-sm text-red-600 hover:underline dark:text-red-400"
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <p className="mb-3 text-sm text-slate-500 dark:text-zinc-400">
                  No logo uploaded.
                </p>
              )}
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                onChange={handleFile}
                className="block text-sm text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-slate-900 file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-white hover:file:bg-slate-800 dark:text-zinc-400 dark:file:bg-zinc-100 dark:file:text-zinc-900 dark:hover:file:bg-zinc-200"
              />
            </section>

            <section className={cardClass()}>
              <h2 className="mb-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
                Cloud Sync (Supabase)
              </h2>
              <p className="mb-4 text-sm text-slate-500 dark:text-zinc-400">
                Get these values from supabase.com → Your Project → Settings → API
              </p>

              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Supabase URL
                <input
                  value={syncUrl}
                  onChange={(e) => setSyncUrl(e.target.value)}
                  placeholder="https://xxxx.supabase.co"
                  className={inputClass()}
                />
              </label>
              <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
                Supabase Anon Key
                <input
                  type="password"
                  value={syncKey}
                  onChange={(e) => setSyncKey(e.target.value)}
                  placeholder="eyJhbGciOi…"
                  className={inputClass()}
                />
              </label>
              <label className="mb-4 flex items-center gap-2 text-sm text-slate-700 dark:text-zinc-300">
                <input
                  type="checkbox"
                  checked={autoSync}
                  onChange={(e) => setAutoSync(e.target.checked)}
                  className="h-4 w-4"
                />
                Auto-sync every 5 minutes (push + pull)
              </label>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleSaveAdvanced()}
                  disabled={saving || !getElectronApi()}
                  className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  {saving ? 'Saving…' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleSyncNow()}
                  disabled={syncing || pulling || !getElectronApi()}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                >
                  {syncing ? 'Syncing…' : 'Sync Now (push + pull)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handlePullNow()}
                  disabled={syncing || pulling || !getElectronApi()}
                  className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                >
                  {pulling ? 'Pulling…' : 'Pull from Cloud'}
                </button>
              </div>

              <div className="mt-4 flex items-center gap-2 text-sm text-slate-600 dark:text-zinc-400">
                <span
                  className={`h-2.5 w-2.5 rounded-full ${
                    syncStatus === 'synced'
                      ? 'bg-emerald-500'
                      : syncStatus === 'error'
                        ? 'bg-red-500'
                        : 'bg-zinc-400'
                  }`}
                />
                <span>
                  {syncStatus === 'synced'
                    ? 'Last synced: ' + formatDateTime(lastSync)
                    : syncStatus === 'error'
                      ? 'Sync error — see message above'
                      : 'Never synced'}
                </span>
              </div>
            </section>
          </div>
        ) : activeTab === 'staff' && isAdmin ? (
          <section className={cardClass()}>
            <h2 className="mb-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
              Staff Management
            </h2>
            <p className="mb-4 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/30 dark:text-amber-200">
              Default admin PIN is 1234 — use the "Change PIN" button in the
              sidebar to change it immediately.
            </p>

            {staffErr && (
              <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
                {staffErr}
              </p>
            )}
            {staffMsg && (
              <p className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200">
                {staffMsg}
              </p>
            )}

            <div className="mb-4 overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-100 text-slate-700 dark:border-zinc-800 dark:bg-zinc-800 dark:text-zinc-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Name</th>
                    <th className="px-3 py-2 font-medium">Role</th>
                    <th className="px-3 py-2 font-medium">Last login</th>
                    <th className="px-3 py-2 text-right font-medium">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {users.map((u) => (
                    <tr
                      key={u.id}
                      className="border-b border-slate-100 last:border-0 dark:border-zinc-800"
                    >
                      <td className="px-3 py-2 font-medium text-slate-900 dark:text-zinc-100">
                        {u.name}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-zinc-400">
                        {u.role}
                      </td>
                      <td className="px-3 py-2 text-slate-600 dark:text-zinc-400">
                        {formatDateTime(u.last_login)}
                      </td>
                      <td className="space-x-2 px-3 py-2 text-right">
                        <button
                          type="button"
                          onClick={() => void handleResetPin(u)}
                          className="text-slate-700 hover:underline dark:text-zinc-400"
                        >
                          Reset PIN
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteUser(u)}
                          className="text-red-600 hover:underline dark:text-red-400"
                        >
                          Delete
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <form
              onSubmit={(e) => void handleAddUser(e)}
              className="flex flex-wrap items-end gap-2"
            >
              <label className="flex-1 text-sm text-slate-700 dark:text-zinc-400">
                Name
                <input
                  value={newUserName}
                  onChange={(e) => setNewUserName(e.target.value)}
                  className={inputClass()}
                />
              </label>
              <label className="w-28 text-sm text-slate-700 dark:text-zinc-400">
                PIN (4 digits)
                <input
                  type="password"
                  inputMode="numeric"
                  maxLength={4}
                  value={newUserPin}
                  onChange={(e) =>
                    setNewUserPin(e.target.value.replace(/\D/g, ''))
                  }
                  className={inputClass()}
                />
              </label>
              <label className="text-sm text-slate-700 dark:text-zinc-400">
                Role
                <select
                  value={newUserRole}
                  onChange={(e) =>
                    setNewUserRole(e.target.value as 'cashier' | 'admin')
                  }
                  className={inputClass()}
                >
                  <option value="cashier">cashier</option>
                  <option value="admin">admin</option>
                </select>
              </label>
              <button
                type="submit"
                disabled={addingUser || !getElectronApi()}
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
              >
                {addingUser ? 'Adding…' : 'Add User'}
              </button>
            </form>
          </section>
        ) : null}
      </div>
    </div>
  )
}
