import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import type { RegistrationInput } from '../core/validation'
import { authService } from '../services/auth.service'
import type { AppUser } from '../types'

interface AuthContextValue {
  user: AppUser | null
  loading: boolean
  login: (email: string, password: string, remember?: boolean) => Promise<AppUser>
  loginWithGoogle: () => Promise<AppUser>
  register: (input: RegistrationInput) => Promise<AppUser>
  logout: () => Promise<void>
  /** Vuelve a leer el perfil desde la base (tras editar datos o cambiar el rol) */
  refreshUser: () => Promise<void>
}

const AuthContext = createContext<AuthContextValue | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const unsubscribe = authService.subscribe((appUser) => {
      setUser(appUser)
      setLoading(false)
    })
    return unsubscribe
  }, [])

  const login = useCallback(async (email: string, password: string, remember?: boolean) => {
    const appUser = await authService.login(email, password, remember)
    setUser(appUser)
    return appUser
  }, [])

  const loginWithGoogle = useCallback(async () => {
    const appUser = await authService.loginWithGoogle()
    setUser(appUser)
    return appUser
  }, [])

  const register = useCallback(async (input: RegistrationInput) => {
    const appUser = await authService.register(input)
    setUser(appUser)
    return appUser
  }, [])

  const logout = useCallback(async () => {
    await authService.logout()
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    if (!user) return
    const fresh = await authService.refreshProfile(user.uid)
    if (fresh) setUser(fresh)
  }, [user])

  const value = useMemo(
    () => ({ user, loading, login, loginWithGoogle, register, logout, refreshUser }),
    [user, loading, login, loginWithGoogle, register, logout, refreshUser],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth debe usarse dentro de AuthProvider')
  }
  return context
}
