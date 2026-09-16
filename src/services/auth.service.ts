import {
  signInWithEmailAndPassword,
  signOut,
  onAuthStateChanged,
  type User as FirebaseUser,
} from 'firebase/auth'
import { doc, getDoc } from 'firebase/firestore'
import { auth, db, isFirebaseConfigured } from '../config/firebase'
import { MOCK_USERS } from '../mock/data'
import type { AppUser, UserRole } from '../types'

const MOCK_STORAGE_KEY = 'prototype1_mock_user'

function getMockUserByEmail(email: string): AppUser | null {
  return MOCK_USERS.find((u) => u.email === email) ?? null
}

function getStoredMockUser(): AppUser | null {
  try {
    const stored = localStorage.getItem(MOCK_STORAGE_KEY)
    return stored ? (JSON.parse(stored) as AppUser) : null
  } catch {
    return null
  }
}

function storeMockUser(user: AppUser | null) {
  if (user) {
    localStorage.setItem(MOCK_STORAGE_KEY, JSON.stringify(user))
  } else {
    localStorage.removeItem(MOCK_STORAGE_KEY)
  }
}

async function fetchUserProfile(uid: string): Promise<AppUser | null> {
  if (!db) return null
  const docRef = doc(db, 'users', uid)
  const snapshot = await getDoc(docRef)
  if (!snapshot.exists()) return null
  return snapshot.data() as AppUser
}

export const authService = {
  isConfigured: isFirebaseConfigured,

  async login(email: string, password: string): Promise<AppUser> {
    if (isFirebaseConfigured && auth) {
      const credential = await signInWithEmailAndPassword(auth, email, password)
      const profile = await fetchUserProfile(credential.user.uid)
      if (!profile) {
        throw new Error('No se encontró el perfil del usuario.')
      }
      return profile
    }

    // Mock auth para desarrollo sin Firebase
    await new Promise((r) => setTimeout(r, 800))
    const mockUser = getMockUserByEmail(email)
    if (!mockUser) {
      throw new Error('Credenciales inválidas. Usa conductor@demo.local, admin.carril@demo.local o admin@demo.local')
    }
    if (password.length < 4) {
      throw new Error('Contraseña incorrecta.')
    }
    storeMockUser(mockUser)
    return mockUser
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
        callback(profile)
      })
    }

    callback(getStoredMockUser())
    return () => {}
  },

  getDemoCredentials(): Array<{ email: string; role: UserRole; password: string }> {
    return [
      { email: 'conductor@demo.local', role: 'conductor', password: 'demo1234' },
      { email: 'admin.carril@demo.local', role: 'admin_carril', password: 'demo1234' },
      { email: 'admin@demo.local', role: 'admin_sistema', password: 'demo1234' },
    ]
  },
}
