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
  deleteField,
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
import { boundingRoi, classifySpaces, TriStateSmoother, type SpaceReading3 } from '../core/occupancyEngine'
import { fuseObservations, viewFor, type CameraObservation } from '../core/spaceViews'
import { ChangeGate } from '../core/stability'
import {
  clampRoi,
  computeOccupancyFromClasses,
  detectMisplaced,
  vehicleDetections,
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
      else if (space.status === 'unknown') acc.unknown++
      return acc
    },
    { available: 0, occupied: 0, unknown: 0 },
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
  const { available, occupied, unknown } = countByStatus(own)
  mockStore.set(
    'lanes',
    mockLanes().map((lane) =>
      lane.id === laneId
        ? {
            ...lane,
            totalSpaces: own.length,
            availableSpaces: available,
            occupiedSpaces: occupied,
            unknownSpaces: unknown,
            updatedAt: nowIso(),
          }
        : lane,
    ),
  )
}

/* --------------------------- Firestore helpers --------------------------- */

/**
 * Protección contra datos malos entre el modelo y la base:
 *  - la histéresis evita que un cajón parpadee por una lectura aislada;
 *  - la compuerta evita escribir si nada cambió (el plan gratuito de Firestore
 *    permite 20 000 escrituras al día: 11 escrituras cada 3 s las agotarían
 *    en menos de una hora);
 *  - la caché evita releer los cajones del carril en cada ciclo.
 */
const laneStabilizers = new Map<string, { smoother: TriStateSmoother; gate: ChangeGate }>()
const SPACES_CACHE_MS = 30_000
const spacesCache = new Map<string, { at: number; value: { id: string; data: ParkingSpace }[] }>()

function stabilizerFor(laneId: string, cameraId = '') {
  // Una histéresis por cámara: dos cámaras del mismo carril no deben mezclar sus votos
  const key = `${laneId}:${cameraId}`
  let entry = laneStabilizers.get(key)
  if (!entry) {
    entry = { smoother: new TriStateSmoother(), gate: new ChangeGate(60_000) }
    laneStabilizers.set(key, entry)
  }
  return entry
}

async function fetchSpacesCached(laneId: string): Promise<{ id: string; data: ParkingSpace }[]> {
  const hit = spacesCache.get(laneId)
  if (hit && Date.now() - hit.at < SPACES_CACHE_MS) return hit.value
  const value = await fetchSpacesRemote(laneId)
  spacesCache.set(laneId, { at: Date.now(), value })
  return value
}

/** Olvida lo aprendido de un carril (al cambiar el mapeo o detener la detección) */
export function resetLaneStabilizer(laneId: string): void {
  laneStabilizers.delete(laneId)
  spacesCache.delete(laneId)
}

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
  const { available, occupied, unknown } = countByStatus(spaces)

  await updateDoc(doc(database, LANES, laneId), {
    totalSpaces: spaces.length,
    availableSpaces: available,
    occupiedSpaces: occupied,
    unknownSpaces: unknown,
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
  /**
   * Espacios que la cámara está viendo bien ahora (cámara que gira o dron):
   * solo esos cambian de estado; los demás conservan el último.
   */
  visibleSpaceIds?: ReadonlySet<string>
  /** No reportar mal estacionados aquí: lo decide el seguimiento en el tiempo (minutos quieto) */
  skipMisplaced?: boolean
  /** Vista cenital (dron o cámara en el techo): la huella es toda la caja y no hay oclusión */
  topDown?: boolean
}

export interface ApplyDetectionsResult {
  occupied: number
  available: number
  /** Cajones que la cámara no puede verificar (tapados, a medias o invadidos) */
  unknown: number
  total: number
  /** true si hay cajones mapeados para esta cámara; false si no se escribió nada por falta de mapeo */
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
    // Los cajones nuevos quedan SIN región: se mapean en «Cámaras → Mapeo» (antes se repartían al azar)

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
          const added = Array.from({ length: input.totalSpaces - own.length }, (_, i) => {
            const number = own.length + i + 1
            return {
              id: generateId('sp'),
              laneId: id,
              number,
              label: String(number).padStart(2, '0'),
              status: 'unknown' as SpaceStatus,
              lastUpdated: updatedAt,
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
        for (let i = existing.length; i < input.totalSpaces; i++) {
          const spaceRef = doc(collection(database, SPACES))
          batch.set(spaceRef, {
            id: spaceRef.id,
            laneId: id,
            number: i + 1,
            label: String(i + 1).padStart(2, '0'),
            status: 'unknown',
            lastUpdated: updatedAt,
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
      const space: ParkingSpace = {
        id: generateId('sp'),
        laneId: input.laneId,
        number: input.number,
        label: input.label,
        zone: input.zone?.trim() || undefined,
        status: input.status ?? 'unknown',
        lastUpdated,
        // Sin región inventada: el cajón queda sin mapear hasta que se dibuje (o se proponga y se revise)
        // en «Cámaras → Mapeo». Antes se le daba un rectángulo repartido al azar y la cámara lo juzgaba igual.
      }
      const next = [...spaces, space]
      mockStore.set('spaces', next)
      mockSyncLane(input.laneId, next)
      return space
    }

    const database = requireDb()
    const laneSnap = await getDoc(doc(database, LANES, input.laneId))
    if (!laneSnap.exists()) throw new Error('Carril no encontrado')

    const spaceRef = doc(collection(database, SPACES))
    const space: ParkingSpace = {
      id: spaceRef.id,
      laneId: input.laneId,
      number: input.number,
      label: input.label,
      zone: input.zone?.trim() || undefined,
      status: input.status ?? 'unknown',
      lastUpdated,
      // Sin región inventada: queda sin mapear hasta que se dibuje en «Cámaras → Mapeo»
    }
    await setDoc(spaceRef, stripUndefined(space))
    await syncLaneSpaceCountsRemote(input.laneId)
    return space
  },

  async updateSpace(id: string, input: UpdateSpaceInput): Promise<ParkingSpace> {
    const lastUpdated = nowIso()
    const patch = stripUndefined({
      ...(input.label !== undefined && { label: input.label }),
      ...(input.zone !== undefined && { zone: input.zone.trim() }),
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
    mapping: {
      spaceId: string
      roi: Roi | null
      /** El espacio ya tenía un polígono y su región no cambió: se conserva el polígono exacto */
      keepPolygon?: boolean
      /** Mapeo propuesto automáticamente y aún sin revisar */
      proposed?: boolean
    }[],
    actorName?: string,
  ): Promise<void> {
    const lastUpdated = nowIso()

    /**
     * Varias cámaras: si el cajón no tiene dueño o es de esta cámara, se escribe la vista principal
     * (como siempre). Si ya es de OTRA cámara, la región se guarda como vista adicional
     * (`views.<cámara>`) y no se le quita el cajón a la otra. Al desmarcarlo, si esta cámara era la
     * dueña y otra cámara también lo ve, esa otra pasa a ser la dueña.
     */
    const plan = (space: ParkingSpace | undefined, item: (typeof mapping)[number]) => {
      const owner = space?.cameraId
      const isPrimary = !owner || owner === cameraId
      if (item.roi) {
        return isPrimary
          ? { kind: 'primary' as const, roi: clampRoi(item.roi) }
          : { kind: 'view' as const, roi: clampRoi(item.roi) }
      }
      if (!isPrimary) return { kind: 'dropView' as const }
      const heir = Object.entries(space?.views ?? {}).find(([id, v]) => id !== cameraId && (v.roi || (v.polygon?.length ?? 0) >= 3))
      return heir ? { kind: 'promote' as const, heirId: heir[0], heir: heir[1] } : { kind: 'clear' as const }
    }

    if (USE_MOCK) {
      await mockDelay(250)
      const byId = new Map(mapping.map((m) => [m.spaceId, m]))
      const next = mockSpaces().map((space) => {
        const item = byId.get(space.id)
        if (!item) return space
        const action = plan(space, item)
        const views = { ...(space.views ?? {}) }
        const observations = { ...(space.observations ?? {}) }
        switch (action.kind) {
          case 'primary':
            return {
              ...space,
              cameraId,
              roi: action.roi,
              polygon: item.keepPolygon ? space.polygon : undefined,
              mappingStatus: item.proposed ? ('proposed' as const) : ('confirmed' as const),
              lastUpdated,
            }
          case 'view':
            views[cameraId] = { roi: action.roi, ...(item.keepPolygon && space.views?.[cameraId]?.polygon ? { polygon: space.views[cameraId].polygon } : {}) }
            return { ...space, views, lastUpdated }
          case 'dropView':
            delete views[cameraId]
            delete observations[cameraId]
            return { ...space, views, observations, lastUpdated }
          case 'promote':
            delete views[action.heirId]
            delete observations[cameraId]
            return { ...space, cameraId: action.heirId, roi: action.heir.roi, polygon: action.heir.polygon, views, observations, lastUpdated }
          default:
            delete observations[cameraId]
            return { ...space, cameraId: undefined, roi: undefined, polygon: undefined, mappingStatus: undefined, observations, status: 'unknown' as SpaceStatus, lastUpdated }
        }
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
    // Se lee cada cajón para saber de quién es (pocas lecturas: solo los cajones que se guardan)
    const current = await Promise.all(
      mapping.map(async (item) => {
        const snap = await getDoc(doc(database, SPACES, item.spaceId))
        return snap.exists() ? ({ ...(snap.data() as ParkingSpace), id: snap.id }) : undefined
      }),
    )
    const batch = writeBatch(database)
    mapping.forEach((item, index) => {
      const space = current[index]
      const action = plan(space, item)
      const ref = doc(database, SPACES, item.spaceId)
      switch (action.kind) {
        case 'primary':
          batch.update(ref, {
            cameraId,
            roi: action.roi,
            mappingStatus: item.proposed ? 'proposed' : 'confirmed',
            // Si la región cambió, el polígono viejo ya no coincide: se descarta para que el motor use el rectángulo nuevo
            ...(item.keepPolygon ? {} : { polygon: deleteField() }),
            lastUpdated,
          })
          break
        case 'view':
          batch.update(ref, {
            [`views.${cameraId}.roi`]: action.roi,
            ...(item.keepPolygon ? {} : { [`views.${cameraId}.polygon`]: deleteField() }),
            lastUpdated,
          })
          break
        case 'dropView':
          batch.update(ref, { [`views.${cameraId}`]: deleteField(), [`observations.${cameraId}`]: deleteField(), lastUpdated })
          break
        case 'promote':
          batch.update(ref, {
            cameraId: action.heirId,
            roi: action.heir.roi ?? null,
            polygon: action.heir.polygon ?? deleteField(),
            [`views.${action.heirId}`]: deleteField(),
            [`observations.${cameraId}`]: deleteField(),
            lastUpdated,
          })
          break
        default:
          batch.update(ref, {
            cameraId: null,
            roi: null,
            polygon: deleteField(),
            mappingStatus: deleteField(),
            [`observations.${cameraId}`]: deleteField(),
            status: 'unknown',
            lastUpdated,
          })
      }
    })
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
   * Aplica las detecciones usando el mapeo geométrico de cada espacio, con
   * tres estados (libre, ocupado, indeterminado): ver core/occupancyEngine.ts.
   * Sin cajones mapeados NO se escribe nada: antes se marcaban ocupados los
   * primeros N cajones según cuántos autos se veían, lo que mostraba datos falsos.
   */
  async applyDetections(input: ApplyDetectionsInput): Promise<ApplyDetectionsResult> {
    const { laneId, detections, options } = input
    const lastUpdated = nowIso()

    const spaces = USE_MOCK
      ? mockSpaces()
          .filter((s) => s.laneId === laneId)
          .sort((a, b) => a.number - b.number)
          .map((data) => ({ id: data.id, data }))
      : await fetchSpacesCached(laneId)

    const empty: ApplyDetectionsResult = { occupied: 0, available: 0, unknown: 0, total: 0, perSpace: false, misplaced: 0 }
    if (spaces.length === 0) return empty

    // Región de cada cajón EN ESTA CÁMARA (vista principal o vista adicional): ver core/spaceViews.ts
    const allMapped = spaces
      .map(({ id, data }) => ({ id, data, view: viewFor(data, input.cameraId) }))
      .filter((s): s is { id: string; data: ParkingSpace; view: NonNullable<ReturnType<typeof viewFor>> } => !!s.view)
    const mapped = input.visibleSpaceIds ? allMapped.filter(({ data }) => input.visibleSpaceIds!.has(data.id)) : allMapped
    if (input.visibleSpaceIds && allMapped.length > 0 && mapped.length === 0) {
      // La cámara no está viendo ningún cajón mapeado: no se cambia nada
      return { ...empty, perSpace: true }
    }
    // Sin cajones mapeados no se inventa la ocupación
    if (mapped.length === 0) return empty

    // Rectángulo de cada cajón (los de contorno usan su rectángulo envolvente) para el modelo PKLot y el aviso de mal estacionado
    const rois: SpaceRoi[] = mapped.map(({ data, view }) => ({ spaceId: data.id, roi: view.roi ?? boundingRoi(view.polygon!) }))

    // Si el modelo fue entrenado sobre estacionamientos (PKLot), sus propias
    // clases dicen si el cajón está libre u ocupado y no hace falta geometría.
    const usesOccupancyClasses = detections.some((d) => occupancyFromClassName(d.className) !== null)
    const readings: SpaceReading3[] = usesOccupancyClasses
      ? computeOccupancyFromClasses(rois, detections, options).map((r) => ({
          spaceId: r.spaceId,
          state: r.occupied ? ('occupied' as const) : ('free' as const),
          confidence: r.confidence,
          reason: 'clase del modelo de estacionamiento',
        }))
      : classifySpaces(
          mapped.map(({ data, view }) => ({ spaceId: data.id, roi: view.roi, polygon: view.polygon })),
          vehicleDetections(detections, options),
          { confidenceThreshold: options.confidenceThreshold, occupiedCover: options.overlapThreshold, topDown: !!input.topDown },
        )
    const findings = input.skipMisplaced ? [] : detectMisplaced(rois, detections, options)
    // Histéresis: solo cambian de estado las lecturas confirmadas varias veces
    const { smoother, gate } = stabilizerFor(laneId, input.cameraId)
    const own = smoother.update(readings)
    // Varias cámaras: el estado del cajón sale de fusionar la lectura de esta cámara con las
    // lecturas recientes de las demás (guardadas en `observations`). Por cajón, sin dobles conteos.
    const nowMs = Date.now()
    const observationOf = new Map<string, CameraObservation>()
    const stable = own.map((reading) => {
      if (!input.cameraId) return reading
      const space = mapped.find((m) => m.id === reading.spaceId)?.data
      const mine: CameraObservation = { state: reading.state, confidence: reading.confidence, reason: reading.reason, atMs: nowMs }
      observationOf.set(reading.spaceId, mine)
      const fused = fuseObservations({ ...(space?.observations ?? {}), [input.cameraId]: mine }, nowMs)
      return { ...reading, state: fused.state, confidence: fused.confidence, reason: fused.reason }
    })
    const byId = new Map(stable.map((r) => [r.spaceId, r]))
    const mustWrite = gate.shouldWrite(stable.map((r) => ({ spaceId: r.spaceId, occupied: r.state === 'occupied', confidence: r.confidence, state: r.state })))

    const isContingency = !mustWrite
      ? false
      : USE_MOCK
        ? mockLanes().find((l) => l.id === laneId)?.status === 'contingency'
        : (await this.getById(laneId))?.status === 'contingency'

    const occupiedCount = stable.filter((r) => r.state === 'occupied').length
    const freeCount = stable.filter((r) => r.state === 'free').length
    const unknownCount = stable.filter((r) => r.state === 'unknown').length
    const toStatus = (state: SpaceReading3['state']): SpaceStatus =>
      state === 'occupied' ? 'occupied' : state === 'free' ? 'available' : 'unknown'

    if (!mustWrite) {
      // Nada cambió: se conserva lo ya guardado y no se gasta cuota
    } else if (USE_MOCK) {
      const next = mockSpaces().map((space) => {
        const result = byId.get(space.id)
        if (!result) return space
        const status = toStatus(result.state)
        return {
          ...space,
          // «Indeterminado» no pisa el último estado detectado con certeza
          ...(status !== 'unknown' && { detectedStatus: status as 'occupied' | 'available' }),
          confidence: result.confidence,
          statusReason: result.reason,
          ...(input.cameraId && observationOf.has(space.id)
            ? { observations: { ...(space.observations ?? {}), [input.cameraId]: observationOf.get(space.id)! } }
            : {}),
          // En contingencia la cámara sigue analizando, pero no pisa el estado manual
          ...(isContingency ? {} : { status, source: 'vision' as const, isManualOverride: false, lastUpdated }),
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
        const status = toStatus(result.state)
        // «Indeterminado» no pisa el último estado detectado con certeza
        const detected = status !== 'unknown' ? { detectedStatus: status } : {}
        // Lectura de ESTA cámara (las demás cámaras escriben la suya en su propia clave)
        const observation =
          input.cameraId && observationOf.has(id) ? { [`observations.${input.cameraId}`]: observationOf.get(id)! } : {}
        batch.update(
          doc(database, SPACES, id),
          isContingency
            ? { ...detected, ...observation, confidence: result.confidence, statusReason: result.reason }
            : {
                status,
                ...detected,
                ...observation,
                confidence: result.confidence,
                statusReason: result.reason,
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

    if (mustWrite && mapped.length === allMapped.length) await analyticsRecord(laneId, occupiedCount, mapped.length)

    return {
      occupied: occupiedCount,
      available: freeCount,
      unknown: unknownCount,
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
