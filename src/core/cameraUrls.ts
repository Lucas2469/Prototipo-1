/** Plantillas para conectar una cámara de seguridad de la red local por URL. */
export interface LocalCameraPreset {
  id: string
  label: string
  /** Puerto habitual */
  port: number
  /** Ruta con {user} y {pass} si la cámara los pide en la URL */
  path: string
  /** true si devuelve una foto fija que hay que volver a pedir */
  still: boolean
  note: string
}

export const LOCAL_CAMERA_PRESETS: LocalCameraPreset[] = [
  { id: 'axis', label: 'Axis / MJPEG genérica', port: 80, path: '/axis-cgi/mjpg/video.cgi', still: false, note: 'Muchas cámaras Axis y similares.' },
  { id: 'hikvision', label: 'Hikvision (foto)', port: 80, path: '/ISAPI/Streaming/channels/101/picture', still: true, note: 'Suele pedir autenticación Digest; si falla, activa "Basic" en la cámara.' },
  { id: 'dahua', label: 'Dahua (foto)', port: 80, path: '/cgi-bin/snapshot.cgi', still: true, note: 'Suele pedir autenticación Digest; si falla, activa "Basic" en la cámara.' },
  { id: 'reolink', label: 'Reolink (foto)', port: 80, path: '/cgi-bin/api.cgi?cmd=Snap&channel=0&rs=prototipo&user={user}&password={pass}', still: true, note: 'Usa el usuario y la contraseña de la cámara.' },
  { id: 'custom', label: 'Otra (escribo la ruta)', port: 80, path: '/', still: false, note: 'Pega la ruta que indique el manual de tu cámara.' },
]

export interface LocalCameraInput {
  presetId: string
  host: string
  port?: number
  user?: string
  pass?: string
  customPath?: string
}

/** Host válido: IPv4 o nombre local (sin esquema, ruta ni espacios) */
export function isValidHost(host: string): boolean {
  return /^(?:\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)$/i.test(host.trim())
}

/** Arma la URL final. Devuelve null si faltan datos. */
export function buildLocalCameraUrl(input: LocalCameraInput): { url: string; still: boolean } | null {
  const preset = LOCAL_CAMERA_PRESETS.find((p) => p.id === input.presetId)
  const host = input.host.trim()
  if (!preset || !isValidHost(host)) return null
  const port = input.port && input.port > 0 && input.port < 65536 ? input.port : preset.port
  let path = preset.id === 'custom' ? input.customPath?.trim() || '/' : preset.path
  if (!path.startsWith('/')) path = `/${path}`
  const user = input.user?.trim() ?? ''
  const pass = input.pass ?? ''
  path = path.replace('{user}', encodeURIComponent(user)).replace('{pass}', encodeURIComponent(pass))
  const auth = user && !preset.path.includes('{user}') ? `${encodeURIComponent(user)}:${encodeURIComponent(pass)}@` : ''
  const portPart = port === 80 ? '' : `:${port}`
  return { url: `http://${auth}${host}${portPart}${path}`, still: preset.still || isStillUrl(path) }
}

/** ¿La URL parece una foto fija (hay que refrescarla) y no un video continuo? */
export function isStillUrl(url: string): boolean {
  return /\.(jpe?g|png)(\?|$)|snapshot|\/picture\b|shot\.jpg|cmd=snap/i.test(safeDecode(url))
}

/** Separa usuario/clave de la URL (los navegadores no permiten pedirlas con ellos incluidos) */
export function splitCredentials(raw: string): { url: string; authorization?: string } {
  try {
    const u = new URL(raw)
    if (!u.username) return { url: raw }
    const user = decodeURIComponent(u.username)
    const pass = decodeURIComponent(u.password)
    u.username = ''
    u.password = ''
    return { url: u.toString(), authorization: `Basic ${btoa(`${user}:${pass}`)}` }
  } catch {
    return { url: raw }
  }
}

/** Decodifica %xx (hasta dos veces) sin fallar con secuencias inválidas */
function safeDecode(raw: string): string {
  let out = raw
  for (let i = 0; i < 2 && /%[0-9a-f]{2}/i.test(out); i++) {
    try {
      out = decodeURIComponent(out)
    } catch {
      break
    }
  }
  return out
}

const SECRET_PARAM = /([?&](?:password|pass|pwd|passwd|token|t)=)[^&#]*/gi

/**
 * Oculta usuario/clave para MOSTRAR una URL. También revisa la versión decodificada, porque una URL del
 * asistente lleva la dirección de la cámara codificada (`src=rtsp%3A%2F%2Fu%3Ap%40…`).
 */
export function maskCredentials(raw: string): string {
  const decoded = safeDecode(raw)
  const base = decoded !== raw && /\/\/[^/@\s]+@|[?&](?:password|pass|pwd)=/i.test(decoded) ? decoded : raw
  return base.replace(/\/\/[^/@\s]+@/g, '//***@').replace(SECRET_PARAM, '$1***')
}

/**
 * Versión de una URL apta para GUARDAR en la base: sin usuario, sin contraseña y sin tokens (no enmascarados:
 * eliminados). Devuelve '' si no es una URL válida.
 */
export function stripCredentials(raw: string): string {
  try {
    const u = new URL(raw.trim())
    u.username = ''
    u.password = ''
    for (const key of [...u.searchParams.keys()]) {
      if (/^(password|pass|pwd|passwd|user|username|token|t)$/i.test(key)) u.searchParams.delete(key)
    }
    return u.toString()
  } catch {
    return ''
  }
}

/** ¿La URL lleva credenciales o tokens (en claro o codificados)? No se permite guardarla así. */
export function containsCredentials(raw: string): boolean {
  const decoded = safeDecode(raw)
  return /\w+:\/\/[^/?#\s]*@/.test(decoded) || /[?&](?:password|pass|pwd|passwd|token|t)=[^&#]+/i.test(decoded)
}
