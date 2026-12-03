/** Dónde guarda Firebase la sesión: «local» sobrevive al cierre del navegador; «session», solo a la pestaña. */
export type PersistenceKind = 'local' | 'session'

/** Casilla «Recordarme» del inicio de sesión → tipo de persistencia */
export function persistenceKind(remember: boolean): PersistenceKind {
  return remember ? 'local' : 'session'
}
