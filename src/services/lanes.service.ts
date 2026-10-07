/**
 * Servicio de carriles y espacios — conectado a Firestore cuando Firebase está
 * configurado (VITE_FIREBASE_* en .env). Si no lo está, usa el almacén mock en
 * memoria (src/services/mock.store.ts) para poder trabajar sin backend.
 *
 * Es el único lugar que toca las colecciones `lanes` y `spaces`.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  onSnapshot,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { occupancyFromClassName } from '../core/models'
import {
  autoDistributeRois,
  clampRoi,
  computeOccupancy,
  computeOccupancyFromClasses,
  detectMisplaced,
} from '../core/vision'
import type { DetectionOptions, SpaceRoi } from '../core/vision'
import type {
  CreateLaneInput,
  CreateSpaceInput,
  Detection,
  Lane,
  LaneSchedule,
  LaneStatus,
  ParkingSpace,
  Roi,
  SpaceStatus,
  UpdateLaneInput,
  UpdateSpaceInput,
} from '../types'
import { COLLECTIONS, USE_MOCK, currentHourIso, generateId, nowIso, requireDb, stripUndefined } from './firestore.helpers'
import { mockDelay, mockStore } from './mock.store'
import { auditService } from './audit.service'
import { misplacedService } from './misplaced.service'

const LANES = COLLECTIONS.lanes
const SPACES = COLLECTIONS.spaces

function countByStatus(spaces: ParkingSpace[]) {
  return spaces.reduce(
    (acc, space) => {
      if (space.status === 'available') acc.available++
      else if (space.status === 'occupied') acc.occupied++
      return acc
    },
    { available: 0, occupied: 0 },
  )
}

/* ------------------------------ Modo mock ------------------------------ */

function mockLanes(): Lane[] {
  return mockStore.get('lanes')
}

function mockSpaces(): ParkingSpace[] {
  return mockStore.get('spaces')
}

function mockSyncLane(laneId: string, spaces: ParkingSpace[]) {
  const own = spaces.filter((s) => s.laneId === laneId)
  const { available, occupied } = countByStatus(own)
  mockStore.set(
    'lanes',
    mockLanes().map((lane) =>
      lane.id === laneId
        ? {
            ...lane,
            totalSpaces: own.length,
            availableSpaces: available,
            occupiedSpaces: occupied,
            updatedAt: nowIso(),
          }
        : lane,
    ),
  )
}

/* --------------------------- Firestore helpers --------------------------- */

async function fetchSpacesRemote(laneId: string): Promise<{ id: string; data: ParkingSpace }[]> {
  const database = requireDb()
  const snap = await getDocs(query(collection(database, SPACES), where('laneId', '==', laneId)))
  return snap.docs
    .map((d) => ({ id: d.id, data: d.data() as ParkingSpace }))
    .sort((a, b) => a.data.number - b.data.number)
}

/** Recalcula y guarda en Firestore los contadores de un carril. */
async function syncLaneSpaceCountsRemote(laneId: string) {
  const database = requireDb()
  const spaces = (await fetchSpacesRemote(laneId)).map((s) => s.data)
  const { available, occupied } = countByStatus(spaces)

  await updateDoc(doc(database, LANES, laneId), {
    totalSpaces: spaces.length,
    availableSpaces: available,
    occupiedSpaces: occupied,
    updatedAt: nowIso(),
  })
}

export interface ApplyDetectionsInput {
  laneId: string
  cameraId?: string
  detections: Detection[]
  options: DetectionOptions
  /** Nombre del carril, para los reportes de mal estacionamiento */
  laneName?: string
}

export interface ApplyDetectionsResult {
  occupied: number
  available: number
  total: number
  /** true si se usó el mapeo por espacio; false si se cayó al conteo simple */
  perSpace: boolean
  misplaced: number
}

export const lanesService = {
  /* ------------------------------ Lectura ------------------------------ */

  async getAll(): Promise<Lane[]> {
    if (USE_MOCK) {
      await mockDelay(200)
      return mockLanes().map((l) => ({ ...l }))
    }
    const database = requireDb()
    const snap = await getDocs(collection(database, LANES))
    return snap.docs.map((d) => ({ ...(d.data() as Lane), id: d.id }))
  },

  /** Suscripción en vivo a los carriles (se actualiza sola cuando el detector escribe) */
  subscribeLanes(callback: (lanes: Lane[]) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback(mockLanes().map((l) => ({ ...l })))
      emit()
      return mockStore.subscribe('lanes', emit)
    }
    const database = requireDb()
    return onSnapshot(
      collection(database, LANES),
      (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as Lane), id: d.id }))),
      (error) => console.error('Error al escuchar carriles:', error),
    )
  },

  async getById(id: string): Promise<Lane | null> {
    if (USE_MOCK) {
      await mockDelay(150)
      const lane = mockLanes().find((l) => l.id === id)
      return lane ? { ...lane } : null
    }
    const database = requireDb()
    const snap = await getDoc(doc(database, LANES, id))
    return snap.exists() ? { ...(snap.data() as Lane), id: snap.id } : null
  },

  async getSpaces(laneId: string): Promise<ParkingSpace[]> {
    if (USE_MOCK) {
      await mockDelay(150)
      return mockSpaces()
        .filter((s) => s.laneId === laneId)
        .sort((a, b) => a.number - b.number)
        .map((s) => ({ ...s }))
    }
    return (await fetchSpacesRemote(laneId)).map(({ id, data }) => ({ ...data, id }))
  },

  subscribeSpaces(laneId: string, callback: (spaces: ParkingSpace[]) => void): () => void {
    if (USE_MOCK) {
      const emit = () =>
        callback(
          mockSpaces()
            .filter((s) => s.laneId === laneId)
            .sort((a, b) => a.number - b.number)
            .map((s) => ({ ...s })),
        )
      emit()
      return mockStore.subscribe('spaces', emit)
    }
    const database = requireDb()
    return onSnapshot(
      query(collection(database, SPACES), where('laneId', '==', laneId)),
      (snap) =>
        callback(
          snap.docs
            .map((d) => ({ ...(d.data() as ParkingSpace), id: d.id }))
            .sort((a, b) => a.number - b.number),
        ),
      (error) => console.error('Error al escuchar espacios:', error),
    )
  },

  /** Todos los espacios (para la pantalla de espacios y el dashboard) */
  async getAllSpaces(): Promise<ParkingSpace[]> {
    if (USE_MOCK) {
      await mockDelay(200)
      return mockSpaces().map((s) => ({ ...s }))
    }
    const database = requireDb()
    const snap = await getDocs(collection(database, SPACES))
    return snap.docs.map((d) => ({ ...(d.data() as ParkingSpace), id: d.id }))
  },

  subscribeAllSpaces(callback: (spaces: ParkingSpace[]) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback(mockSpaces().map((s) => ({ ...s })))
      emit()
      return mockStore.subscribe('spaces', emit)
    }
    const database = requireDb()
    return onSnapshot(
      collection(database, SPACES),
      (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as ParkingSpace), id: d.id }))),
      (error) => console.error('Error al escuchar espacios:', error),
    )
  },

  /* ------------------------------ Carriles ------------------------------ */

  async createLane(input: CreateLaneInput): Promise<Lane> {
    const createdAt = nowIso()
    const rois = autoDistributeRois(input.totalSpaces)

    if (USE_MOCK) {
      await mockDelay(300)
      const id = generateId('lane')
      const lane: Lane = {
        id,
        name: input.name,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        status: input.status ?? 'active',
        totalSpaces: input.totalSpaces,
        availableSpaces: 0,
        occupiedSpaces: 0,
        ratePerHour: input.ratePerHour,
        currency: input.currency ?? 'BOB',
        schedules: input.schedules ?? [{ day: 'Lun-Vie', open: '08:00', close: '20:00' }],
        updatedAt: createdAt,
      }
      const spaces: ParkingSpace[] = Array.from({ length: input.totalSpaces }, (_, i) => ({
        id: generateId('sp'),
        laneId: id,
        number: i + 1,
        label: String(i + 1).padStart(2, '0'),
        status: 'unknown' as SpaceStatus,
        lastUpdated: createdAt,
        roi: rois[i],
      }))
      mockStore.set('lanes', [...mockLanes(), lane])
      mockStore.set('spaces', [...mockSpaces(), ...spaces])
      mockSyncLane(id, [...mockSpaces()])
      return lane
    }

    const database = requireDb()
    const laneRef = doc(collection(database, LANES))
    const lane: Lane = {
      id: laneRef.id,
      name: input.name,
      address: input.address,
      latitude: input.latitude,
      longitude: input.longitude,
      status: input.status ?? 'active',
      totalSpaces: input.totalSpaces,
      availableSpaces: 0,
      occupiedSpaces: 0,
      ratePerHour: input.ratePerHour,
      currency: input.currency ?? 'BOB',
      schedules: input.schedules ?? [{ day: 'Lun-Vie', open: '08:00', close: '20:00' }],
      updatedAt: createdAt,
    }

    const batch = writeBatch(database)
    batch.set(laneRef, lane)
    for (let i = 0; i < input.totalSpaces; i++) {
      const spaceRef = doc(collection(database, SPACES))
      const space: ParkingSpace = {
        id: spaceRef.id,
        laneId: laneRef.id,
        number: i + 1,
        label: String(i + 1).padStart(2, '0'),
        status: 'unknown',
        lastUpdated: createdAt,
        roi: rois[i],
      }
      batch.set(spaceRef, space)
    }
    await batch.commit()
    return lane
  },

  async updateLane(id: string, input: UpdateLaneInput): Promise<Lane> {
    const updatedAt = nowIso()

    if (USE_MOCK) {
      await mockDelay(300)
      const lanes = mockLanes()
      const current = lanes.find((l) => l.id === id)
      if (!current) throw new Error('Carril no encontrado')

      let spaces = mockSpaces()
      if (input.totalSpaces !== undefined) {
        const own = spaces.filter((s) => s.laneId === id).sort((a, b) => a.number - b.number)
        if (input.totalSpaces > own.length) {
          const rois = autoDistributeRois(input.totalSpaces)
          const added = Array.from({ length: input.totalSpaces - own.length }, (_, i) => {
            const number = own.length + i + 1
            return {
              id: generateId('sp'),
              laneId: id,
              number,
              label: String(number).padStart(2, '0'),
              status: 'unknown' as SpaceStatus,
              lastUpdated: updatedAt,
              cameraId: current.cameraId,
              roi: rois[number - 1],
            }
          })
          spaces = [...spaces, ...added]
        } else if (input.totalSpaces < own.length) {
          const removed = new Set(own.slice(input.totalSpaces).map((s) => s.id))
          spaces = spaces.filter((s) => !removed.has(s.id))
        }
        mockStore.set('spaces', spaces)
      }

      mockStore.set(
        'lanes',
        lanes.map((l) => (l.id === id ? { ...l, ...input, updatedAt } : l)),
      )
      mockSyncLane(id, spaces)
      return mockLanes().find((l) => l.id === id)!
    }

    const database = requireDb()
    const laneRef = doc(database, LANES, id)
    const snapBefore = await getDoc(laneRef)
    if (!snapBefore.exists()) throw new Error('Carril no encontrado')
    const current = snapBefore.data() as Lane

    await updateDoc(laneRef, stripUndefined({ ...input, updatedAt }))

    if (input.totalSpaces !== undefined && input.totalSpaces !== current.totalSpaces) {
      const existing = await fetchSpacesRemote(id)
      const batch = writeBatch(database)
      if (input.totalSpaces > existing.length) {
        const rois = autoDistributeRois(input.totalSpaces)
        for (let i = existing.length; i < input.totalSpaces; i++) {
          const spaceRef = doc(collection(database, SPACES))
          batch.set(spaceRef, {
            id: spaceRef.id,
            laneId: id,
            number: i + 1,
            label: String(i + 1).padStart(2, '0'),
            status: 'unknown',
            lastUpdated: updatedAt,
            roi: rois[i],
          } satisfies ParkingSpace)
        }
      } else {
        existing.slice(input.totalSpaces).forEach(({ id: spaceId }) => {
          batch.delete(doc(database, SPACES, spaceId))
        })
      }
      await batch.commit()
      await syncLaneSpaceCountsRemote(id)
    }

    const snap = await getDoc(laneRef)
    return { ...(snap.data() as Lane), id }
  },

  async deleteLane(id: string): Promise<void> {
    if (USE_MOCK) {
      await mockDelay(250)
      mockStore.set('lanes', mockLanes().filter((l) => l.id !== id))
      mockStore.set('spaces', mockSpaces().filter((s) => s.laneId !== id))
      mockStore.set('cameras', mockStore.get('cameras').filter((c) => c.laneId !== id))
      return
    }

    const database = requireDb()
    const spaces = await fetchSpacesRemote(id)
    const batch = writeBatch(database)
    spaces.forEach(({ id: spaceId }) => batch.delete(doc(database, SPACES, spaceId)))
    batch.delete(doc(database, LANES, id))
    await batch.commit()
  },

  async setLaneStatus(id: string, status: LaneStatus): Promise<Lane> {
    return this.updateLane(id, { status })
  },

  /** Tarifa por hora del carril (perfil, módulo 5.4) */
  async updateRate(laneId: string, ratePerHour: number, actorName?: string): Promise<void> {
    if (!(ratePerHour > 0) || ratePerHour > 50) {
      throw new Error('Ingresa una tarifa válida (entre Bs 0,50 y Bs 50).')
    }
    await this.updateLane(laneId, { ratePerHour })
    await auditService.record(laneId, `Actualizó la tarifa a Bs ${ratePerHour.toFixed(2)}/hora.`, actorName)
  },

  /** Horarios de atención del carril (perfil, módulo 5.4) */
  async updateSchedules(laneId: string, schedules: LaneSchedule[], actorName?: string): Promise<void> {
    if (schedules.length === 0) throw new Error('Agrega al menos una franja horaria.')
    for (const schedule of schedules) {
      if (schedule.open >= schedule.close) {
        throw new Error(`La hora de cierre debe ser posterior a la apertura (${schedule.day}).`)
      }
    }
    await this.updateLane(laneId, { schedules })
    await auditService.record(laneId, 'Actualizó los horarios de atención.', actorName)
  },

  /* ------------------------------ Espacios ------------------------------ */

  async createSpace(input: CreateSpaceInput): Promise<ParkingSpace> {
    const lastUpdated = nowIso()

    if (USE_MOCK) {
      await mockDelay(250)
      const lane = mockLanes().find((l) => l.id === input.laneId)
      if (!lane) throw new Error('Carril no encontrado')
      const spaces = mockSpaces()
      if (spaces.some((s) => s.laneId === input.laneId && s.number === input.number)) {
        throw new Error(`Ya existe el espacio número ${input.number} en este carril.`)
      }
      const count = spaces.filter((s) => s.laneId === input.laneId).length
      const space: ParkingSpace = {
        id: generateId('sp'),
        laneId: input.laneId,
        number: input.number,
        label: input.label,
        status: input.status ?? 'unknown',
        lastUpdated,
        cameraId: lane.cameraId,
        roi: autoDistributeRois(count + 1)[count],
      }
      const next = [...spaces, space]
      mockStore.set('spaces', next)
      mockSyncLane(input.laneId, next)
      return space
    }

    const database = requireDb()
    const laneSnap = await getDoc(doc(database, LANES, input.laneId))
    if (!laneSnap.exists()) throw new Error('Carril no encontrado')
    const lane = laneSnap.data() as Lane
    const existing = await fetchSpacesRemote(input.laneId)

    const spaceRef = doc(collection(database, SPACES))
    const space: ParkingSpace = {
      id: spaceRef.id,
      laneId: input.laneId,
      number: input.number,
      label: input.label,
      status: input.status ?? 'unknown',
      lastUpdated,
      cameraId: lane.cameraId,
      roi: autoDistributeRois(existing.length + 1)[existing.length],
    }
    await setDoc(spaceRef, stripUndefined(space))
    await syncLaneSpaceCountsRemote(input.laneId)
    return space
  },

  async updateSpace(id: string, input: UpdateSpaceInput): Promise<ParkingSpace> {
    const lastUpdated = nowIso()
    const patch = stripUndefined({
      ...(input.label !== undefined && { label: input.label }),
      ...(input.status !== undefined && {
        status: input.status,
        source: 'manual' as const,
        isManualOverride: input.isManualOverride ?? true,
      }),
      ...(input.cameraId !== undefined && { cameraId: input.cameraId ?? undefined }),
      ...(input.roi !== undefined && { roi: input.roi ? clampRoi(input.roi) : undefined }),
      lastUpdated,
    })

    if (USE_MOCK) {
      await mockDelay(200)
      const spaces = mockSpaces()
      const target = spaces.find((s) => s.id === id)
      if (!target) throw new Error('Espacio no encontrado')
      const next = spaces.map((s) => (s.id === id ? { ...s, ...patch } : s))
      mockStore.set('spaces', next)
      mockSyncLane(target.laneId, next)
      return { ...target, ...patch }
    }

    const database = requireDb()
    const spaceRef = doc(database, SPACES, id)
    const snap = await getDoc(spaceRef)
    if (!snap.exists()) throw new Error('Espacio no encontrado')
    const existing = snap.data() as ParkingSpace

    await updateDoc(spaceRef, patch)
    await syncLaneSpaceCountsRemote(existing.laneId)
    return { ...existing, ...patch }
  },

  async deleteSpace(id: string): Promise<void> {
    if (USE_MOCK) {
      await mockDelay(200)
      const spaces = mockSpaces()
      const target = spaces.find((s) => s.id === id)
      if (!target) throw new Error('Espacio no encontrado')
      const next = spaces.filter((s) => s.id !== id)
      mockStore.set('spaces', next)
      mockSyncLane(target.laneId, next)
      return
    }

    const database = requireDb()
    const spaceRef = doc(database, SPACES, id)
    const snap = await getDoc(spaceRef)
    if (!snap.exists()) throw new Error('Espacio no encontrado')
    const { laneId } = snap.data() as ParkingSpace
    await deleteDoc(spaceRef)
    await syncLaneSpaceCountsRemote(laneId)
  },

  /**
   * Guarda el mapeo de espacios de una cámara: qué espacios monitorea y qué
   * región del fotograma ocupa cada uno (perfil, módulo 5.4).
   */
  async saveSpaceMapping(
    cameraId: string,
    mapping: { spaceId: string; roi: Roi | null }[],
    actorName?: string,
  ): Promise<void> {
    const lastUpdated = nowIso()

    if (USE_MOCK) {
      await mockDelay(250)
      const byId = new Map(mapping.map((m) => [m.spaceId, m.roi]))
      const next = mockSpaces().map((space) => {
        if (!byId.has(space.id)) return space
        const roi = byId.get(space.id)
        return roi
          ? { ...space, cameraId, roi: clampRoi(roi), lastUpdated }
          : { ...space, cameraId: undefined, roi: undefined, status: 'unknown' as SpaceStatus, lastUpdated }
      })
      mockStore.set('spaces', next)
      const laneId = next.find((s) => byId.has(s.id))?.laneId
      if (laneId) {
        mockSyncLane(laneId, next)
        await auditService.record(laneId, `Actualizó el mapeo de espacios de la cámara ${cameraId}.`, actorName)
      }
      return
    }

    const database = requireDb()
    const batch = writeBatch(database)
    for (const { spaceId, roi } of mapping) {
      batch.update(
        doc(database, SPACES, spaceId),
        roi
          ? { cameraId, roi: clampRoi(roi), lastUpdated }
          : { cameraId: null, roi: null, status: 'unknown', lastUpdated },
      )
    }
    await batch.commit()
  },

  /**
   * Contingencia manual (perfil, módulo 5.4): fija el estado de uno o varios
   * espacios a mano cuando la detección automática no está disponible.
   */
  async setManualStatus(
    spaceIds: string[],
    status: 'available' | 'occupied',
    actorName?: string,
  ): Promise<void> {
    if (spaceIds.length === 0) return
    const lastUpdated = nowIso()
    const patch = { status, source: 'manual' as const, isManualOverride: true, lastUpdated }

    if (USE_MOCK) {
      await mockDelay(200)
      const ids = new Set(spaceIds)
      const next = mockSpaces().map((s) => (ids.has(s.id) ? { ...s, ...patch } : s))
      mockStore.set('spaces', next)
      const laneId = next.find((s) => ids.has(s.id))?.laneId
      if (laneId) {
        mockSyncLane(laneId, next)
        await auditService.record(
          laneId,
          `Marcó ${spaceIds.length} espacio(s) como ${status === 'available' ? 'disponible' : 'ocupado'} (contingencia).`,
          actorName,
        )
      }
      return
    }

    const database = requireDb()
    const batch = writeBatch(database)
    spaceIds.forEach((id) => batch.update(doc(database, SPACES, id), patch))
    await batch.commit()

    const first = await getDoc(doc(database, SPACES, spaceIds[0]))
    if (first.exists()) {
      const { laneId } = first.data() as ParkingSpace
      await syncLaneSpaceCountsRemote(laneId)
      await auditService.record(
        laneId,
        `Marcó ${spaceIds.length} espacio(s) como ${status === 'available' ? 'disponible' : 'ocupado'} (contingencia).`,
        actorName,
      )
    }
  },

  async activateContingency(laneId: string, actorName?: string): Promise<void> {
    await this.updateLane(laneId, { status: 'contingency' })
    await auditService.record(laneId, 'Activó el modo de contingencia manual.', actorName)
  },

  /** Devuelve el carril al estado automático, recuperando lo detectado por la cámara */
  async restoreAutomatic(laneId: string, actorName?: string): Promise<void> {
    const lastUpdated = nowIso()

    if (USE_MOCK) {
      const next = mockSpaces().map((space) =>
        space.laneId === laneId
          ? {
              ...space,
              status: (space.detectedStatus ?? 'unknown') as SpaceStatus,
              source: 'vision' as const,
              isManualOverride: false,
              lastUpdated,
            }
          : space,
      )
      mockStore.set('spaces', next)
      mockSyncLane(laneId, next)
    } else {
      const database = requireDb()
      const spaces = await fetchSpacesRemote(laneId)
      const batch = writeBatch(database)
      spaces.forEach(({ id, data }) => {
        batch.update(doc(database, SPACES, id), {
          status: data.detectedStatus ?? 'unknown',
          source: 'vision',
          isManualOverride: false,
          lastUpdated,
        })
      })
      await batch.commit()
      await syncLaneSpaceCountsRemote(laneId)
    }

    await this.updateLane(laneId, { status: 'active' })
    await auditService.record(laneId, 'Restableció la detección automática por visión artificial.', actorName)
  },

  /* ------------------------------ Detección ------------------------------ */

  /**
   * Compatibilidad: aplica un conteo simple de vehículos (los primeros N
   * espacios quedan ocupados). Se conserva para fuentes de video sin mapeo
   * geométrico configurado.
   */
  async applyDetectedOccupancy(laneId: string, vehiclesDetected: number): Promise<void> {
    const lastUpdated = nowIso()

    if (USE_MOCK) {
      const spaces = mockSpaces()
      const own = spaces.filter((s) => s.laneId === laneId).sort((a, b) => a.number - b.number)
      if (own.length === 0) return
      const occupied = Math.min(vehiclesDetected, own.length)
      const occupiedIds = new Set(own.slice(0, occupied).map((s) => s.id))
      const next = spaces.map((space) =>
        space.laneId === laneId
          ? {
              ...space,
              status: (occupiedIds.has(space.id) ? 'occupied' : 'available') as SpaceStatus,
              detectedStatus: (occupiedIds.has(space.id) ? 'occupied' : 'available') as 'occupied' | 'available',
              source: 'vision' as const,
              lastUpdated,
            }
          : space,
      )
      mockStore.set('spaces', next)
      mockSyncLane(laneId, next)
      await analyticsRecord(laneId, occupied, own.length)
      return
    }

    const database = requireDb()
    const spaces = await fetchSpacesRemote(laneId)
    if (spaces.length === 0) return

    const occupied = Math.min(vehiclesDetected, spaces.length)
    const batch = writeBatch(database)
    spaces.forEach(({ id }, index) => {
      const status = index < occupied ? 'occupied' : 'available'
      batch.update(doc(database, SPACES, id), {
        status,
        detectedStatus: status,
        source: 'vision',
        lastUpdated,
      })
    })
    batch.update(doc(database, LANES, laneId), {
      availableSpaces: spaces.length - occupied,
      occupiedSpaces: occupied,
      updatedAt: lastUpdated,
    })
    await batch.commit()
    await analyticsRecord(laneId, occupied, spaces.length)
  },

  /**
   * Aplica las detecciones usando el mapeo geométrico de cada espacio
   * (mejora pedida en el manual técnico, sección 12.3). Si el carril todavía
   * no tiene regiones definidas, cae al conteo simple para no quedarse sin
   * información.
   */
  async applyDetections(input: ApplyDetectionsInput): Promise<ApplyDetectionsResult> {
    const { laneId, detections, options } = input
    const lastUpdated = nowIso()

    const spaces = USE_MOCK
      ? mockSpaces()
          .filter((s) => s.laneId === laneId)
          .sort((a, b) => a.number - b.number)
          .map((data) => ({ id: data.id, data }))
      : await fetchSpacesRemote(laneId)

    if (spaces.length === 0) {
      return { occupied: 0, available: 0, total: 0, perSpace: false, misplaced: 0 }
    }

    const mapped = spaces.filter(({ data }) => data.roi && (!input.cameraId || !data.cameraId || data.cameraId === input.cameraId))
    if (mapped.length === 0) {
      const vehicles = detections.filter((d) => d.confidence >= options.confidenceThreshold).length
      await this.applyDetectedOccupancy(laneId, vehicles)
      const occupied = Math.min(vehicles, spaces.length)
      return {
        occupied,
        available: spaces.length - occupied,
        total: spaces.length,
        perSpace: false,
        misplaced: 0,
      }
    }

    const rois: SpaceRoi[] = mapped.map(({ data }) => ({ spaceId: data.id, roi: data.roi! }))

    // Si el modelo fue entrenado sobre estacionamientos (PKLot), sus propias
    // clases dicen si el cajón está libre u ocupado y no hace falta geometría.
    const usesOccupancyClasses = detections.some((d) => occupancyFromClassName(d.className) !== null)
    const results = usesOccupancyClasses
      ? computeOccupancyFromClasses(rois, detections, options)
      : computeOccupancy(rois, detections, options)
    const findings = detectMisplaced(rois, detections, options)
    const byId = new Map(results.map((r) => [r.spaceId, r]))

    const isContingency = USE_MOCK
      ? mockLanes().find((l) => l.id === laneId)?.status === 'contingency'
      : ((await this.getById(laneId))?.status === 'contingency')

    const occupiedCount = results.filter((r) => r.occupied).length

    if (USE_MOCK) {
      const next = mockSpaces().map((space) => {
        const result = byId.get(space.id)
        if (!result) return space
        const detected = result.occupied ? 'occupied' : 'available'
        return {
          ...space,
          detectedStatus: detected as 'occupied' | 'available',
          confidence: result.confidence,
          // En contingencia la cámara sigue analizando, pero no pisa el estado manual
          ...(isContingency
            ? {}
            : { status: detected as SpaceStatus, source: 'vision' as const, isManualOverride: false, lastUpdated }),
        }
      })
      mockStore.set('spaces', next)
      mockSyncLane(laneId, next)
    } else {
      const database = requireDb()
      const batch = writeBatch(database)
      for (const { id } of mapped) {
        const result = byId.get(id)
        if (!result) continue
        const detected = result.occupied ? 'occupied' : 'available'
        batch.update(
          doc(database, SPACES, id),
          isContingency
            ? { detectedStatus: detected, confidence: result.confidence }
            : {
                status: detected,
                detectedStatus: detected,
                confidence: result.confidence,
                source: 'vision',
                isManualOverride: false,
                lastUpdated,
              },
        )
      }
      await batch.commit()
      await syncLaneSpaceCountsRemote(laneId)
    }

    let misplacedCreated = 0
    if (input.cameraId) {
      misplacedCreated = await misplacedService.reportFindings({
        laneId,
        laneName: input.laneName ?? '',
        cameraId: input.cameraId,
        findings,
        spaceLabels: Object.fromEntries(mapped.map(({ id, data }) => [id, data.label])),
      })
    }

    await analyticsRecord(laneId, occupiedCount, mapped.length)

    return {
      occupied: occupiedCount,
      available: mapped.length - occupiedCount,
      total: mapped.length,
      perSpace: true,
      misplaced: misplacedCreated,
    }
  },
}

/** Registra la muestra horaria de ocupación (alimenta estadísticas y reportes) */
async function analyticsRecord(laneId: string, occupied: number, total: number) {
  if (total <= 0) return
  const occupancyPct = Math.round((occupied / total) * 100)
  const hourStart = currentHourIso()

  if (USE_MOCK) {
    const history = mockStore.get('history')
    const index = history.findIndex((h) => h.laneId === laneId && h.hourStart === hourStart)
    if (index === -1) {
      mockStore.set('history', [...history, { laneId, hourStart, occupancyPct }])
    } else {
      const next = [...history]
      next[index] = {
        ...next[index],
        occupancyPct: Math.round(next[index].occupancyPct * 0.8 + occupancyPct * 0.2),
      }
      mockStore.set('history', next)
    }
    return
  }

  try {
    const database = requireDb()
    const id = `${laneId}_${hourStart}`
    await setDoc(
      doc(database, COLLECTIONS.history, id),
      { laneId, hourStart, occupancyPct },
      { merge: true },
    )
  } catch (error) {
    // El historial es secundario: si falla no interrumpe la detección
    console.warn('No se pudo registrar la muestra de ocupación:', error)
  }
}
