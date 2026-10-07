/**
 * Cálculos de ocupación, horarios y análisis histórico.
 * Código puro (sin React ni Firestore) para poder probarlo con Vitest.
 */

import type { Lane, LaneSchedule, LatLng, OccupancySample, ParkingSpace } from '../types'
import { getDistanceKm } from '../utils/cn'

/* ------------------------------- Ocupación ------------------------------- */

export function countSpaces(spaces: ParkingSpace[]) {
  const counts = { available: 0, occupied: 0, unknown: 0, total: spaces.length }
  for (const s of spaces) {
    if (s.status === 'available') counts.available++
    else if (s.status === 'occupied') counts.occupied++
    else counts.unknown++
  }
  return counts
}

/** Tasa de ocupación: espacios usados respecto de la capacidad (%) */
export function occupancyRate(occupied: number, total: number): number {
  return total > 0 ? Math.round((occupied / total) * 100) : 0
}

export function laneOccupancyRate(lane: Lane): number {
  return occupancyRate(lane.occupiedSpaces, lane.totalSpaces)
}

export type AvailabilityLevel = 'high' | 'low' | 'full' | 'unavailable'

export function availabilityLevel(lane: Lane): AvailabilityLevel {
  if (lane.status === 'inactive' || lane.status === 'maintenance') return 'unavailable'
  if (lane.availableSpaces === 0) return 'full'
  if (lane.totalSpaces > 0 && lane.availableSpaces / lane.totalSpaces <= 0.25) return 'low'
  return 'high'
}

/* ---------------------------- Filtro de carriles --------------------------- */

export interface LaneFilter {
  search?: string
  onlyAvailable?: boolean
  onlyOpen?: boolean
  maxDistanceKm?: number
  origin?: LatLng | null
  now?: Date
}

/** Filtra los carriles que se le muestran al conductor */
export function filterLanes(lanes: Lane[], filter: LaneFilter): Lane[] {
  const term = normalize(filter.search ?? '')
  return lanes.filter((lane) => {
    if (lane.status === 'inactive') return false
    if (term && !normalize(`${lane.name} ${lane.address}`).includes(term)) return false
    if (filter.onlyAvailable && (lane.availableSpaces <= 0 || lane.status === 'maintenance')) return false
    if (filter.onlyOpen && !isLaneOpen(lane.schedules, filter.now ?? new Date())) return false
    if (filter.maxDistanceKm !== undefined && filter.origin) {
      if (distanceTo(filter.origin, lane) > filter.maxDistanceKm) return false
    }
    return true
  })
}

export function distanceTo(origin: LatLng, lane: Lane): number {
  return getDistanceKm(origin.latitude, origin.longitude, lane.latitude, lane.longitude)
}

export function sortLanesByDistance(lanes: Lane[], origin: LatLng | null): Lane[] {
  if (!origin) return [...lanes]
  return [...lanes].sort((a, b) => distanceTo(origin, a) - distanceTo(origin, b))
}

/* -------------------------------- Horarios -------------------------------- */

const DAY_INDEX: Record<string, number> = {
  dom: 0,
  lun: 1,
  mar: 2,
  mie: 3,
  jue: 4,
  vie: 5,
  sab: 6,
}

export const DAY_OPTIONS = ['Lun-Vie', 'Lun-Sáb', 'Lun-Dom', 'Sáb', 'Dom', 'Sáb-Dom']

/** Convierte "Lun-Vie", "Sáb" o "Lun-Dom" en índices de día (0 = domingo) */
export function parseDayRange(day: string): number[] {
  const parts = normalize(day)
    .split('-')
    .map((p) => DAY_INDEX[p.trim().slice(0, 3)])
  if (parts.some((p) => p === undefined) || parts.length === 0) return []
  if (parts.length === 1) return [parts[0]]

  const [start, end] = parts
  const days: number[] = []
  // Semana que empieza en lunes: el domingo cuenta como 7 para el recorrido
  const from = start === 0 ? 7 : start
  const to = end === 0 ? 7 : end
  for (let d = from; d <= to; d++) days.push(d % 7)
  return days
}

export function isLaneOpen(schedules: LaneSchedule[], date: Date): boolean {
  const day = date.getDay()
  const minutes = date.getHours() * 60 + date.getMinutes()
  return schedules.some((s) => {
    if (!parseDayRange(s.day).includes(day)) return false
    return minutes >= toMinutes(s.open) && minutes < toMinutes(s.close)
  })
}

function toMinutes(hhmm: string): number {
  const [h, m] = (hhmm ?? '').split(':').map(Number)
  return (h || 0) * 60 + (m || 0)
}

/* ----------------------- Historial y agregaciones ------------------------ */

export function filterSamples(
  samples: OccupancySample[],
  laneIds: string[],
  periodDays: number,
  now = new Date(),
): OccupancySample[] {
  const from = now.getTime() - periodDays * 86400000
  const set = new Set(laneIds)
  return samples.filter((s) => set.has(s.laneId) && new Date(s.hourStart).getTime() >= from)
}

/** Tasa de ocupación promedio de cada carril */
export function averageOccupancyByLane(samples: OccupancySample[]): Record<string, number> {
  const acc: Record<string, { sum: number; n: number }> = {}
  for (const s of samples) {
    acc[s.laneId] ??= { sum: 0, n: 0 }
    acc[s.laneId].sum += s.occupancyPct
    acc[s.laneId].n++
  }
  return Object.fromEntries(
    Object.entries(acc).map(([laneId, v]) => [laneId, Math.round(v.sum / v.n)]),
  )
}

/** Ocupación promedio por hora del día (horas de mayor demanda) */
export function demandByHour(samples: OccupancySample[]) {
  const acc = new Map<number, { sum: number; n: number }>()
  for (const s of samples) {
    const hour = new Date(s.hourStart).getHours()
    const current = acc.get(hour) ?? { sum: 0, n: 0 }
    current.sum += s.occupancyPct
    current.n++
    acc.set(hour, current)
  }
  return [...acc.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([hour, v]) => {
      const occupancy = Math.round(v.sum / v.n)
      return {
        hour: `${String(hour).padStart(2, '0')}:00`,
        occupancy,
        available: 100 - occupancy,
      }
    })
}

export function peakHours(samples: OccupancySample[], top = 3) {
  return [...demandByHour(samples)].sort((a, b) => b.occupancy - a.occupancy).slice(0, top)
}

/** Matriz día de la semana × hora con la ocupación promedio */
export function occupancyHeatmap(samples: OccupancySample[]): Record<string, number> {
  const acc: Record<string, { sum: number; n: number }> = {}
  for (const s of samples) {
    const d = new Date(s.hourStart)
    const key = `${d.getDay()}-${d.getHours()}`
    acc[key] ??= { sum: 0, n: 0 }
    acc[key].sum += s.occupancyPct
    acc[key].n++
  }
  const result: Record<string, number> = {}
  for (const [key, v] of Object.entries(acc)) result[key] = Math.round(v.sum / v.n)
  return result
}

export function dailyTrend(samples: OccupancySample[]) {
  const acc = new Map<string, { sum: number; n: number; date: Date }>()
  for (const s of samples) {
    const d = new Date(s.hourStart)
    const key = d.toDateString()
    const current = acc.get(key) ?? { sum: 0, n: 0, date: d }
    current.sum += s.occupancyPct
    current.n++
    acc.set(key, current)
  }
  return [...acc.values()]
    .sort((a, b) => a.date.getTime() - b.date.getTime())
    .map((v) => ({
      day: v.date.toLocaleDateString('es-BO', { day: '2-digit', month: '2-digit' }),
      occupancy: Math.round(v.sum / v.n),
    }))
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
}
