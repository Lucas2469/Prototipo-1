/**
 * Gestión de usuarios y roles (perfil, módulo 5.1).
 * Colección `users`, con ID de documento = UID de Firebase Auth.
 *
 * CRUD completo para el administrador del sistema:
 *   - Create: createByAdmin (cuenta de Authentication + perfil) y el registro público de conductores.
 *   - Read:   subscribe / getAll / getById.
 *   - Update: update / setRole / setActive.
 *   - Delete: remove (borra el perfil; ver nota en la función).
 */

import { deleteApp, initializeApp } from 'firebase/app'
import {
  createUserWithEmailAndPassword,
  getAuth,
  signOut,
  updateProfile,
} from 'firebase/auth'
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { firebaseConfig } from '../config/firebase'
import { validateUserChange, type UserChange } from '../core/users'
import { authErrorMessage, validatePhone, validateRegistration, hasErrors } from '../core/validation'
import type { AppUser, LegalAcceptance, NotificationPrefs, UserRole } from '../types'
import { COLLECTIONS, USE_MOCK, nowIso, requireDb, stripUndefined } from './firestore.helpers'
import { mockStore } from './mock.store'

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  availability: true,
  proximity: true,
  cameraFailures: true,
  misplacedVehicles: true,
}

export interface AdminCreateUserInput {
  displayName: string
  email: string
  password: string
  role: UserRole
  phone?: string
  assignedLaneIds?: string[]
}

export const usersService = {
  subscribe(callback: (users: AppUser[]) => void, onError?: (error: Error) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback([...mockStore.get('users')])
      emit()
      return mockStore.subscribe('users', emit)
    }
    const database = requireDb()
    return onSnapshot(
      collection(database, COLLECTIONS.users),
      (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as AppUser), uid: d.id }))),
      (error) => {
        console.error('Error al escuchar usuarios:', error)
        onError?.(error)
      },
    )
  },

  async getAll(): Promise<AppUser[]> {
    if (USE_MOCK) return [...mockStore.get('users')]
    const database = requireDb()
    const snap = await getDocs(collection(database, COLLECTIONS.users))
    return snap.docs.map((d) => ({ ...(d.data() as AppUser), uid: d.id }))
  },

  async getById(uid: string): Promise<AppUser | null> {
    if (USE_MOCK) return mockStore.get('users').find((u) => u.uid === uid) ?? null
    const database = requireDb()
    const snap = await getDoc(doc(database, COLLECTIONS.users, uid))
    return snap.exists() ? ({ ...(snap.data() as AppUser), uid: snap.id }) : null
  },

  /** Crea el documento de perfil en users/{uid} (lo usa el registro) */
  async createProfile(user: AppUser): Promise<void> {
    if (USE_MOCK) {
      mockStore.set('users', [...mockStore.get('users'), user])
      return
    }
    const database = requireDb()
    await setDoc(doc(database, COLLECTIONS.users, user.uid), stripUndefined({ ...user }))
  },

  /**
   * CREATE (administrador del sistema): crea la cuenta en Authentication y su perfil con el
   * rol indicado, sin cerrar la sesión del administrador.
   *
   * Truco: el SDK web inicia sesión automáticamente con la cuenta recién creada, así que la
   * cuenta se crea en una app de Firebase secundaria y temporal. El perfil se escribe con la
   * sesión del administrador (las reglas lo permiten solo a admin_sistema).
   */
  async createByAdmin(input: AdminCreateUserInput): Promise<AppUser> {
    const email = input.email.trim().toLowerCase()
    const displayName = input.displayName.trim()
    const phone = input.phone?.trim() || undefined

    const errors = validateRegistration({
      displayName,
      email,
      password: input.password,
      confirmPassword: input.password,
      phone,
    })
    if (hasErrors(errors)) {
      throw new Error(Object.values(errors).find(Boolean) ?? 'Datos inválidos.')
    }

    const base = {
      email,
      displayName,
      role: input.role,
      active: true,
      createdAt: nowIso(),
      phone,
      assignedLaneIds: input.role === 'admin_carril' ? (input.assignedLaneIds ?? []) : [],
      followedLaneIds: [] as string[],
      notificationPrefs: { ...DEFAULT_NOTIFICATION_PREFS },
    }

    if (USE_MOCK) {
      const users = mockStore.get('users')
      if (users.some((u) => u.email.toLowerCase() === email)) {
        throw new Error('Ya existe una cuenta registrada con este correo.')
      }
      const profile: AppUser = { uid: `mock-${Date.now().toString(36)}`, ...base }
      mockStore.set('users', [...users, profile])
      return profile
    }

    const database = requireDb()
    const secondary = initializeApp(firebaseConfig, `admin-create-${Date.now()}`)
    const secondaryAuth = getAuth(secondary)
    try {
      const credential = await createUserWithEmailAndPassword(secondaryAuth, email, input.password)
      try {
        await updateProfile(credential.user, { displayName })
        const profile: AppUser = { uid: credential.user.uid, ...base }
        await setDoc(doc(database, COLLECTIONS.users, profile.uid), stripUndefined({ ...profile }))
        return profile
      } catch (error) {
        // Evita una cuenta huérfana (existe en Authentication pero sin perfil)
        await credential.user.delete().catch(() => undefined)
        throw error
      }
    } catch (error) {
      throw new Error(authErrorMessage(error))
    } finally {
      await signOut(secondaryAuth).catch(() => undefined)
      await deleteApp(secondary).catch(() => undefined)
    }
  },

  async update(uid: string, patch: Partial<AppUser>): Promise<void> {
    if (patch.phone) {
      const phoneError = validatePhone(patch.phone)
      if (phoneError) throw new Error(phoneError)
    }
    if (patch.displayName !== undefined && patch.displayName.trim().length < 3) {
      throw new Error('El nombre es demasiado corto.')
    }

    const clean = stripUndefined({ ...patch })

    if (USE_MOCK) {
      mockStore.set(
        'users',
        mockStore.get('users').map((u) => (u.uid === uid ? { ...u, ...clean } : u)),
      )
      return
    }
    const database = requireDb()
    await updateDoc(doc(database, COLLECTIONS.users, uid), clean)
  },

  /** Verifica el cambio contra las reglas de negocio (ver core/users.ts) */
  async assertChange(uid: string, change: UserChange, actingUid?: string): Promise<void> {
    const error = validateUserChange(await this.getAll(), uid, change, actingUid)
    if (error) throw new Error(error)
  },

  async setActive(uid: string, active: boolean, actingUid?: string): Promise<void> {
    await this.assertChange(uid, { active }, actingUid)
    await this.update(uid, { active })
  },

  async setRole(
    uid: string,
    role: UserRole,
    assignedLaneIds: string[] = [],
    actingUid?: string,
  ): Promise<void> {
    await this.assertChange(uid, { role }, actingUid)
    await this.update(uid, {
      role,
      assignedLaneIds: role === 'admin_carril' ? assignedLaneIds : [],
    })
  },

  /**
   * DELETE (administrador del sistema): elimina el perfil users/{uid}. Sin ese perfil la
   * persona ya no puede entrar a la app.
   *
   * Importante: desde el navegador NO se puede borrar la cuenta de Authentication (requiere
   * Admin SDK / Cloud Functions). La cuenta queda en Authentication → Users y se puede
   * eliminar a mano desde la consola de Firebase si se quiere liberar el correo.
   */
  async remove(uid: string, actingUid?: string): Promise<void> {
    await this.assertChange(uid, { remove: true }, actingUid)
    if (USE_MOCK) {
      mockStore.set(
        'users',
        mockStore.get('users').filter((u) => u.uid !== uid),
      )
      return
    }
    const database = requireDb()
    await deleteDoc(doc(database, COLLECTIONS.users, uid))
  },

  /** Registra la aceptación de la política y los términos vigentes (versión y fecha) */
  async acceptLegal(uid: string, acceptance: LegalAcceptance): Promise<void> {
    await this.update(uid, { legalAcceptance: acceptance })
  },

  async registerLogin(uid: string): Promise<void> {
    try {
      await this.update(uid, { lastLoginAt: nowIso() })
    } catch {
      // Si el perfil todavía no permite escritura, no bloqueamos el login
    }
  },

  /** Seguir o dejar de seguir un carril (avisos de disponibilidad) */
  async toggleFollowLane(user: AppUser, laneId: string): Promise<boolean> {
    const current = user.followedLaneIds ?? []
    const following = current.includes(laneId)
    const next = following ? current.filter((id) => id !== laneId) : [...current, laneId]
    await this.update(user.uid, { followedLaneIds: next })
    return !following
  },
}
