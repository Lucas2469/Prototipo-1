/** Mensajes claros para los errores de geolocalización del navegador. */
export interface GeoErrorInfo {
  kind: 'denied' | 'unavailable' | 'timeout' | 'insecure' | 'unsupported' | 'unknown'
  message: string
  hint: string
}

export function describeGeoError(code: number | 'insecure' | 'unsupported'): GeoErrorInfo {
  if (code === 'unsupported')
    return { kind: 'unsupported', message: 'Este navegador no ofrece geolocalización.', hint: 'Prueba con Chrome, Edge o Brave actualizados.' }
  if (code === 'insecure')
    return { kind: 'insecure', message: 'La ubicación solo funciona en una página segura.', hint: 'Abre el sistema con https:// o desde http://localhost:5173.' }
  if (code === 1)
    return {
      kind: 'denied',
      message: 'El navegador tiene bloqueada tu ubicación.',
      hint: 'Pulsa el candado junto a la dirección → Ubicación → Permitir, y recarga. En Windows revisa Configuración → Privacidad → Ubicación.',
    }
  if (code === 2)
    return {
      kind: 'unavailable',
      message: 'No se pudo determinar tu ubicación.',
      hint: 'En una PC sin GPS depende del Wi‑Fi y del servicio de ubicación de Windows. En Brave, activa "Usar servicios de Google para ubicación" en brave://settings/privacy.',
    }
  if (code === 3)
    return { kind: 'timeout', message: 'La ubicación tardó demasiado en responder.', hint: 'Reintenta o fija tu posición manualmente.' }
  return { kind: 'unknown', message: 'Error de geolocalización.', hint: 'Reintenta o fija tu posición manualmente.' }
}
