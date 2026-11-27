/**
 * Cámaras y su diagnóstico de conexión (perfil, módulo 5.2).
 * Colección `cameras`. El script de Python y la detección del navegador
 * escriben aquí su latido (heartbeat) para que el panel muestre el estado real.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  updateDoc,
} from 'firebase/firestore'
import { BROWSER_MODEL_KEY, DEFAULT_MODEL_KEY, getModel } from '../core/models'
import type { Camera, CameraConnectionType, CameraDiagnostics, CameraStatus } from '../types'
import { containsCredentials } from '../core/cameraUrls'
import { COLLECTIONS, USE_MOCK, generateId, nowIso, requireDb, stripUndefined } from './firestore.helpers'
import { mockStore } from './mock.store'
import { notificationsService } from './notifications.service'

/** Si no llega un latido en este tiempo, la cámara se considera caída */
export const STALE_HEARTBEAT_MS = 90 * 1000

export interface RegisterCameraInput {
  name: string
  laneId: string
  laneName: string
  /** Zona del estacionamiento que cubre */
  zone?: string
  streamUrl: string
  resolution?: string
  source?: 'python' | 'browser'
  id?: string
  connectionType?: CameraConnectionType
  /** Clave del catálogo de modelos (src/core/models.ts) */
  modelKey?: string
  username?: string
  requiresPassword?: boolean
}

export function isCameraStale(camera: Camera, now = Date.now()): boolean {
  const last = camera.diagnostics?.lastHeartbeat ?? camera.lastConnection
  if (!last) return true
  const time = new Date(last).getTime()
  if (Number.isNaN(time)) return true
  return now - time > STALE_HEARTBEAT_MS
}

export const camerasService = {
  subscribe(callback: (cameras: Camera[]) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback([...mockStore.get('cameras')])
      emit()
      return mockStore.subscribe('cameras', emit)
    }
    const database = requireDb()
    return onSnapshot(
      collection(database, COLLECTIONS.cameras),
      (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as Camera), id: d.id }))),
      (error) => console.error('Error al escuchar cámaras:', error),
    )
  },

  async getAll(): Promise<Camera[]> {
    if (USE_MOCK) return [...mockStore.get('cameras')]
    const database = requireDb()
    const snap = await getDocs(collection(database, COLLECTIONS.cameras))
    return snap.docs.map((d) => ({ ...(d.data() as Camera), id: d.id }))
  },

  async register(input: RegisterCameraInput): Promise<Camera> {
    if (!input.name.trim()) throw new Error('Ingresa un nombre para la cámara.')
    const streamUrl = input.streamUrl.trim()
    const isFile = /\.(mp4|avi|mov|mkv|webm)$/i.test(streamUrl)
    // Nunca se guarda una contraseña ni un token en la base (van cifrados solo en la PC: vision/secret_store.py)
    if (containsCredentials(streamUrl)) {
      throw new Error('La dirección de la cámara no puede llevar usuario, contraseña ni tokens. Escríbalos en sus casillas.')
    }
    // Solo cámaras IP / DVR / NVR o un video de prueba (la webcam y el celular se retiraron)
    if (!isFile && !/^(rtsp|https?):\/\//.test(streamUrl)) {
      throw new Error('El flujo debe ser una URL rtsp:// / http:// / https:// de una cámara IP o un archivo de video.')
    }

    const source = input.source ?? 'python'
    const model = getModel(
      input.modelKey ?? (source === 'browser' ? BROWSER_MODEL_KEY : DEFAULT_MODEL_KEY),
    )

    const camera: Camera = {
      id: input.id ?? generateId('cam'),
      name: input.name.trim(),
      laneId: input.laneId,
      laneName: input.laneName,
      zone: input.zone?.trim() || undefined,
      status: 'processing',
      streamUrl,
      resolution: input.resolution ?? '1280x720',
      model: model.label,
      modelKey: model.key,
      connectionType: input.connectionType ?? (isFile ? 'file' : /^rtsp:/i.test(streamUrl) ? 'rtsp' : 'ip'),
      username: input.username?.trim() || undefined,
      requiresPassword: input.requiresPassword,
      source,
      lastConnection: nowIso(),
      processingStatus: 'Conectando…',
      diagnostics: { lastHeartbeat: nowIso(), framesProcessed: 0 },
    }

    if (USE_MOCK) {
      // Igual que setDoc en Firestore: si ya existe con ese id, se reemplaza
      // (la cámara del navegador se vuelve a registrar en cada conexión).
      const existing = mockStore.get('cameras')
      const index = existing.findIndex((c) => c.id === camera.id)
      const next = [...existing]
      if (index >= 0) next[index] = camera
      else next.push(camera)
      mockStore.set('cameras', next)
      return camera
    }

    const database = requireDb()
    await setDoc(doc(database, COLLECTIONS.cameras, camera.id), stripUndefined({ ...camera }))
    return camera
  },

  async update(id: string, patch: Partial<Camera>): Promise<void> {
    const clean = stripUndefined({ ...patch })
    if (USE_MOCK) {
      mockStore.set(
        'cameras',
        mockStore.get('cameras').map((c) => (c.id === id ? { ...c, ...clean } : c)),
      )
      return
    }
    const database = requireDb()
    await updateDoc(doc(database, COLLECTIONS.cameras, id), clean)
  },

  /** Latido periódico enviado por la fuente de detección */
  async heartbeat(id: string, diagnostics: CameraDiagnostics, detectedSpaces?: number): Promise<void> {
    const now = nowIso()
    await this.update(id, {
      status: 'online',
      lastConnection: now,
      processingStatus: 'Detección activa',
      offlineSince: undefined,
      detectedSpaces,
      diagnostics: { ...diagnostics, lastHeartbeat: now },
    })
  },

  async setStatus(id: string, status: CameraStatus, processingStatus?: string): Promise<void> {
    await this.update(id, {
      status,
      processingStatus,
      ...(status === 'offline' ? { offlineSince: nowIso() } : {}),
    })
  },

  async remove(id: string): Promise<void> {
    if (USE_MOCK) {
      mockStore.set('cameras', mockStore.get('cameras').filter((c) => c.id !== id))
      return
    }
    const database = requireDb()
    await deleteDoc(doc(database, COLLECTIONS.cameras, id))
  },

  /**
   * Marca como desconectadas las cámaras sin latido reciente y avisa a los
   * administradores. Es lo que alimenta el panel de diagnóstico y las alertas
   * de falla de cámara del perfil (módulos 5.2 y 5.5).
   */
  async checkStale(cameras: Camera[]): Promise<void> {
    for (const camera of cameras) {
      if (camera.status === 'offline' || !isCameraStale(camera)) continue
      await this.setStatus(camera.id, 'offline', 'Sin conexión')
      // Una cámara del navegador se «apaga» al cerrar la pestaña: es normal, no es una falla
      if (camera.source === 'browser') continue
      await notificationsService.pushAlert(
        {
          title: 'Cámara desconectada',
          message: `${camera.name} dejó de enviar datos de detección.`,
          severity: 'critical',
          source: camera.name,
          laneId: camera.laneId,
          cameraId: camera.id,
          link: '/cameras',
        },
        5 * 60 * 1000,
      )
      await notificationsService.push(
        {
          type: 'camera',
          title: 'Falla de cámara',
          message: `${camera.name} (${camera.laneName}) perdió la conexión.`,
          audience: 'admins',
          laneId: camera.laneId,
          link: '/cameras',
        },
        5 * 60 * 1000,
      )
    }
  },
}
