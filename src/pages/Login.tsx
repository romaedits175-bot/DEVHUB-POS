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
  const checkingRef = useRef(false)
  const pinRef = useRef('')

  const submit = useCallback(
    async (value: string) => {
      if (!value) return
      checkingRef.current = true
      setChecking(true)
      const ok = await login(value)
      checkingRef.current = false
      setChecking(false)
      if (!ok) {
        setError(true)
        setShakeKey((k) => k + 1)
        pinRef.current = ''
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

  const pressDigit = useCallback(
    (digit: string) => {
      if (checkingRef.current) return
      setError(false)
      const prev = pinRef.current
      if (prev.length >= PIN_LENGTH) return
      const next = prev + digit
      pinRef.current = next
      setPin(next)
      if (next.length === PIN_LENGTH) void submit(next)
    },
    [submit],
  )

  const pressBackspace = useCallback(() => {
    if (checkingRef.current) return
    const next = pinRef.current.slice(0, -1)
    pinRef.current = next
    setPin(next)
  }, [])

  // Physical keyboard: digits, Backspace, Enter, Esc clears.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.ctrlKey || e.metaKey || e.altKey) return
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

      if (/^[0-9]$/.test(e.key)) {
        e.preventDefault()
        pressDigit(e.key)
        return
      }
      if (e.key === 'Backspace') {
        e.preventDefault()
        pressBackspace()
        return
      }
      if (e.key === 'Enter') {
        e.preventDefault()
        if (pinRef.current.length > 0) void submit(pinRef.current)
        return
      }
      if (e.key === 'Escape') {
        e.preventDefault()
        pinRef.current = ''
        setPin('')
        setError(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [pressDigit, pressBackspace, submit])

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
        <p className="mb-2 text-center text-sm text-zinc-400">
          Enter your 4-digit PIN to sign in
        </p>
        <p className="mb-6 text-center text-xs text-zinc-500">
          Tip: type on your keyboard or tap the keypad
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
