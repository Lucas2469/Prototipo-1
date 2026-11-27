/**
 * Utilidades compartidas por todos los servicios.
 *
 * Regla del proyecto (manual técnico, sección 6): los componentes no hablan
 * con Firestore directamente; solo los archivos de src/services/ lo hacen.
 */

import { db, isFirebaseConfigured } from '../config/firebase'

/** Se usa el respaldo mock solo cuando .env no tiene credenciales de Firebase */
export const USE_MOCK = !isFirebaseConfigured

export const COLLECTIONS = {
  lanes: 'lanes',
  spaces: 'spaces',
  users: 'users',
  cameras: 'cameras',
  alerts: 'alerts',
  notifications: 'notifications',
  misplaced: 'misplacedReports',
  history: 'occupancyHistory',
  audit: 'auditLog',
  settings: 'settings',
  lotPlans: 'lotPlans',
} as const

export function requireDb() {
  if (!db) throw new Error('Firestore no está configurado (revisa el archivo .env).')
  return db
}

export function nowIso(): string {
  return new Date().toISOString()
}

export function generateId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

/** Inicio de la hora actual en ISO, para agrupar el historial de ocupación */
export function currentHourIso(date = new Date()): string {
  const hour = new Date(date)
  hour.setMinutes(0, 0, 0)
  return hour.toISOString()
}

/** Quita claves con undefined: Firestore las rechaza en setDoc/updateDoc */
export function stripUndefined<T extends object>(value: T): T {
  const result: Record<string, unknown> = {}
  for (const [key, val] of Object.entries(value as Record<string, unknown>)) {
    if (val !== undefined) result[key] = val
  }
  return result as T
}
