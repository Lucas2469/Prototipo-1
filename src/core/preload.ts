/** Lo que expone navigator.connection (Network Information API; no existe en todos los navegadores) */
export interface ConnectionInfo {
  saveData?: boolean
  effectiveType?: string
}

/**
 * ¿Conviene descargar en segundo plano lo que quizá se use después (p. ej. Firebase en la portada)?
 * No, si la persona pidió ahorrar datos o la conexión es 2G: ahí la descarga anticipada compite con
 * lo que sí está viendo y gasta su plan de datos.
 */
export function shouldPreload(connection: ConnectionInfo | undefined): boolean {
  if (!connection) return true
  if (connection.saveData) return false
  return connection.effectiveType !== '2g' && connection.effectiveType !== 'slow-2g'
}
