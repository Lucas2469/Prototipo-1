import AsyncStorage from '@react-native-async-storage/async-storage'
import { initializeApp, getApps, type FirebaseApp } from 'firebase/app'
import { getAuth, getReactNativePersistence, initializeAuth, type Auth } from 'firebase/auth'
import { getFirestore, type Firestore } from 'firebase/firestore'

const config = {
  apiKey: process.env.EXPO_PUBLIC_FIREBASE_API_KEY,
  authDomain: process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN,
  projectId: process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID,
  storageBucket: process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID,
  appId: process.env.EXPO_PUBLIC_FIREBASE_APP_ID,
}

/** Sin claves de Firebase la app funciona en modo demostración con carriles de ejemplo. */
export const isFirebaseConfigured = Boolean(config.apiKey && config.authDomain && config.projectId)

function getFirebaseApp(): FirebaseApp | null {
  if (!isFirebaseConfigured) return null
  return getApps()[0] ?? initializeApp(config)
}

export function getDb(): Firestore | null {
  const app = getFirebaseApp()
  return app ? getFirestore(app) : null
}

let authInstance: Auth | null = null

/** Autenticación con la sesión guardada en el teléfono (AsyncStorage). */
export function getAuthInstance(): Auth | null {
  const app = getFirebaseApp()
  if (!app) return null
  if (!authInstance) {
    try {
      authInstance = initializeAuth(app, { persistence: getReactNativePersistence(AsyncStorage) })
    } catch {
      // Ya estaba inicializada (recarga en caliente)
      authInstance = getAuth(app)
    }
  }
  return authInstance
}
