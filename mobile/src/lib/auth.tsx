import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth'
import { doc, getDoc, setDoc, updateDoc } from 'firebase/firestore'
import { getAuthInstance, getDb, isFirebaseConfigured } from './firebase'

export type UserRole = 'conductor' | 'admin_carril' | 'admin_sistema'

export interface Profile {
  uid: string
  email: string
  displayName: string
  role: UserRole
  active: boolean
}

export const ROLE_LABELS: Record<UserRole, string> = {
  conductor: 'Conductor',
  admin_carril: 'Administrador de carril',
  admin_sistema: 'Administrador del sistema',
}

export const isAdminRole = (role?: UserRole) => role === 'admin_carril' || role === 'admin_sistema'

const ERRORS: Record<string, string> = {
  'auth/invalid-email': 'El correo electrónico no es válido.',
  'auth/user-disabled': 'Esta cuenta está deshabilitada. Contacta al administrador.',
  'auth/user-not-found': 'Correo o contraseña incorrectos.',
  'auth/wrong-password': 'Correo o contraseña incorrectos.',
  'auth/invalid-credential': 'Correo o contraseña incorrectos.',
  'auth/too-many-requests': 'Demasiados intentos. Espera unos minutos e inténtalo de nuevo.',
  'auth/email-already-in-use': 'Ya existe una cuenta con este correo.',
  'auth/weak-password': 'La contraseña es demasiado débil (mínimo 8 caracteres, con letras y números).',
  'auth/network-request-failed': 'Sin conexión. Revisa tu internet.',
  'auth/operation-not-allowed': 'Este método de acceso no está habilitado en Firebase.',
}

function friendly(error: unknown): string {
  const code = error && typeof error === 'object' && 'code' in error ? String((error as { code: string }).code) : ''
  if (code && ERRORS[code]) return ERRORS[code]
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado.'
}

interface AuthValue {
  user: Profile | null
  loading: boolean
  available: boolean
  login: (email: string, password: string) => Promise<void>
  register: (name: string, email: string, password: string) => Promise<void>
  logout: () => Promise<void>
}

const AuthContext = createContext<AuthValue | null>(null)

async function loadProfile(uid: string): Promise<Profile | null> {
  const db = getDb()
  if (!db) return null
  const snap = await getDoc(doc(db, 'users', uid))
  if (!snap.exists()) return null
  return { ...(snap.data() as Omit<Profile, 'uid'>), uid }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(isFirebaseConfigured)
  const registering = useRef(false)

  useEffect(() => {
    const auth = getAuthInstance()
    if (!auth) {
      setLoading(false)
      return
    }
    return onAuthStateChanged(auth, async (firebaseUser: User | null) => {
      if (!firebaseUser) {
        setUser(null)
        setLoading(false)
        return
      }
      if (registering.current) return
      try {
        const profile = await loadProfile(firebaseUser.uid)
        setUser(profile && profile.active !== false ? profile : null)
      } catch {
        setUser(null)
      }
      setLoading(false)
    })
  }, [])

  const login = useCallback(async (email: string, password: string) => {
    const auth = getAuthInstance()
    if (!auth) throw new Error('Sin conexión con Firebase: faltan las claves del proyecto (.env).')
    try {
      const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
      const profile = await loadProfile(credential.user.uid)
      if (!profile) {
        await signOut(auth)
        throw new Error('Tu cuenta existe pero no tiene perfil en el sistema. Pide ayuda al administrador.')
      }
      if (profile.active === false) {
        await signOut(auth)
        throw new Error('Esta cuenta está deshabilitada. Contacta al administrador.')
      }
      setUser(profile)
      const db = getDb()
      if (db) void updateDoc(doc(db, 'users', profile.uid), { lastLoginAt: new Date().toISOString() }).catch(() => undefined)
    } catch (error) {
      throw new Error(friendly(error))
    }
  }, [])

  const register = useCallback(async (name: string, email: string, password: string) => {
    const auth = getAuthInstance()
    const db = getDb()
    if (!auth || !db) throw new Error('Sin conexión con Firebase: faltan las claves del proyecto (.env).')
    registering.current = true
    let created: User | null = null
    try {
      const cleanEmail = email.trim().toLowerCase()
      const credential = await createUserWithEmailAndPassword(auth, cleanEmail, password)
      created = credential.user
      await updateProfile(credential.user, { displayName: name.trim() })
      // El registro público siempre crea conductores (lo exigen las reglas de Firestore).
      const profile: Profile = {
        uid: credential.user.uid,
        email: cleanEmail,
        displayName: name.trim(),
        role: 'conductor',
        active: true,
      }
      await setDoc(doc(db, 'users', profile.uid), {
        ...profile,
        createdAt: new Date().toISOString(),
        assignedLaneIds: [],
        followedLaneIds: [],
        notificationPrefs: { availability: true, proximity: true, cameraFailures: true, misplacedVehicles: true },
      })
      setUser(profile)
    } catch (error) {
      if (created) await created.delete().catch(() => undefined)
      throw new Error(friendly(error))
    } finally {
      registering.current = false
    }
  }, [])

  const logout = useCallback(async () => {
    const auth = getAuthInstance()
    if (auth) await signOut(auth)
    setUser(null)
  }, [])

  const value = useMemo(
    () => ({ user, loading, available: isFirebaseConfigured, login, register, logout }),
    [user, loading, login, register, logout],
  )
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth(): AuthValue {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth debe usarse dentro de AuthProvider')
  return ctx
}
