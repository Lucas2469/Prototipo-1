/**
 * Cliente del asistente local de cámaras (vision/agent.py).
 * El asistente corre en la PC del estacionamiento y hace lo que un navegador no puede:
 * buscar cámaras en la red, hablar RTSP y autenticarse con Digest.
 */

export const AGENT_URL = (import.meta.env.VITE_AGENT_URL as string | undefined)?.replace(/\/+$/, '') || 'http://127.0.0.1:8765'

export interface DiscoveredCamera {
  id: string
  ip: string
  port: number
  name: string
  protocol: 'http' | 'rtsp'
  kind: 'mjpeg' | 'snapshot' | 'rtsp' | 'unknown'
  url: string
  requiresAuth: boolean
  onvif?: boolean
  paths?: string[]
}

export interface DiscoverResult {
  cameras: DiscoveredCamera[]
  scanned: number
  networks: string[]
  tookMs: number
}

export interface AgentHealth {
  ok: boolean
  version: string
  rtsp: boolean
}

async function getJson<T>(path: string, timeoutMs: number): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${AGENT_URL}${path}`, { signal: controller.signal })
    if (!response.ok) throw new Error(`El asistente respondió ${response.status}`)
    return (await response.json()) as T
  } finally {
    clearTimeout(timer)
  }
}

/** Envía datos sensibles (usuario y contraseña) en el CUERPO, nunca en la URL */
async function postJson<T>(path: string, body: unknown, timeoutMs: number): Promise<T> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const response = await fetch(`${AGENT_URL}${path}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const data = (await response.json().catch(() => ({}))) as T & { error?: string }
    if (!response.ok) throw new Error(data.error || `El asistente respondió ${response.status}`)
    return data
  } finally {
    clearTimeout(timer)
  }
}

/** Resultado de probar una cámara de verdad desde el asistente local */
export interface ProbeResult {
  ok: boolean
  /** Motivo del fallo: auth, not_found, unreachable, timeout, not_private, no_opencv, bad_url, no_frame */
  code?: string
  message?: string
  protocol?: 'rtsp' | 'http'
  /** URL que funcionó, SIN usuario ni contraseña */
  url?: string
  width?: number
  height?: number
  fps?: number
  codec?: string
  /** Avisos de calidad (resolución baja, pocos cuadros por segundo…) */
  hints?: string[]
}

export const agentService = {
  /** null si el asistente no está abierto en esta computadora */
  async health(): Promise<AgentHealth | null> {
    try {
      return await getJson<AgentHealth>('/health', 2500)
    } catch {
      return null
    }
  },

  /**
   * Prueba la cámara de verdad (abre el flujo y lee una imagen). Si se pasan `paths`, el asistente
   * prueba esas rutas hasta encontrar la que responde. La contraseña viaja solo a esta PC.
   */
  probe(input: { url: string; user?: string; pass?: string; paths?: string[] }): Promise<ProbeResult> {
    return postJson<ProbeResult>('/probe', input, 90_000)
  },

  /** Guarda usuario y contraseña de una cámara EN ESTA PC (no en Firestore): los usa el detector */
  saveCredentials(cameraId: string, user: string, pass: string): Promise<{ ok: boolean }> {
    return postJson<{ ok: boolean }>('/credentials', { cameraId, user, pass }, 10_000)
  },

  discover(): Promise<DiscoverResult> {
    return getJson<DiscoverResult>('/discover', 60000)
  },

  /**
   * URL lista para <img>: el asistente se encarga de RTSP, Digest y CORS.
   * Usuario y contraseña viajan en el CUERPO de POST /stream y quedan en la memoria del asistente;
   * la URL solo lleva un token temporal (`t`) y la dirección de la cámara SIN credenciales (`src`).
   */
  async openStream(camera: Pick<DiscoveredCamera, 'url' | 'protocol' | 'kind'>, user = '', pass = ''): Promise<string> {
    const { token } = await postJson<{ token: string }>('/stream', { url: camera.url, user, pass }, 10_000)
    const route = camera.protocol === 'rtsp' ? 'mjpeg' : 'fetch'
    const kind = camera.kind === 'snapshot' ? '&kind=snapshot' : ''
    return `${AGENT_URL}/${route}?t=${encodeURIComponent(token)}&src=${encodeURIComponent(camera.url)}${kind}`
  },
}

export function isAgentUrl(url: string): boolean {
  return url.startsWith(`${AGENT_URL}/`)
}

/** Dirección real de la cámara detrás de una URL del asistente (sin token ni credenciales), para registrarla */
export function cameraUrlOf(url: string): string {
  if (!isAgentUrl(url)) return url
  try {
    const params = new URL(url).searchParams
    return params.get('src') || params.get('url') || url
  } catch {
    return url
  }
}
