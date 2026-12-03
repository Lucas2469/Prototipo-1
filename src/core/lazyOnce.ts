/**
 * Envuelve una carga diferida (p. ej. un import() dinámico) para que se ejecute una sola vez.
 * Si falla, se olvida la promesa rechazada y el siguiente pedido reintenta.
 */
export function lazyOnce<T>(load: () => Promise<T>): () => Promise<T> {
  let pending: Promise<T> | null = null
  return () => {
    pending ??= load().catch((error: unknown) => {
      pending = null
      throw error
    })
    return pending
  }
}
