/**
 * Servicio de carriles — preparado para Firestore.
 * Actualmente usa MOCK DATA en memoria cuando no hay backend disponible.
 */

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

const USE_MOCK = true // Cambiar a false cuando Firestore esté conectado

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

export const lanesService = {
  async getAll(): Promise<Lane[]> {
    if (USE_MOCK) {
      await delay(400)
      return mockLanesStore.map((l) => ({ ...l }))
    }
    return []
  },

  async getById(id: string): Promise<Lane | null> {
    if (USE_MOCK) {
      await delay(300)
      const lane = mockLanesStore.find((l) => l.id === id)
      return lane ? { ...lane } : null
    }
    return null
  },

  async getSpaces(laneId: string): Promise<ParkingSpace[]> {
    if (USE_MOCK) {
      await delay(300)
      return (mockSpacesStore.get(laneId) ?? []).map((s) => ({ ...s }))
    }
    return []
  },

  async createLane(input: CreateLaneInput): Promise<Lane> {
    if (!USE_MOCK) throw new Error('Backend no disponible')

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
  },

  async updateLane(id: string, input: UpdateLaneInput): Promise<Lane> {
    if (!USE_MOCK) throw new Error('Backend no disponible')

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
  },

  async deleteLane(id: string): Promise<void> {
    if (!USE_MOCK) throw new Error('Backend no disponible')

    await delay(400)
    mockLanesStore = mockLanesStore.filter((l) => l.id !== id)
    mockSpacesStore.delete(id)
  },

  async setLaneStatus(id: string, status: LaneStatus): Promise<Lane> {
    return this.updateLane(id, { status })
  },

  async createSpace(input: CreateSpaceInput): Promise<ParkingSpace> {
    if (!USE_MOCK) throw new Error('Backend no disponible')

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
  },

  async updateSpace(id: string, input: UpdateSpaceInput): Promise<ParkingSpace> {
    if (!USE_MOCK) throw new Error('Backend no disponible')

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
  },

  async deleteSpace(id: string): Promise<void> {
    if (!USE_MOCK) throw new Error('Backend no disponible')

    await delay(400)

    for (const [laneId, spaces] of mockSpacesStore.entries()) {
      const filtered = spaces.filter((s) => s.id !== id)
      if (filtered.length === spaces.length) continue

      mockSpacesStore.set(laneId, filtered)
      syncLaneSpaceCounts(laneId)
      return
    }

    throw new Error('Espacio no encontrado')
  },
}
