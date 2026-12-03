import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { lazyOnce } from '../core/lazyOnce'
import { shouldPreload, type ConnectionInfo } from '../core/preload'
import { whenLoadedAndIdle } from '../utils/idle'
import type { RegistrationInput } from '../core/validation'
import type { AppUser } from '../types'

/**
 * El servicio de autenticación (y con él Firebase Auth + Firestore, ~170 kB gzip) se descarga bajo
 * demanda: la portada no usa la sesión, así que no lo carga. Se pide la primera vez que una pantalla
 * llama a useAuth() (login, registro, panel…).
 */
const loadAuthService = lazyOnce(() => import('../services/auth.service').then((m) => m.authService))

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

interface AuthInternals extends AuthContextValue {
  /** Inicia la carga del servicio y la escucha de la sesión (idempotente) */
  requestSession: () => void
}

const AuthContext = createContext<AuthInternals | null>(null)

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AppUser | null>(null)
  const [loading, setLoading] = useState(true)
  const [requested, setRequested] = useState(false)

  const requestSession = useCallback(() => setRequested(true), [])

  useEffect(() => {
    if (!requested) return
    let unsubscribe: (() => void) | undefined
    let active = true
    loadAuthService()
      .then((service) => {
        if (!active) return
        unsubscribe = service.subscribe((appUser) => {
          setUser(appUser)
          setLoading(false)
        })
      })
      .catch((error: unknown) => {
        // Sin red al descargar el módulo: se muestra la app sin sesión (el login permite reintentar)
        console.error('No se pudo cargar el servicio de sesión:', error)
        if (active) setLoading(false)
      })
    return () => {
      active = false
      unsubscribe?.()
    }
  }, [requested])

  const login = useCallback(async (email: string, password: string, remember?: boolean) => {
    const appUser = await (await loadAuthService()).login(email, password, remember)
    setUser(appUser)
    return appUser
  }, [])

  const loginWithGoogle = useCallback(async () => {
    const appUser = await (await loadAuthService()).loginWithGoogle()
    setUser(appUser)
    return appUser
  }, [])

  const register = useCallback(async (input: RegistrationInput) => {
    const appUser = await (await loadAuthService()).register(input)
    setUser(appUser)
    return appUser
  }, [])

  const logout = useCallback(async () => {
    await (await loadAuthService()).logout()
    setUser(null)
  }, [])

  const refreshUser = useCallback(async () => {
    if (!user) return
    const fresh = await (await loadAuthService()).refreshProfile(user.uid)
    if (fresh) setUser(fresh)
  }, [user])

  const value = useMemo(
    () => ({ user, loading, login, loginWithGoogle, register, logout, refreshUser, requestSession }),
    [user, loading, login, loginWithGoogle, register, logout, refreshUser, requestSession],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

/** Sesión actual. La primera llamada descarga el servicio de autenticación y empieza a escuchar la sesión. */
export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth debe usarse dentro de AuthProvider')
  }
  const { requestSession } = context
  useEffect(() => requestSession(), [requestSession])
  return context
}

/**
 * Para la portada: cuando ya terminó de cargar y el navegador está libre, descarga Firebase y empieza
 * a escuchar la sesión en segundo plano. Así «Iniciar sesión» abre tan rápido como antes, y quien ya
 * tiene sesión va directo a su panel. No lo hace con ahorro de datos o conexión 2G.
 */
export function useSessionPreload(extra?: () => void): void {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useSessionPreload debe usarse dentro de AuthProvider')
  }
  const { requestSession } = context
  useEffect(() => {
    const connection = (navigator as Navigator & { connection?: ConnectionInfo }).connection
    if (!shouldPreload(connection)) return
    return whenLoadedAndIdle(() => {
      requestSession()
      extra?.()
    })
    // extra se lee una vez al montar: es una precarga, no debe reprogramarse en cada render
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestSession])
}

/**
 * Usuario actual SIN pedir la carga de la sesión: para detalles visuales en pantallas públicas
 * (p. ej. el aviso de almacenamiento), que no deben descargar Firebase por sí solas.
 */
export function useCurrentUserPassive(): AppUser | null {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useCurrentUserPassive debe usarse dentro de AuthProvider')
  }
  return context.user
}
