import { useState } from 'react'
import { getElectronApi } from '../lib/electronApi.ts'

type Props = {
  userId: number
  onClose: () => void
}

function inputClass() {
  return 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-center text-lg tracking-[0.5em] focus:border-slate-500 focus:outline-none focus:ring-1 focus:ring-slate-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100 dark:focus:border-zinc-500 dark:focus:ring-zinc-500'
}

export default function ChangePinModal({ userId, onClose }: Props) {
  const [oldPin, setOldPin] = useState('')
  const [newPin, setNewPin] = useState('')
  const [confirmPin, setConfirmPin] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [success, setSuccess] = useState(false)
  const [saving, setSaving] = useState(false)

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault()
    const api = getElectronApi()
    if (!api) return
    setError(null)
    if (!/^\d{4}$/.test(oldPin)) {
      setError('Current PIN must be 4 digits.')
      return
    }
    if (!/^\d{4}$/.test(newPin)) {
      setError('New PIN must be 4 digits.')
      return
    }
    if (newPin !== confirmPin) {
      setError('New PINs do not match.')
      return
    }
    setSaving(true)
    try {
      await api.changePin({ id: userId, oldPin, newPin })
      setSuccess(true)
      setTimeout(onClose, 900)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to change PIN')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-xl dark:border-zinc-800 dark:bg-zinc-900"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 className="mb-1 text-lg font-semibold text-slate-900 dark:text-zinc-100">
          Change PIN
        </h2>
        <p className="mb-4 text-sm text-slate-500 dark:text-zinc-400">
          Use a 4-digit PIN you can remember.
        </p>

        {error && (
          <p className="mb-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800 dark:border-red-800 dark:bg-red-900/30 dark:text-red-200">
            {error}
          </p>
        )}
        {success && (
          <p className="mb-3 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800 dark:border-green-800 dark:bg-green-900/30 dark:text-green-200">
            PIN changed.
          </p>
        )}

        <form onSubmit={(e) => void handleSubmit(e)}>
          <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
            Current PIN
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={oldPin}
              onChange={(e) => setOldPin(e.target.value.replace(/\D/g, ''))}
              autoFocus
              className={inputClass()}
            />
          </label>
          <label className="mb-3 block text-sm text-slate-700 dark:text-zinc-400">
            New PIN
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={newPin}
              onChange={(e) => setNewPin(e.target.value.replace(/\D/g, ''))}
              className={inputClass()}
            />
          </label>
          <label className="mb-5 block text-sm text-slate-700 dark:text-zinc-400">
            Confirm New PIN
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={confirmPin}
              onChange={(e) => setConfirmPin(e.target.value.replace(/\D/g, ''))}
              className={inputClass()}
            />
          </label>

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-300 px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !getElectronApi()}
              className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white hover:bg-slate-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              {saving ? 'Saving…' : 'Change PIN'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
