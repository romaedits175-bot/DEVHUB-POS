import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { AuthUser } from '../types/user.ts'
import { getElectronApi } from '../lib/electronApi.ts'

type AuthContextValue = {
  currentUser: AuthUser | null
  login: (pin: string) => Promise<boolean>
  logout: () => void
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null)

  const login = useCallback(async (pin: string) => {
    const api = getElectronApi()
    if (!api) return false
    try {
      const result = await api.verifyPin({ pin })
      if (result.success && result.user) {
        setCurrentUser(result.user)
        return true
      }
    } catch {
      // Verification failed.
    }
    return false
  }, [])

  const logout = useCallback(() => setCurrentUser(null), [])

  const value = useMemo(
    () => ({ currentUser, login, logout }),
    [currentUser, login, logout],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be used within an AuthProvider')
  return ctx
}
