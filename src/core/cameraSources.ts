/**
 * Formas de conectar una cámara al sistema.
 *
 * El perfil de grado (módulo 5.2) habla de "cámaras instaladas en el carril",
 * pero en la práctica el equipo va a conectar cosas muy distintas: la webcam
 * del portátil para las pruebas, un teléfono con IP Webcam, una cámara IP del
 * municipio o un DVR con RTSP. Cada una se arma distinto y no todas se pueden
 * ver desde el navegador, así que aquí queda centralizado:
 *
 *  - cómo se construye la URL del flujo,
 *  - qué se puede probar desde la app y qué solo desde el detector de Python,
 *  - qué comando hay que correr para esa cámara.
 *
 * Es código puro (sin React ni Firestore) para poder probarlo con Vitest.
 *
 * Nota de seguridad: la contraseña del flujo **no se guarda** en la base. Se
 * guarda el usuario y la marca de que hace falta contraseña; quien corre el
 * detector la escribe en su propia terminal.
 */

import type { CameraConnectionType } from '../types'

export interface CameraSourceDefinition {
  type: CameraConnectionType
  label: string
  /** Qué es, en una línea, para el administrador que la registra */
  description: string
  /** ¿El navegador puede mostrar este flujo y probarlo aquí mismo? */
  browserPreview: boolean
  /** Ejemplo de URL o de dato que hay que ingresar */
  example: string
  /** Aviso honesto sobre las limitaciones de esta opción */
  note?: string
}

export const CAMERA_SOURCES: CameraSourceDefinition[] = [
  {
    type: 'device',
    label: 'Webcam o cámara USB',
    description: 'La cámara del equipo donde se ejecuta la detección.',
    browserPreview: true,
    example: '0 (primera cámara), 1 (segunda)…',
    note: 'Ideal para probar y para la defensa del proyecto: no necesita red ni configuración.',
  },
  {
    type: 'phone',
    label: 'Teléfono como cámara',
    description: 'Un celular con la app IP Webcam o DroidCam en la misma red Wi-Fi.',
    browserPreview: true,
    example: 'http://192.168.1.35:8080/video',
    note: 'La opción más barata para montar una cámara real en el carril sin comprar equipo.',
  },
  {
    type: 'ip',
    label: 'Cámara IP (HTTP/MJPEG)',
    description: 'Cámara de red que publica su video por HTTP.',
    browserPreview: true,
    example: 'http://192.168.1.50/mjpg/video.mjpg',
    note: 'Se puede ver y probar desde esta misma pantalla.',
  },
  {
    type: 'rtsp',
    label: 'Cámara IP o DVR (RTSP)',
    description: 'El estándar de las cámaras de seguridad y grabadores.',
    browserPreview: false,
    example: 'rtsp://192.168.1.50:554/Streaming/Channels/101',
    note: 'Ningún navegador abre RTSP: esta cámara la procesa vision/detect.py, que sí lo admite.',
  },
  {
    type: 'file',
    label: 'Video grabado',
    description: 'Un archivo de video para probar la detección sin cámara.',
    browserPreview: false,
    example: 'parking_test.mp4',
    note: 'Sirve para demostrar el sistema con una grabación del carril real.',
  },
]

export function getCameraSource(type: CameraConnectionType): CameraSourceDefinition {
  return CAMERA_SOURCES.find((source) => source.type === type) ?? CAMERA_SOURCES[0]
}

/** Puerto habitual de cada tipo de conexión */
export const DEFAULT_PORTS: Record<CameraConnectionType, string> = {
  device: '',
  phone: '8080',
  ip: '80',
  rtsp: '554',
  file: '',
}

/** Ruta habitual del flujo, como punto de partida */
export const DEFAULT_PATHS: Record<CameraConnectionType, string> = {
  device: '',
  phone: '/video',
  ip: '/mjpg/video.mjpg',
  rtsp: '/Streaming/Channels/101',
  file: '',
}

export interface CameraSourceDraft {
  connectionType: CameraConnectionType
  /** IP o nombre de host de la cámara */
  host: string
  port: string
  path: string
  username: string
  /** Solo vive en memoria mientras dura el formulario */
  password: string
  /** Índice de la webcam (0, 1, 2…) o ruta del archivo de video */
  deviceIndex: string
  filePath: string
}

export const EMPTY_DRAFT: CameraSourceDraft = {
  connectionType: 'device',
  host: '',
  port: '',
  path: '',
  username: '',
  password: '',
  deviceIndex: '0',
  filePath: '',
}

function joinPath(path: string): string {
  const trimmed = path.trim()
  if (!trimmed) return ''
  return trimmed.startsWith('/') ? trimmed : `/${trimmed}`
}

/**
 * Arma la URL del flujo a partir del formulario.
 * La contraseña nunca entra aquí: se agrega solo al mostrar el comando.
 */
export function buildStreamUrl(draft: CameraSourceDraft): string {
  const host = draft.host.trim()
  const port = draft.port.trim()
  const path = joinPath(draft.path)

  switch (draft.connectionType) {
    case 'device':
      return `device:${(draft.deviceIndex || '0').trim()}`
    case 'file':
      return draft.filePath.trim()
    case 'rtsp':
      return `rtsp://${host}${port ? `:${port}` : ''}${path}`
    case 'phone':
    case 'ip':
    default: {
      // Si pegaron la URL completa en "host", se respeta tal cual.
      if (/^https?:\/\//i.test(host)) return host
      return `http://${host}${port && port !== '80' ? `:${port}` : ''}${path}`
    }
  }
}

/** Índice de webcam guardado en el flujo ("device:1" → 1, "device" → 0) */
export function parseDeviceIndex(streamUrl: string | undefined): number {
  if (!streamUrl) return 0
  const match = /^device:(\d+)$/.exec(streamUrl.trim())
  return match ? Number(match[1]) : 0
}

export function isDeviceStream(streamUrl: string | undefined): boolean {
  return !!streamUrl && /^device(:\d+)?$/.test(streamUrl.trim())
}

/** Valida el formulario antes de registrar. Devuelve el error o null. */
export function validateCameraSource(draft: CameraSourceDraft): string | null {
  switch (draft.connectionType) {
    case 'device':
      if (!/^\d+$/.test(draft.deviceIndex.trim())) {
        return 'El índice de la cámara debe ser un número (0 es la primera).'
      }
      return null
    case 'file':
      if (!draft.filePath.trim()) return 'Indica la ruta del archivo de video.'
      if (!/\.(mp4|avi|mov|mkv|webm)$/i.test(draft.filePath.trim())) {
        return 'El archivo debe ser un video (.mp4, .avi, .mov, .mkv o .webm).'
      }
      return null
    case 'rtsp':
    case 'phone':
    case 'ip':
    default: {
      const host = draft.host.trim()
      if (!host) return 'Ingresa la dirección IP o el nombre de la cámara.'
      if (/\s/.test(host)) return 'La dirección no puede tener espacios.'
      if (draft.port.trim() && !/^\d{1,5}$/.test(draft.port.trim())) {
        return 'El puerto debe ser un número (por ejemplo 554 u 8080).'
      }
      return null
    }
  }
}

/**
 * Deduce el tipo de conexión a partir del flujo guardado.
 * Hace falta para las cámaras registradas antes de que existiera el campo
 * `connectionType` (las del sembrado inicial, por ejemplo).
 */
export function inferConnectionType(
  streamUrl: string | undefined,
  declared?: CameraConnectionType,
): CameraConnectionType {
  if (declared) return declared
  if (isDeviceStream(streamUrl)) return 'device'
  const url = (streamUrl ?? '').trim()
  if (/^rtsp:\/\//i.test(url)) return 'rtsp'
  if (/\.(mp4|avi|mov|mkv|webm)$/i.test(url)) return 'file'
  return 'ip'
}

/** Lo que se muestra en pantalla: nunca revela la contraseña */
export function displayStreamUrl(streamUrl: string | undefined, username?: string): string {
  if (!streamUrl) return '—'
  if (isDeviceStream(streamUrl)) return `Cámara local #${parseDeviceIndex(streamUrl)}`
  if (!username) return streamUrl
  return streamUrl.replace(/^(\w+:\/\/)/, `$1${username}:••••@`)
}

export interface DetectorCommandInput {
  streamUrl?: string
  connectionType?: CameraConnectionType
  laneId: string
  cameraId: string
  username?: string
  requiresPassword?: boolean
  modelWeights?: string
  confidenceThreshold?: number
  overlapThreshold?: number
  angleToleranceDeg?: number
}

/**
 * Comando listo para pegar en la terminal.
 * Si el flujo pide contraseña, se deja el marcador CONTRASEÑA para que la
 * escriba quien ejecuta el detector: no la guardamos en la base de datos.
 */
export function detectorCommand(input: DetectorCommandInput): string {
  const stream = input.streamUrl ?? 'device:0'
  let source: string

  if (isDeviceStream(stream)) {
    source = String(parseDeviceIndex(stream))
  } else if (input.username) {
    const password = input.requiresPassword ? 'CONTRASEÑA' : ''
    source = `"${stream.replace(
      /^(\w+:\/\/)/,
      `$1${input.username}${password ? `:${password}` : ''}@`,
    )}"`
  } else {
    source = `"${stream}"`
  }

  const lines = [
    'python detect.py',
    `  --source ${source}`,
    `  --lane-id ${input.laneId}`,
    `  --camera-id ${input.cameraId}`,
  ]
  if (input.modelWeights) lines.push(`  --model ${input.modelWeights}`)
  if (input.confidenceThreshold !== undefined) lines.push(`  --conf ${input.confidenceThreshold}`)
  if (input.overlapThreshold !== undefined) lines.push(`  --overlap ${input.overlapThreshold}`)
  if (input.angleToleranceDeg !== undefined) {
    lines.push(`  --angle-tolerance ${input.angleToleranceDeg}`)
  }
  lines.push('  --display')

  return lines.join(' \\\n')
}
