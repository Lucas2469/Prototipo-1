/** Geolocalización y rutas (perfil, módulo 5.3) */

import type { LatLng } from '../types'
import { getDistanceKm } from '../utils/cn'

/**
 * Límite 6.2 del perfil: el alcance se restringe al municipio de Cercado.
 * Caja envolvente aproximada del municipio.
 */
export const CERCADO_BOUNDS = {
  south: -17.47,
  north: -17.32,
  west: -66.26,
  east: -66.08,
}

/** Plaza 14 de Septiembre — ubicación de referencia para pruebas sin GPS */
export const DEFAULT_LOCATION: LatLng = { latitude: -17.3936, longitude: -66.1571 }

export function isWithinCercado(latitude: number, longitude: number): boolean {
  return (
    latitude >= CERCADO_BOUNDS.south &&
    latitude <= CERCADO_BOUNDS.north &&
    longitude >= CERCADO_BOUNDS.west &&
    longitude <= CERCADO_BOUNDS.east
  )
}

export function distanceBetween(a: LatLng, b: LatLng): number {
  return getDistanceKm(a.latitude, a.longitude, b.latitude, b.longitude)
}

/** Longitud total de una polilínea [lat, lng][] en kilómetros */
export function polylineLengthKm(coords: [number, number][]): number {
  let total = 0
  for (let i = 1; i < coords.length; i++) {
    total += getDistanceKm(coords[i - 1][0], coords[i - 1][1], coords[i][0], coords[i][1])
  }
  return total
}

/** Ruta estimada en línea recta, cuando el servicio de rutas no responde */
export function estimatedRoute(from: LatLng, to: LatLng) {
  const distanceKm = distanceBetween(from, to) * 1.3
  return {
    coordinates: [
      [from.latitude, from.longitude],
      [to.latitude, to.longitude],
    ] as [number, number][],
    distanceKm,
    durationMin: (distanceKm / 18) * 60,
  }
}

export function formatDuration(minutes: number): string {
  if (minutes < 1) return 'menos de 1 min'
  if (minutes < 60) return `${Math.round(minutes)} min`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return `${h} h ${m} min`
}
