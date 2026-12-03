/**
 * Autenticación (perfil, módulo 5.1): inicio de sesión, registro de
 * conductores y recuperación de credenciales.
 *
 * Con Firebase configurado usa Firebase Authentication + el perfil en
 * users/{uid}. Sin credenciales (.env vacío) usa cuentas de demostración.
 */

import {
  browserLocalPersistence,
  browserSessionPersistence,
  createUserWithEmailAndPassword,
  EmailAuthProvider,
  getAdditionalUserInfo,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updatePassword,
  updateProfile,
  type User as FirebaseUser,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from '../config/firebase'
import { authErrorMessage, validatePassword } from '../core/validation'
import { persistenceKind } from '../core/sessionPersistence'
import type { RegistrationInput } from '../core/validation'
import { MOCK_USERS } from '../mock/data'
import type { AppUser, UserRole } from '../types'
import { nowIso } from './firestore.helpers'
import { LEGAL_VERSION } from '../config/legal'
import { buildAcceptance } from '../core/legal'
import { mockStore } from './mock.store'
import { DEFAULT_NOTIFICATION_PREFS, usersService } from './users.service'

const MOCK_STORAGE_KEY = 'prototype1_mock_user'

/** true mientras se crea una cuenta nueva (cuenta de Auth creada, perfil aún no) */
let registering = false

function getStoredMockUser(): AppUser | null {
  try {
    const stored = localStorage.getItem(MOCK_STORAGE_KEY)
    if (!stored) return null
    const parsed = JSON.parse(stored) as AppUser
    // Se relee del almacén para reflejar cambios de rol/perfil hechos en la app
    return mockStore.get('users').find((u) => u.uid === parsed.uid) ?? parsed
  } catch {
    return null
  }
}

function storeMockUser(user: AppUser | null) {
  try {
    if (user) localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(user))
    else localStorage.removeItem(MOCK_STORAGE_KEY)
  } catch {
    // Sin localStorage disponible: la sesión dura lo que la pestaña
  }
}

async function fetchUserProfile(uid: string): Promise<AppUser | null> {
  if (!db) return null
  const snapshot = await getDoc(doc(db, 'users', uid))
  if (!snapshot.exists()) return null
  return { ...(snapshot.data() as AppUser), uid }
}

export const authService = {
  isConfigured: isFirebaseConfigured,

  /** remember = false: la sesión se cierra al cerrar la pestaña (casilla «Recordarme») */
  async login(email: string, password: string, remember = true): Promise<AppUser> {
    if (isFirebaseConfigured && auth) {
      try {
        await setPersistence(
          auth,
          persistenceKind(remember) === 'local' ? browserLocalPersistence : browserSessionPersistence,
        )
        const credential = await signInWithEmailAndPassword(auth, email.trim(), password)
        const profile = await fetchUserProfile(credential.user.uid)
        if (!profile) {
          throw new Error(
            'Tu cuenta existe, pero no tiene perfil en la colección "users". Pide al administrador que cree users/{tu-uid} (ver manual técnico, sección 5).',
          )
        }
        if (profile.active === false) {
          await signOut(auth)
          throw new Error('Esta cuenta está deshabilitada. Contacta al administrador del sistema.')
        }
        void usersService.registerLogin(profile.uid)
        return profile
      } catch (error) {
        throw new Error(authErrorMessage(error))
      }
    }

    // Modo demostración
    await new Promise((r) => setTimeout(r, 500))
    const mockUser =
      mockStore.get('users').find((u) => u.email === email.trim().toLowerCase()) ??
      MOCK_USERS.find((u) => u.email === email.trim().toLowerCase()) ??
      null
    if (!mockUser) {
      throw new Error(
        'Credenciales inválidas. Usa conductor@demo.local, admin.carril@demo.local o admin@demo.local',
      )
    }
    if (password.length < 4) throw new Error('Contraseña incorrecta.')
    if (mockUser.active === false) {
      throw new Error('Esta cuenta está deshabilitada. Contacta al administrador del sistema.')
    }
    storeMockUser(mockUser)
    return mockUser
  },

  /**
   * Acceso con Google (ventana emergente). La primera vez crea el perfil con rol conductor;
   * los roles administrativos solo los asigna el administrador del sistema desde Usuarios.
   */
  async loginWithGoogle(): Promise<AppUser> {
    if (!(isFirebaseConfigured && auth)) {
      throw new Error('El acceso con Google requiere Firebase configurado (.env).')
    }
    // Mientras se crea el perfil, el listener de sesión no debe tratar "sin perfil todavía" como "sin sesión"
    registering = true
    try {
      // Google no tiene casilla «Recordarme»: sesión persistente siempre, aunque un inicio de sesión
      // anterior en esta pestaña la haya dejado solo para la pestaña
      await setPersistence(auth, browserLocalPersistence)
      const provider = new GoogleAuthProvider()
      provider.setCustomParameters({ prompt: 'select_account' })
      const credential = await signInWithPopup(auth, provider)
      const firebaseUser = credential.user
      const isNewUser = getAdditionalUserInfo(credential)?.isNewUser === true

      let profile = await fetchUserProfile(firebaseUser.uid)
      if (!profile) {
        const email = (firebaseUser.email ?? '').trim().toLowerCase()
        try {
          if (!email) throw new Error('Tu cuenta de Google no comparte un correo con la aplicación.')
          profile = {
            uid: firebaseUser.uid,
            email,
            displayName: firebaseUser.displayName?.trim() || email.split('@')[0],
            role: 'conductor',
            active: true,
            createdAt: nowIso(),
            photoURL: firebaseUser.photoURL ?? undefined,
            assignedLaneIds: [],
            followedLaneIds: [],
            notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
          }
          await usersService.createProfile(profile)
        } catch (error) {
          // Sin perfil no hay sesión útil: se limpia para poder reintentar
          if (isNewUser) await firebaseUser.delete().catch(() => undefined)
          await signOut(auth).catch(() => undefined)
          throw error
        }
      }
      if (profile.active === false) {
        await signOut(auth)
        throw new Error('Esta cuenta está deshabilitada. Contacta al administrador del sistema.')
      }
      void usersService.registerLogin(profile.uid)
      return profile
    } catch (error) {
      throw new Error(authErrorMessage(error))
    } finally {
      registering = false
    }
  },

  /** Registro público: crea la cuenta y su perfil con rol conductor */
  async register(input: RegistrationInput): Promise<AppUser> {
    const email = input.email.trim().toLowerCase()
    const displayName = input.displayName.trim()

    if (isFirebaseConfigured && auth) {
      // Mientras dura el alta, el listener de sesión no debe tratar "sin perfil todavía" como "sin sesión"
      registering = true
      let created: FirebaseUser | null = null
      try {
        const credential = await createUserWithEmailAndPassword(auth, email, input.password)
        created = credential.user
        await updateProfile(credential.user, { displayName })
        // El registro público siempre crea conductores (las reglas de Firestore lo exigen).
        // Los roles administrativos los asigna el administrador del sistema desde Usuarios.
        const profile: AppUser = {
          uid: credential.user.uid,
          email,
          displayName,
          role: 'conductor',
          active: true,
          createdAt: nowIso(),
          phone: input.phone?.trim() || undefined,
          assignedLaneIds: [],
          followedLaneIds: [],
          notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
          // El formulario exige marcar la aceptación: queda registrada con versión y fecha
          legalAcceptance: buildAcceptance('conductor', LEGAL_VERSION),
        }
        await usersService.createProfile(profile)
        return profile
      } catch (error) {
        // Si falló el perfil, se elimina la cuenta recién creada para poder reintentar el registro
        if (created) await created.delete().catch(() => undefined)
        throw new Error(authErrorMessage(error))
      } finally {
        registering = false
      }
    }

    await new Promise((r) => setTimeout(r, 400))
    const users = mockStore.get('users')
    if (users.some((u) => u.email === email)) {
      throw new Error('Ya existe una cuenta registrada con este correo.')
    }
    const profile: AppUser = {
      uid: `mock-${Date.now().toString(36)}`,
      email,
      displayName,
      role: 'conductor',
      active: true,
      createdAt: nowIso(),
      phone: input.phone?.trim() || undefined,
      assignedLaneIds: [],
      followedLaneIds: [],
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
      legalAcceptance: buildAcceptance('conductor', LEGAL_VERSION),
    }
    mockStore.set('users', [...users, profile])
    storeMockUser(profile)
    return profile
  },

  async logout(): Promise<void> {
    if (isFirebaseConfigured && auth) {
      await signOut(auth)
      return
    }
    storeMockUser(null)
  },

  subscribe(callback: (user: AppUser | null) => void): () => void {
    if (isFirebaseConfigured && auth) {
      return onAuthStateChanged(auth, async (firebaseUser: FirebaseUser | null) => {
        if (!firebaseUser) {
          callback(null)
          return
        }
        const profile = await fetchUserProfile(firebaseUser.uid)
        if (!profile && registering) return
        callback(profile && profile.active !== false ? profile : null)
      })
    }

    callback(getStoredMockUser())
    return () => {}
  },

  /** Recuperación de credenciales: envía el correo de restablecimiento */
  async sendPasswordReset(email: string): Promise<void> {
    if (isFirebaseConfigured && auth) {
      try {
        await sendPasswordResetEmail(auth, email.trim().toLowerCase())
      } catch (error) {
        throw new Error(authErrorMessage(error))
      }
      return
    }
    await new Promise((r) => setTimeout(r, 400))
    throw new Error(
      'La recuperación por correo requiere Firebase configurado (.env). En modo demostración la contraseña de las cuentas de prueba es demo1234.',
    )
  },

  async changePassword(currentPassword: string, newPassword: string): Promise<void> {
    const passwordError = validatePassword(newPassword)
    if (passwordError) throw new Error(passwordError)

    if (isFirebaseConfigured && auth?.currentUser?.email) {
      try {
        const credential = EmailAuthProvider.credential(auth.currentUser.email, currentPassword)
        await reauthenticateWithCredential(auth.currentUser, credential)
        await updatePassword(auth.currentUser, newPassword)
      } catch (error) {
        throw new Error(authErrorMessage(error))
      }
      return
    }
    throw new Error('El cambio de contraseña requiere Firebase configurado (.env).')
  },

  /** Refresca el perfil del usuario actual desde la base */
  async refreshProfile(uid: string): Promise<AppUser | null> {
    if (isFirebaseConfigured) return fetchUserProfile(uid)
    return mockStore.get('users').find((u) => u.uid === uid) ?? null
  },

  getDemoCredentials(): Array<{ email: string; role: UserRole; password: string }> {
    return [
      { email: 'conductor@demo.local', role: 'conductor', password: 'demo1234' },
      { email: 'admin.carril@demo.local', role: 'admin_carril', password: 'demo1234' },
      { email: 'admin@demo.local', role: 'admin_sistema', password: 'demo1234' },
    ]
  },
}
