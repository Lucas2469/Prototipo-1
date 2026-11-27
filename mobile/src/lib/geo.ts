import type { Availability, Lane, LatLng } from '../types'

/** Plaza 14 de Septiembre (Cochabamba): punto de referencia cuando no hay GPS */
export const DEFAULT_LOCATION: LatLng = { latitude: -17.3936, longitude: -66.1571 }

export function distanceKm(a: LatLng, b: LatLng): number {
  const R = 6371
  const rad = (d: number) => (d * Math.PI) / 180
  const dLat = rad(b.latitude - a.latitude)
  const dLon = rad(b.longitude - a.longitude)
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(dLon / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function formatDistance(km: number): string {
  return km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(1)} km`
}

export function availability(lane: Lane): Availability {
  if (lane.status === 'inactive' || lane.status === 'maintenance') return 'unavailable'
  if (lane.availableSpaces === 0) return 'full'
  if (lane.totalSpaces > 0 && lane.availableSpaces / lane.totalSpaces <= 0.25) return 'low'
  return 'high'
}

export function sortByDistance(lanes: Lane[], origin: LatLng | null): Lane[] {
  if (!origin) return lanes
  return [...lanes].sort((a, b) => distanceKm(origin, a) - distanceKm(origin, b))
}
