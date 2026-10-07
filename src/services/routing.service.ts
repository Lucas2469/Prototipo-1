/**
 * Trazado de rutas desde la ubicación del conductor hacia el carril elegido
 * (perfil, módulo 5.3). Usa el servicio público OSRM de OpenStreetMap; si no
 * responde, se dibuja una ruta estimada en línea recta.
 */

import { estimatedRoute } from '../core/geo'
import type { LatLng, RouteResult } from '../types'

const OSRM_URL = 'https://router.project-osrm.org/route/v1/driving'

interface OsrmResponse {
  code: string
  routes?: { distance: number; duration: number; geometry: { coordinates: [number, number][] } }[]
}

export async function traceRoute(from: LatLng, to: LatLng, timeoutMs = 7000): Promise<RouteResult> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const url = `${OSRM_URL}/${from.longitude},${from.latitude};${to.longitude},${to.latitude}?overview=full&geometries=geojson`

  try {
    const response = await fetch(url, { signal: controller.signal })
    if (!response.ok) throw new Error(`OSRM respondió ${response.status}`)
    const data = (await response.json()) as OsrmResponse
    const route = data.routes?.[0]
    if (data.code !== 'Ok' || !route) throw new Error('Sin ruta disponible')
    return {
      coordinates: route.geometry.coordinates.map(([lng, lat]) => [lat, lng]),
      distanceKm: route.distance / 1000,
      durationMin: route.duration / 60,
      source: 'osrm',
    }
  } catch {
    return { ...estimatedRoute(from, to), source: 'estimated' }
  } finally {
    clearTimeout(timer)
  }
}

/** Enlace para abrir la ruta en Google Maps (lo abre el propio conductor) */
export function externalDirectionsUrl(from: LatLng, to: LatLng): string {
  return `https://www.google.com/maps/dir/?api=1&origin=${from.latitude},${from.longitude}&destination=${to.latitude},${to.longitude}&travelmode=driving`
}
