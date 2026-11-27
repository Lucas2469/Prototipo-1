/**
 * Formas de conectar una cámara al sistema: cámaras IP de seguridad (RTSP o HTTP/MJPEG),
 * grabadores DVR/NVR y videos grabados para pruebas. La webcam del equipo y el celular como
 * cámara se retiraron del producto (ver docs/REQUISITOS-CAMARAS.md).
 *
 * Es código puro (sin React ni Firestore) para poder probarlo con Vitest.
 *
 * Nota de seguridad: la contraseña del flujo **no se guarda** en la base ni va en el comando del
 * detector: el asistente local la guarda cifrada en la PC (vision/secret_store.py).
 */

import type { CameraConnectionType } from '../types'
import { containsCredentials, maskCredentials, stripCredentials } from './cameraUrls'

/** Tipo deducido de una cámara guardada; 'retired' = webcam o celular registrados antes del cambio */
export type StoredConnectionType = CameraConnectionType | 'retired'

export interface CameraSourceDefinition {
  type: StoredConnectionType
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
    type: 'rtsp',
    label: 'Cámara IP o DVR (RTSP)',
    description: 'El estándar de las cámaras de seguridad y grabadores.',
    browserPreview: false,
    example: 'rtsp://192.168.1.50:554/Streaming/Channels/101',
    note: 'Ningún navegador abre RTSP: esta cámara la procesa vision/detect.py, que sí lo admite.',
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
    type: 'file',
    label: 'Video grabado',
    description: 'Un archivo de video para probar la detección sin cámara.',
    browserPreview: false,
    example: 'parking_test.mp4',
    note: 'Sirve para demostrar el sistema con una grabación del carril real.',
  },
]

const RETIRED_SOURCE: CameraSourceDefinition = {
  type: 'retired',
  label: 'Fuente retirada (webcam o celular)',
  description: 'Registrada con una opción que ya no se admite.',
  browserPreview: false,
  example: '',
  note: 'Elimine esta cámara y agregue una cámara IP con «Agregar cámara».',
}

export function getCameraSource(type: StoredConnectionType): CameraSourceDefinition {
  return CAMERA_SOURCES.find((source) => source.type === type) ?? RETIRED_SOURCE
}

/** Flujo antiguo de webcam ("device", "device:1"): ya no se admite, solo se reconoce */
export function isDeviceStream(streamUrl: string | undefined): boolean {
  return !!streamUrl && /^device(:\d+)?$/.test(streamUrl.trim())
}

/**
 * Deduce el tipo de conexión a partir del flujo guardado (cámaras registradas antes de que
 * existiera `connectionType`). Las antiguas webcam/celular quedan como 'retired'.
 */
export function inferConnectionType(streamUrl: string | undefined, declared?: string): StoredConnectionType {
  if (declared === 'device' || declared === 'phone' || isDeviceStream(streamUrl)) return 'retired'
  if (declared === 'ip' || declared === 'rtsp' || declared === 'file') return declared
  const url = (streamUrl ?? '').trim()
  if (/^rtsp:\/\//i.test(url)) return 'rtsp'
  if (/\.(mp4|avi|mov|mkv|webm)$/i.test(url)) return 'file'
  return 'ip'
}

/** Lo que se muestra en pantalla: nunca revela la contraseña */
export function displayStreamUrl(streamUrl: string | undefined, username?: string): string {
  if (!streamUrl) return '—'
  if (isDeviceStream(streamUrl)) return 'Webcam (fuente retirada)'
  // Registros antiguos pueden traer la clave dentro de la URL: nunca se muestra
  const safe = maskCredentials(streamUrl)
  if (!username || safe.includes('@')) return safe
  return safe.replace(/^(\w+:\/\/)/, `$1${username}:••••@`)
}

export interface DetectorCommandInput {
  streamUrl?: string
  connectionType?: string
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
 * Comando listo para pegar en PowerShell (una sola línea), desde la carpeta vision\ del proyecto.
 * NUNCA lleva la contraseña: el detector la lee de esta PC con --camera-id (la guarda el asistente
 * local al probar la conexión; ver vision/secret_store.py). Así no queda en el historial de comandos.
 */
export function detectorCommand(input: DetectorCommandInput): string {
  const raw = input.streamUrl && !isDeviceStream(input.streamUrl) ? input.streamUrl : '<URL de la cámara>'
  // Un registro antiguo con la clave dentro de la URL no debe terminar en el historial de PowerShell
  const stream = containsCredentials(raw) ? stripCredentials(raw) || '<URL de la cámara>' : raw
  const parts = [
    '.\\venv\\Scripts\\python.exe detect.py',
    `--source "${stream}"`,
    `--lane-id ${input.laneId}`,
    `--camera-id ${input.cameraId}`,
  ]
  if (input.modelWeights) parts.push(`--model ${input.modelWeights}`)
  if (input.confidenceThreshold !== undefined) parts.push(`--conf ${input.confidenceThreshold}`)
  if (input.overlapThreshold !== undefined) parts.push(`--overlap ${input.overlapThreshold}`)
  if (input.angleToleranceDeg !== undefined) parts.push(`--angle-tolerance ${input.angleToleranceDeg}`)
  parts.push('--display')
  return parts.join(' ')
}
