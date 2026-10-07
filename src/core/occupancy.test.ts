import { describe, expect, it } from 'vitest'
import type { Lane, OccupancySample } from '../types'
import {
  availabilityLevel,
  averageOccupancyByLane,
  demandByHour,
  filterLanes,
  isLaneOpen,
  occupancyRate,
  parseDayRange,
  peakHours,
  sortLanesByDistance,
} from './occupancy'

function lane(overrides: Partial<Lane>): Lane {
  return {
    id: 'lane',
    name: 'Carril Av. Heroínas',
    address: 'Av. Heroínas',
    latitude: -17.3928,
    longitude: -66.1569,
    status: 'active',
    totalSpaces: 10,
    availableSpaces: 4,
    occupiedSpaces: 6,
    ratePerHour: 3.5,
    currency: 'BOB',
    schedules: [
      { day: 'Lun-Vie', open: '08:00', close: '20:00' },
      { day: 'Sáb', open: '08:00', close: '13:00' },
    ],
    updatedAt: '2026-09-21T12:00:00Z',
    ...overrides,
  }
}

describe('horarios de atención', () => {
  it('interpreta los rangos de días', () => {
    expect(parseDayRange('Lun-Vie')).toEqual([1, 2, 3, 4, 5])
    expect(parseDayRange('Sáb')).toEqual([6])
    expect(parseDayRange('Lun-Dom')).toEqual([1, 2, 3, 4, 5, 6, 0])
    expect(parseDayRange('feriado')).toEqual([])
  })

  it('sabe si el carril está abierto', () => {
    const { schedules } = lane({})
    expect(isLaneOpen(schedules, new Date(2026, 8, 21, 10, 0))).toBe(true) // lunes 10:00
    expect(isLaneOpen(schedules, new Date(2026, 8, 21, 20, 0))).toBe(false) // lunes al cierre
    expect(isLaneOpen(schedules, new Date(2026, 8, 26, 12, 30))).toBe(true) // sábado 12:30
    expect(isLaneOpen(schedules, new Date(2026, 8, 27, 10, 0))).toBe(false) // domingo
  })
})

describe('filtrado de carriles para el conductor', () => {
  const lanes = [
    lane({ id: 'a', name: 'Carril Av. Heroínas', address: 'Av. Heroínas', availableSpaces: 3 }),
    lane({ id: 'b', name: 'Carril Calle España', address: 'Calle España', availableSpaces: 0, occupiedSpaces: 10 }),
    lane({ id: 'c', name: 'Carril Calle Sucre', address: 'Calle Sucre', status: 'inactive' }),
    lane({ id: 'd', name: 'Carril Calle Jordán', address: 'Calle Jordán', status: 'maintenance' }),
  ]

  it('excluye llenos, inactivos y en mantenimiento cuando se piden disponibles', () => {
    expect(filterLanes(lanes, { onlyAvailable: true }).map((l) => l.id)).toEqual(['a'])
  })

  it('nunca muestra carriles inactivos', () => {
    expect(filterLanes(lanes, {}).map((l) => l.id)).toEqual(['a', 'b', 'd'])
  })

  it('busca sin distinguir tildes ni mayúsculas', () => {
    expect(filterLanes(lanes, { search: 'HEROINAS' }).map((l) => l.id)).toEqual(['a'])
  })

  it('ordena por cercanía a la ubicación del conductor', () => {
    const near = lane({ id: 'near', latitude: -17.3936, longitude: -66.1571 })
    const far = lane({ id: 'far', latitude: -17.41, longitude: -66.13 })
    const origin = { latitude: -17.3936, longitude: -66.157 }
    expect(sortLanesByDistance([far, near], origin).map((l) => l.id)).toEqual(['near', 'far'])
    expect(filterLanes([far, near], { origin, maxDistanceKm: 1 }).map((l) => l.id)).toEqual(['near'])
  })
})

describe('tasa de ocupación', () => {
  it('calcula el porcentaje sobre la capacidad', () => {
    expect(occupancyRate(6, 10)).toBe(60)
    expect(occupancyRate(0, 0)).toBe(0)
  })

  it('clasifica el nivel de disponibilidad', () => {
    expect(availabilityLevel(lane({ availableSpaces: 5 }))).toBe('high')
    expect(availabilityLevel(lane({ availableSpaces: 2 }))).toBe('low')
    expect(availabilityLevel(lane({ availableSpaces: 0 }))).toBe('full')
    expect(availabilityLevel(lane({ status: 'maintenance' }))).toBe('unavailable')
  })
})

describe('análisis del historial', () => {
  const samples: OccupancySample[] = [
    { laneId: 'a', hourStart: new Date(2026, 8, 21, 10).toISOString(), occupancyPct: 80 },
    { laneId: 'a', hourStart: new Date(2026, 8, 22, 10).toISOString(), occupancyPct: 90 },
    { laneId: 'a', hourStart: new Date(2026, 8, 22, 15).toISOString(), occupancyPct: 40 },
    { laneId: 'b', hourStart: new Date(2026, 8, 22, 10).toISOString(), occupancyPct: 70 },
  ]

  it('promedia la ocupación por carril', () => {
    expect(averageOccupancyByLane(samples)).toEqual({ a: 70, b: 70 })
  })

  it('identifica las horas de mayor demanda', () => {
    expect(demandByHour(samples).map((h) => h.hour)).toEqual(['10:00', '15:00'])
    expect(peakHours(samples, 1)[0]).toMatchObject({ hour: '10:00', occupancy: 80 })
  })
})
