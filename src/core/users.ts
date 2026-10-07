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
