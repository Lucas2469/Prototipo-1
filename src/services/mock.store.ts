/**
 * Almacén en memoria para el modo sin Firebase (.env vacío).
 *
 * Replica el comportamiento de Firestore que usa la app: colecciones y
 * suscripciones en vivo (onSnapshot). Así las mismas pantallas funcionan
 * igual con o sin backend, y se puede desarrollar/demostrar la interfaz sin
 * tocar la base real.
 */

import { autoDistributeRois } from '../core/vision'
import {
  MOCK_ALERTS,
  MOCK_CAMERAS,
  MOCK_LANES,
  MOCK_MISPLACED_VEHICLES,
  MOCK_NOTIFICATIONS,
  MOCK_SETTINGS,
  MOCK_USERS,
  getMockSpacesByLane,
} from '../mock/data'
import type {
  AppNotification,
  AppUser,
  AuditEntry,
  Camera,
  Lane,
  MisplacedVehicleReport,
  OccupancySample,
  ParkingSpace,
  SystemAlert,
  SystemSettings,
} from '../types'

export interface MockCollections {
  lanes: Lane[]
  spaces: ParkingSpace[]
  users: AppUser[]
  cameras: Camera[]
  alerts: SystemAlert[]
  notifications: AppNotification[]
  misplaced: MisplacedVehicleReport[]
  history: OccupancySample[]
  audit: AuditEntry[]
  settings: SystemSettings
}

type CollectionName = keyof MockCollections
type Listener = () => void

/** Historial de ocupación de demostración: 14 días con curva típica del centro */
function seedHistory(lanes: Lane[]): OccupancySample[] {
  const curve = [
    0.05, 0.03, 0.02, 0.02, 0.03, 0.06, 0.15, 0.35, 0.58, 0.74, 0.86, 0.9, 0.84, 0.7, 0.66, 0.74,
    0.8, 0.78, 0.66, 0.48, 0.34, 0.22, 0.14, 0.08,
  ]
  const samples: OccupancySample[] = []
  const end = new Date()
  end.setMinutes(0, 0, 0)

  lanes.forEach((lane, laneIndex) => {
    const popularity = 0.85 + ((laneIndex * 37) % 30) / 100
    for (let day = 14; day >= 0; day--) {
      for (let hour = 7; hour <= 21; hour++) {
        const date = new Date(end)
        date.setDate(end.getDate() - day)
        date.setHours(hour)
        if (date > end) continue
        const weekend = date.getDay() === 0 ? 0.45 : date.getDay() === 6 ? 0.75 : 1
        const noise = (((day * 13 + hour * 7 + laneIndex * 5) % 17) - 8) / 100
        const pct = Math.min(1, Math.max(0.02, curve[hour] * weekend * popularity + noise))
        samples.push({
          laneId: lane.id,
          hourStart: date.toISOString(),
          occupancyPct: Math.round(pct * 100),
        })
      }
    }
  })
  return samples
}

function seedSpaces(lanes: Lane[]): ParkingSpace[] {
  const spaces: ParkingSpace[] = []
  for (const lane of lanes) {
    const laneSpaces = getMockSpacesByLane(lane.id)
    const rois = autoDistributeRois(laneSpaces.length)
    laneSpaces.forEach((space, index) => {
      spaces.push({
        ...space,
        cameraId: lane.cameraId,
        roi: rois[index],
        source: 'vision',
        lastUpdated: space.lastUpdated ?? new Date().toISOString(),
      })
    })
  }
  return spaces
}

function seed(): MockCollections {
  const lanes = MOCK_LANES.map((l) => ({ ...l }))
  return {
    lanes,
    spaces: seedSpaces(lanes),
    users: MOCK_USERS.map((u) => ({
      ...u,
      assignedLaneIds: u.role === 'admin_carril' ? ['lane-001', 'lane-002'] : [],
      followedLaneIds: u.role === 'conductor' ? ['lane-001'] : [],
    })),
    cameras: MOCK_CAMERAS.map((c) => ({
      ...c,
      streamUrl: c.status === 'offline' ? 'rtsp://10.20.0.13:554/stream1' : 'device:0',
      connectionType: (c.status === 'offline' ? 'rtsp' : 'device') as 'rtsp' | 'device',
      resolution: '1280x720',
      model: 'YOLOv8n · vehículos (rápido)',
      modelKey: 'yolov8n',
      source: 'python' as const,
      diagnostics: {
        fps: c.status === 'online' ? 12.4 : 0,
        latencyMs: c.status === 'online' ? 120 : 0,
        framesProcessed: 184320,
        lastHeartbeat: c.lastConnection,
        precision: 0.92,
      },
    })),
    alerts: MOCK_ALERTS.map((a) => ({ ...a })),
    notifications: MOCK_NOTIFICATIONS.map((n) => ({ ...n, audience: 'admins' as const })),
    misplaced: MOCK_MISPLACED_VEHICLES.map((m) => ({ ...m })),
    history: seedHistory(lanes),
    audit: [],
    settings: {
      ...MOCK_SETTINGS,
      confidenceThreshold: 0.45,
      overlapThreshold: 0.35,
      proximityRadiusMeters: 300,
      angleToleranceDeg: 25,
      defaultModelKey: 'yolov8n',
    },
  }
}

const STORAGE_KEY = 'prototype1_mock_db_v2'

function load(): MockCollections {
  const base = seed()
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return base
    const saved = JSON.parse(raw) as Partial<MockCollections>
    return {
      ...base,
      ...saved,
      // El historial se regenera siempre (es sintético y pesa bastante)
      history: base.history,
      settings: { ...base.settings, ...(saved.settings ?? {}) },
    }
  } catch {
    return base
  }
}

let data: MockCollections = load()
const listeners = new Map<CollectionName, Set<Listener>>()
let saveTimer: ReturnType<typeof setTimeout> | undefined

function persist() {
  clearTimeout(saveTimer)
  saveTimer = setTimeout(() => {
    try {
      const { history: _history, ...rest } = data
      localStorage.setItem(STORAGE_KEY, JSON.stringify(rest))
    } catch {
      // Sin almacenamiento disponible (modo privado o cuota llena): se ignora
    }
  }, 300)
}

function notify(name: CollectionName) {
  listeners.get(name)?.forEach((listener) => listener())
}

export const mockStore = {
  get<K extends CollectionName>(name: K): MockCollections[K] {
    return data[name]
  },

  set<K extends CollectionName>(name: K, value: MockCollections[K]) {
    data = { ...data, [name]: value }
    persist()
    notify(name)
  },

  /** Suscripción en vivo a una colección (equivalente a onSnapshot) */
  subscribe(name: CollectionName, listener: Listener): () => void {
    const set = listeners.get(name) ?? new Set<Listener>()
    set.add(listener)
    listeners.set(name, set)
    return () => {
      set.delete(listener)
    }
  },

  reset() {
    try {
      localStorage.removeItem(STORAGE_KEY)
    } catch {
      // ignorado
    }
    data = seed()
    ;(Object.keys(data) as CollectionName[]).forEach(notify)
  },
}

export function mockDelay(ms = 250): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
