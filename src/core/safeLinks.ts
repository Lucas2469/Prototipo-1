/** Enlaces internos seguros (antes vivían en core/pairing.ts, que se retiró junto con el celular como cámara). */

/** Solo rutas internas: evita redirecciones a otros sitios tras iniciar sesión */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || !next.startsWith('/') || next.startsWith('//') || next.includes('\\')) return null
  return next
}

/** Carril pedido en la dirección (`?lane=...`), solo si es un identificador válido */
export function parseLaneParam(search: string): string | null {
  const lane = new URLSearchParams(search).get('lane')
  return lane && /^[\w-]{1,80}$/.test(lane) ? lane : null
}
