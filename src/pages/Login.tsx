import { useCallback, useEffect, useRef, useState } from 'react'
import { useAuth } from '../contexts/AuthContext.tsx'

const PIN_LENGTH = 4

export default function Login() {
  const { login } = useAuth()
  const [pin, setPin] = useState('')
  const [error, setError] = useState(false)
  const [shakeKey, setShakeKey] = useState(0)
  const [checking, setChecking] = useState(false)
  const timerRef = useRef<number | null>(null)

  const submit = useCallback(
    async (value: string) => {
      if (!value) return
      setChecking(true)
      const ok = await login(value)
      setChecking(false)
      if (!ok) {
        setError(true)
        setShakeKey((k) => k + 1)
        setPin('')
        if (timerRef.current != null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setError(false), 2000)
      }
    },
    [login],
  )

  useEffect(() => {
    return () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current)
    }
  }, [])

  function pressDigit(digit: string) {
    if (checking) return
    setError(false)
    setPin((prev) => {
      if (prev.length >= PIN_LENGTH) return prev
      const next = prev + digit
      if (next.length === PIN_LENGTH) void submit(next)
      return next
    })
  }

  function pressBackspace() {
    if (checking) return
    setPin((prev) => prev.slice(0, -1))
  }

  const dotClass = (index: number) => {
    if (error) return 'border-red-500 bg-red-500'
    return index < pin.length
      ? 'border-emerald-400 bg-emerald-400'
      : 'border-zinc-600 bg-transparent'
  }

  const keyClass =
    'h-16 rounded-2xl bg-zinc-900 text-2xl font-semibold text-zinc-100 transition hover:bg-zinc-800 active:bg-zinc-700'

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-zinc-950 px-4">
      <div className="w-full max-w-xs">
        <h1 className="mb-1 text-center text-2xl font-bold text-white">
          DevHub POS
        </h1>
        <p className="mb-8 text-center text-sm text-zinc-400">
          Enter your 4-digit PIN to sign in
        </p>

        <div
          key={shakeKey}
          className={`mb-8 flex justify-center gap-3 ${error ? 'animate-shake' : ''}`}
        >
          {Array.from({ length: PIN_LENGTH }).map((_, i) => (
            <span
              key={i}
              className={`h-4 w-4 rounded-full border-2 transition-colors ${dotClass(i)}`}
            />
          ))}
        </div>

        {error && (
          <p className="mb-4 text-center text-sm font-medium text-red-400">
            Incorrect PIN
          </p>
        )}

        <div className="grid grid-cols-3 gap-3">
          {['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => pressDigit(d)}
              className={keyClass}
            >
              {d}
            </button>
          ))}
          <div />
          <button
            type="button"
            onClick={() => pressDigit('0')}
            className={keyClass}
          >
            0
          </button>
          <button
            type="button"
            onClick={pressBackspace}
            aria-label="Backspace"
            className={keyClass}
          >
            ⌫
          </button>
        </div>

        <button
          type="button"
          onClick={() => void submit(pin)}
          disabled={pin.length === 0 || checking}
          className="mt-6 w-full rounded-2xl bg-emerald-500 px-4 py-3 text-sm font-semibold text-zinc-950 transition hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {checking ? 'Signing in…' : 'Login'}
        </button>
      </div>
    </div>
  )
}
