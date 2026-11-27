/** Reglas de negocio de la gestión de usuarios (perfil, módulo 5.1). Lógica pura, sin Firebase. */

import type { AppUser, UserRole } from '../types'

export interface UserChange {
  /** Nuevo rol, si cambia */
  role?: UserRole
  /** Nuevo estado, si cambia */
  active?: boolean
  /** Eliminar el perfil */
  remove?: boolean
}

/** Cantidad de administradores del sistema activos (opcionalmente sin contar a uno) */
export function countActiveSystemAdmins(users: AppUser[], excludeUid?: string): number {
  return users.filter((u) => u.role === 'admin_sistema' && u.active && u.uid !== excludeUid).length
}

/**
 * Valida un cambio sobre una cuenta. Devuelve el mensaje de error o undefined si es válido.
 *  - Nadie puede desactivarse, eliminarse ni quitarse el rol de administrador a sí mismo.
 *  - Siempre debe quedar al menos un administrador del sistema activo.
 */
export function validateUserChange(
  users: AppUser[],
  targetUid: string,
  change: UserChange,
  actingUid?: string,
): string | undefined {
  const target = users.find((u) => u.uid === targetUid)
  if (!target) return 'No se encontró el usuario.'

  const losesAdminAccess =
    target.role === 'admin_sistema' &&
    target.active &&
    (change.remove === true ||
      change.active === false ||
      (change.role !== undefined && change.role !== 'admin_sistema'))

  if (actingUid && actingUid === targetUid) {
    if (change.remove) return 'No puedes eliminar tu propia cuenta.'
    if (change.active === false) return 'No puedes desactivar tu propia cuenta.'
    if (change.role !== undefined && change.role !== target.role) {
      return 'No puedes cambiar tu propio rol.'
    }
  }

  if (losesAdminAccess && countActiveSystemAdmins(users, targetUid) === 0) {
    return 'Debe quedar al menos un administrador del sistema activo.'
  }
  return undefined
}

/* ------------------------- Lista de usuarios (pantalla de administración) ------------------------- */

export type StatusFilter = 'all' | 'active' | 'inactive'

export interface UserFilters {
  search: string
  role: 'all' | UserRole
  status: StatusFilter
}

export interface UserSummary {
  total: number
  active: number
  inactive: number
  byRole: Record<UserRole, number>
}

const ROLE_ORDER: Record<UserRole, number> = { admin_sistema: 0, admin_carril: 1, conductor: 2 }

/** Minúsculas y sin tildes, para buscar "jose" y encontrar "José" */
function normalizeText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .trim()
}

/** Filtra por texto, rol y estado, y ordena: administradores primero, luego por nombre */
export function filterUsers(users: AppUser[], filters: UserFilters): AppUser[] {
  const term = normalizeText(filters.search)
  return users
    .filter((u) => {
      if (filters.role !== 'all' && u.role !== filters.role) return false
      if (filters.status === 'active' && !u.active) return false
      if (filters.status === 'inactive' && u.active) return false
      if (!term) return true
      return normalizeText(u.displayName).includes(term) || normalizeText(u.email).includes(term)
    })
    .sort(
      (a, b) =>
        (ROLE_ORDER[a.role] ?? 9) - (ROLE_ORDER[b.role] ?? 9) ||
        a.displayName.localeCompare(b.displayName, 'es'),
    )
}

export function summarizeUsers(users: AppUser[]): UserSummary {
  const byRole: Record<UserRole, number> = { admin_sistema: 0, admin_carril: 0, conductor: 0 }
  let active = 0
  for (const u of users) {
    byRole[u.role] = (byRole[u.role] ?? 0) + 1
    if (u.active) active++
  }
  return { total: users.length, active, inactive: users.length - active, byRole }
}

const LOWER = 'abcdefghijkmnpqrstuvwxyz' // sin l ni o, que se confunden con 1 y 0
const UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ' // sin I ni O
const DIGITS = '23456789'

function randomInt(max: number): number {
  const limit = Math.floor(0x100000000 / max) * max
  const buffer = new Uint32Array(1)
  do {
    globalThis.crypto.getRandomValues(buffer)
  } while (buffer[0] >= limit)
  return buffer[0] % max
}

/** Contraseña temporal aleatoria: mayúsculas, minúsculas y números, sin caracteres ambiguos */
export function generatePassword(length = 12): string {
  const size = Math.max(length, 8)
  const all = LOWER + UPPER + DIGITS
  const chars = [LOWER, UPPER, DIGITS].map((set) => set[randomInt(set.length)])
  while (chars.length < size) chars.push(all[randomInt(all.length)])
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1)
    ;[chars[i], chars[j]] = [chars[j], chars[i]]
  }
  return chars.join('')
}

/** "Nunca", "Hace 5 min", "Hace 3 h", "Ayer", "Hace 4 días" o la fecha corta */
export function relativeTime(iso: string | undefined, now = Date.now()): string {
  if (!iso) return 'Nunca'
  const time = new Date(iso).getTime()
  if (Number.isNaN(time)) return 'Nunca'
  const seconds = Math.max(0, Math.floor((now - time) / 1000))
  if (seconds < 60) return 'Hace un momento'
  const minutes = Math.floor(seconds / 60)
  if (minutes < 60) return `Hace ${minutes} min`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `Hace ${hours} h`
  const days = Math.floor(hours / 24)
  if (days === 1) return 'Ayer'
  if (days < 30) return `Hace ${days} días`
  return new Date(time).toLocaleDateString('es-BO', { day: '2-digit', month: 'short', year: 'numeric' })
}
