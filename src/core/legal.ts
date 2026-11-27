/** Registro de aceptación de los documentos legales (lógica pura, probada con Vitest). */
import type { LegalAcceptance, UserRole } from '../types'

export const isAdminRole = (role: UserRole | undefined) => role === 'admin_carril' || role === 'admin_sistema'

/** ¿Hay que pedirle a esta persona que acepte (de nuevo) los documentos vigentes? */
export function needsLegalAcceptance(
  user: { role: UserRole; legalAcceptance?: LegalAcceptance } | null | undefined,
  version: string,
): boolean {
  if (!user) return false
  const accepted = user.legalAcceptance
  if (!accepted || accepted.version !== version) return true
  // Un conductor que luego pasó a administrador debe aceptar además el compromiso de las cámaras
  return isAdminRole(user.role) && accepted.adminCommitment !== true
}

/** Registro que se guarda en el perfil: qué versión, cuándo y si incluye el compromiso de administrador */
export function buildAcceptance(role: UserRole, version: string, now: Date = new Date()): LegalAcceptance {
  return {
    version,
    acceptedAt: now.toISOString(),
    ...(isAdminRole(role) ? { adminCommitment: true } : {}),
  }
}
