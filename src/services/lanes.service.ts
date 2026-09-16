/**
 * Servicio de carriles — conectado a Firestore cuando Firebase está configurado
 * (VITE_FIREBASE_* en .env). Si no lo está, usa MOCK DATA en memoria como
 * respaldo para poder seguir desarrollando el frontend sin backend.
 */

import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import { db, isFirebaseConfigured } from '../config/firebase'
import { MOCK_LANES, getMockSpacesByLane } from '../mock/data'
import type {
  CreateLaneInput,
  CreateSpaceInput,
  Lane,
  LaneStatus,
  ParkingSpace,
  SpaceStatus,
  UpdateLaneInput,
  UpdateSpaceInput,
} from '../types'

// Se usa el respaldo mock solo si Firebase no está configurado (.env vacío).
// En cuanto haya credenciales válidas, este servicio habla directo con Firestore.
const USE_MOCK = !isFirebaseConfigured

const LANES_COLLECTION = 'lanes'
const SPACES_COLLECTION = 'spaces'

let mockLanesStore: Lane[] = [...MOCK_LANES]
const mockSpacesStore = new Map<string, ParkingSpace[]>()

function initSpacesStore() {
  mockSpacesStore.clear()
  for (const lane of MOCK_LANES) {
    mockSpacesStore.set(lane.id, getMockSpacesByLane(lane.id))
  }
}

initSpacesStore()

function delay(ms: number) {
  return new Promise((r) => setTimeout(r, ms))
}

function generateId(prefix: string) {
  return `${prefix}-${Date.now().toString(36)}`
}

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

function syncLaneSpaceCounts(laneId: string) {
  const laneIndex = mockLanesStore.findIndex((l) => l.id === laneId)
  if (laneIndex === -1) return

  const spaces = mockSpacesStore.get(laneId) ?? []
  const { available, occupied } = countByStatus(spaces)

  mockLanesStore[laneIndex] = {
    ...mockLanesStore[laneIndex],
    totalSpaces: spaces.length,
    availableSpaces: available,
    occupiedSpaces: occupied,
    updatedAt: new Date().toISOString(),
  }
}

function requireDb() {
  if (!db) throw new Error('Firestore no está configurado.')
  return db
}

/** Recalcula y guarda en Firestore los contadores de un carril a partir de sus espacios. */
async function syncLaneSpaceCountsRemote(laneId: string) {
  const database = requireDb()
  const spacesSnap = await getDocs(
    query(collection(database, SPACES_COLLECTION), where('laneId', '==', laneId)),
  )
  const spaces = spacesSnap.docs.map((d) => d.data() as ParkingSpace)
  const { available, occupied } = countByStatus(spaces)

  await updateDoc(doc(database, LANES_COLLECTION, laneId), {
    totalSpaces: spaces.length,
    availableSpaces: available,
    occupiedSpaces: occupied,
    updatedAt: new Date().toISOString(),
  })
}

export const lanesService = {
  async getAll(): Promise<Lane[]> {
    if (USE_MOCK) {
      await delay(400)
      return mockLanesStore.map((l) => ({ ...l }))
    }

    const database = requireDb()
    const snap = await getDocs(collection(database, LANES_COLLECTION))
    return snap.docs.map((d) => d.data() as Lane)
  },

  async getById(id: string): Promise<Lane | null> {
    if (USE_MOCK) {
      await delay(300)
      const lane = mockLanesStore.find((l) => l.id === id)
      return lane ? { ...lane } : null
    }

    const database = requireDb()
    const snap = await getDoc(doc(database, LANES_COLLECTION, id))
    return snap.exists() ? (snap.data() as Lane) : null
  },

  async getSpaces(laneId: string): Promise<ParkingSpace[]> {
    if (USE_MOCK) {
      await delay(300)
      return (mockSpacesStore.get(laneId) ?? []).map((s) => ({ ...s }))
    }

    const database = requireDb()
    const snap = await getDocs(
      query(collection(database, SPACES_COLLECTION), where('laneId', '==', laneId)),
    )
    return snap.docs
      .map((d) => d.data() as ParkingSpace)
      .sort((a, b) => a.number - b.number)
  },

  async createLane(input: CreateLaneInput): Promise<Lane> {
    if (USE_MOCK) {
      await delay(500)

      const id = generateId('lane')
      const lane: Lane = {
        id,
        name: input.name,
        address: input.address,
        latitude: input.latitude,
        longitude: input.longitude,
        status: input.status ?? 'active',
        totalSpaces: input.totalSpaces,
        availableSpaces: input.totalSpaces,
        occupiedSpaces: 0,
        ratePerHour: input.ratePerHour,
        currency: input.currency ?? 'BOB',
        schedules: input.schedules ?? [{ day: 'Lun-Vie', open: '08:00', close: '20:00' }],
        updatedAt: new Date().toISOString(),
      }

      mockLanesStore.push(lane)

      const spaces: ParkingSpace[] = Array.from({ length: input.totalSpaces }, (_, i) => ({
        id: generateId(`sp-${id}`),
        laneId: id,
        number: i + 1,
        label: String(i + 1).padStart(2, '0'),
        status: 'available' as SpaceStatus,
        lastUpdated: new Date().toISOString(),
      }))

      mockSpacesStore.set(id, spaces)
      syncLaneSpaceCounts(id)

      const created = mockLanesStore.find((l) => l.id === id)!
      return { ...created }
    }

    const database = requireDb()
    const laneRef = doc(collection(database, LANES_COLLECTION))
    const lane: Lane = {
      id: laneRef.id,
      name: input.name,
      address: input.address,
      latitude: input.latitude,
      longitude: input.longitude,
      status: input.status ?? 'active',
      totalSpaces: input.totalSpaces,
      availableSpaces: input.totalSpaces,
      occupiedSpaces: 0,
      ratePerHour: input.ratePerHour,
      currency: input.currency ?? 'BOB',
      schedules: input.schedules ?? [{ day: 'Lun-Vie', open: '08:00', close: '20:00' }],
      updatedAt: new Date().toISOString(),
    }

    const batch = writeBatch(database)
    batch.set(laneRef, lane)

    for (let i = 0; i < input.totalSpaces; i++) {
      const spaceRef = doc(collection(database, SPACES_COLLECTION))
      const space: ParkingSpace = {
        id: spaceRef.id,
        laneId: laneRef.id,
        number: i + 1,
        label: String(i + 1).padStart(2, '0'),
        status: 'available',
        lastUpdated: new Date().toISOString(),
      }
      batch.set(spaceRef, space)
    }

    await batch.commit()
    return lane
  },

  async updateLane(id: string, input: UpdateLaneInput): Promise<Lane> {
    if (USE_MOCK) {
      await delay(500)

      const index = mockLanesStore.findIndex((l) => l.id === id)
      if (index === -1) throw new Error('Carril no encontrado')

      const current = mockLanesStore[index]
      const updated: Lane = {
        ...current,
        ...input,
        updatedAt: new Date().toISOString(),
      }

      mockLanesStore[index] = updated

      if (input.totalSpaces !== undefined && input.totalSpaces !== current.totalSpaces) {
        const spaces = mockSpacesStore.get(id) ?? []
        if (input.totalSpaces > spaces.length) {
          const newSpaces = Array.from(
            { length: input.totalSpaces - spaces.length },
            (_, i) => ({
              id: generateId(`sp-${id}`),
              laneId: id,
              number: spaces.length + i + 1,
              label: String(spaces.length + i + 1).padStart(2, '0'),
              status: 'available' as SpaceStatus,
              lastUpdated: new Date().toISOString(),
            }),
          )
          mockSpacesStore.set(id, [...spaces, ...newSpaces])
        } else if (input.totalSpaces < spaces.length) {
          mockSpacesStore.set(id, spaces.slice(0, input.totalSpaces))
        }
        syncLaneSpaceCounts(id)
      }

      return { ...mockLanesStore[index] }
    }

    const database = requireDb()
    const laneRef = doc(database, LANES_COLLECTION, id)
    const updatedAt = new Date().toISOString()
    await updateDoc(laneRef, { ...input, updatedAt })

    const snap = await getDoc(laneRef)
    if (!snap.exists()) throw new Error('Carril no encontrado')
    return snap.data() as Lane
  },

  async deleteLane(id: string): Promise<void> {
    if (USE_MOCK) {
      await delay(400)
      mockLanesStore = mockLanesStore.filter((l) => l.id !== id)
      mockSpacesStore.delete(id)
      return
    }

    const database = requireDb()
    const spacesSnap = await getDocs(
      query(collection(database, SPACES_COLLECTION), where('laneId', '==', id)),
    )

    const batch = writeBatch(database)
    spacesSnap.docs.forEach((d) => batch.delete(d.ref))
    batch.delete(doc(database, LANES_COLLECTION, id))
    await batch.commit()
  },

  async setLaneStatus(id: string, status: LaneStatus): Promise<Lane> {
    return this.updateLane(id, { status })
  },

  async createSpace(input: CreateSpaceInput): Promise<ParkingSpace> {
    if (USE_MOCK) {
      await delay(400)

      const lane = mockLanesStore.find((l) => l.id === input.laneId)
      if (!lane) throw new Error('Carril no encontrado')

      const spaces = mockSpacesStore.get(input.laneId) ?? []
      const space: ParkingSpace = {
        id: generateId(`sp-${input.laneId}`),
        laneId: input.laneId,
        number: input.number,
        label: input.label,
        status: input.status ?? 'available',
        lastUpdated: new Date().toISOString(),
      }

      mockSpacesStore.set(input.laneId, [...spaces, space])
      syncLaneSpaceCounts(input.laneId)

      return { ...space }
    }

    const database = requireDb()
    const laneSnap = await getDoc(doc(database, LANES_COLLECTION, input.laneId))
    if (!laneSnap.exists()) throw new Error('Carril no encontrado')

    const spaceRef = doc(collection(database, SPACES_COLLECTION))
    const space: ParkingSpace = {
      id: spaceRef.id,
      laneId: input.laneId,
      number: input.number,
      label: input.label,
      status: input.status ?? 'available',
      lastUpdated: new Date().toISOString(),
    }

    await setDoc(spaceRef, space)
    await syncLaneSpaceCountsRemote(input.laneId)

    return space
  },

  async updateSpace(id: string, input: UpdateSpaceInput): Promise<ParkingSpace> {
    if (USE_MOCK) {
      await delay(400)

      for (const [laneId, spaces] of mockSpacesStore.entries()) {
        const index = spaces.findIndex((s) => s.id === id)
        if (index === -1) continue

        const updated: ParkingSpace = {
          ...spaces[index],
          ...input,
          lastUpdated: new Date().toISOString(),
          isManualOverride: input.isManualOverride ?? input.status !== undefined,
        }

        const next = [...spaces]
        next[index] = updated
        mockSpacesStore.set(laneId, next)
        syncLaneSpaceCounts(laneId)

        return { ...updated }
      }

      throw new Error('Espacio no encontrado')
    }

    const database = requireDb()
    const spaceRef = doc(database, SPACES_COLLECTION, id)
    const existingSnap = await getDoc(spaceRef)
    if (!existingSnap.exists()) throw new Error('Espacio no encontrado')

    const existing = existingSnap.data() as ParkingSpace
    const lastUpdated = new Date().toISOString()
    const patch = {
      ...input,
      lastUpdated,
      isManualOverride: input.isManualOverride ?? input.status !== undefined,
    }

    await updateDoc(spaceRef, patch)
    await syncLaneSpaceCountsRemote(existing.laneId)

    return { ...existing, ...patch }
  },

  async deleteSpace(id: string): Promise<void> {
    if (USE_MOCK) {
      await delay(400)

      for (const [laneId, spaces] of mockSpacesStore.entries()) {
        const filtered = spaces.filter((s) => s.id !== id)
        if (filtered.length === spaces.length) continue

        mockSpacesStore.set(laneId, filtered)
        syncLaneSpaceCounts(laneId)
        return
      }

      throw new Error('Espacio no encontrado')
    }

    const database = requireDb()
    const spaceRef = doc(database, SPACES_COLLECTION, id)
    const existingSnap = await getDoc(spaceRef)
    if (!existingSnap.exists()) throw new Error('Espacio no encontrado')

    const { laneId } = existingSnap.data() as ParkingSpace
    await deleteDoc(spaceRef)
    await syncLaneSpaceCountsRemote(laneId)
  },

  /**
   * Aplica un conteo de vehículos detectados (por una cámara, en vivo o por
   * archivo) a un carril: marca esa cantidad de espacios como "occupied"
   * (los primeros por número) y el resto como "available". Es la misma
   * estrategia simple que usa vision/detect.py, pero utilizable desde el
   * propio frontend (por ejemplo, desde una detección hecha en el navegador
   * con TensorFlow.js).
   */
  async applyDetectedOccupancy(laneId: string, vehiclesDetected: number): Promise<void> {
    if (USE_MOCK) {
      const spaces = mockSpacesStore.get(laneId) ?? []
      if (spaces.length === 0) return

      const occupied = Math.min(vehiclesDetected, spaces.length)
      const sorted = [...spaces].sort((a, b) => a.number - b.number)
      const updated = sorted.map((space, index) => ({
        ...space,
        status: (index < occupied ? 'occupied' : 'available') as SpaceStatus,
        lastUpdated: new Date().toISOString(),
      }))

      mockSpacesStore.set(laneId, updated)
      syncLaneSpaceCounts(laneId)
      return
    }

    const database = requireDb()
    const spacesSnap = await getDocs(
      query(collection(database, SPACES_COLLECTION), where('laneId', '==', laneId)),
    )
    const spaces = spacesSnap.docs
      .map((d) => ({ ref: d.ref, data: d.data() as ParkingSpace }))
      .sort((a, b) => a.data.number - b.data.number)

    if (spaces.length === 0) return

    const occupied = Math.min(vehiclesDetected, spaces.length)
    const lastUpdated = new Date().toISOString()

    const batch = writeBatch(database)
    spaces.forEach(({ ref }, index) => {
      batch.update(ref, {
        status: index < occupied ? 'occupied' : 'available',
        lastUpdated,
      })
    })
    batch.update(doc(database, LANES_COLLECTION, laneId), {
      availableSpaces: spaces.length - occupied,
      occupiedSpaces: occupied,
      updatedAt: lastUpdated,
    })
    await batch.commit()
  },
}
