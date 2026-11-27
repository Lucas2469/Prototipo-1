/**
 * Búsqueda de lugares (geocodificación) con OpenStreetMap / Nominatim.
 * Piezas puras: armar la consulta, leer la respuesta y reconocer coordenadas
 * escritas a mano. El acceso a la red está en services/geocoding.service.ts.
 */

import type { LatLng } from '../types'
import { CERCADO_BOUNDS } from './geo'

export interface Place extends LatLng {
  /** Texto corto para mostrar en la lista y poner en el campo de dirección */
  label: string
  /** Texto completo de OpenStreetMap (para el detalle) */
  detail?: string
  /** De dónde salió el resultado */
  source: 'osm' | 'lane' | 'coords'
}

export interface NominatimItem {
  lat?: string
  lon?: string
  display_name?: string
  name?: string
  address?: Record<string, string | undefined>
}

const NOMINATIM = 'https://nominatim.openstreetmap.org'

/** Dirección corta: «Av. Heroínas, Cercado» en lugar de los 8 niveles administrativos de OSM */
export function shortLabel(item: NominatimItem): string {
  const a = item.address ?? {}
  const street = a.road ?? a.pedestrian ?? a.footway ?? a.path ?? a.square
  const first = item.name && item.name !== street ? item.name : undefined
  const number = a.house_number
  const area = a.suburb ?? a.neighbourhood ?? a.quarter ?? a.city_district ?? a.city ?? a.town ?? a.village
  const parts = [first, street && number ? `${street} ${number}` : street, area].filter(Boolean) as string[]
  const unique = parts.filter((p, i) => parts.indexOf(p) === i)
  if (unique.length > 0) return unique.slice(0, 3).join(', ')
  return (item.display_name ?? '').split(',').slice(0, 3).join(',').trim()
}

export function parseNominatim(items: unknown): Place[] {
  if (!Array.isArray(items)) return []
  const out: Place[] = []
  for (const raw of items as NominatimItem[]) {
    const latitude = Number(raw?.lat)
    const longitude = Number(raw?.lon)
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) continue
    if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) continue
    const label = shortLabel(raw)
    if (!label) continue
    const duplicate = out.some((p) => p.label === label && Math.abs(p.latitude - latitude) < 0.0005 && Math.abs(p.longitude - longitude) < 0.0005)
    if (duplicate) continue
    out.push({ latitude, longitude, label, detail: raw.display_name, source: 'osm' })
  }
  return out
}

export interface SearchOptions {
  /** Solo Bolivia (por omisión) o todo el mundo */
  worldwide?: boolean
  limit?: number
}

/** Dirección web de la búsqueda; los resultados se inclinan hacia Cercado sin excluir el resto */
export function buildSearchUrl(query: string, options: SearchOptions = {}): string {
  const { south, north, west, east } = CERCADO_BOUNDS
  const params = new URLSearchParams({
    format: 'jsonv2',
    q: query.trim(),
    limit: String(options.limit ?? 6),
    addressdetails: '1',
    'accept-language': 'es',
    viewbox: `${west},${north},${east},${south}`,
    bounded: '0',
  })
  if (!options.worldwide) params.set('countrycodes', 'bo')
  return `${NOMINATIM}/search?${params.toString()}`
}

export function buildReverseUrl(point: LatLng): string {
  const params = new URLSearchParams({
    format: 'jsonv2',
    lat: String(point.latitude),
    lon: String(point.longitude),
    zoom: '18',
    addressdetails: '1',
    'accept-language': 'es',
  })
  return `${NOMINATIM}/reverse?${params.toString()}`
}

/**
 * Reconoce coordenadas escritas a mano: «-17.3935, -66.157», «-17.3935 -66.157»
 * o «17.3935 S, 66.157 W». Devuelve null si el texto no es un par de coordenadas válido.
 */
export function parseCoordinates(text: string): LatLng | null {
  const cleaned = text.trim().replace(/[°º]/g, '').replace(/\s+/g, ' ')
  const match = cleaned.match(/^([+-]?\d{1,3}(?:[.,]\d+)?)\s*([NSns])?\s*[,;\s]\s*([+-]?\d{1,3}(?:[.,]\d+)?)\s*([EWOewo])?$/)
  if (!match) return null
  let latitude = Number(match[1].replace(',', '.'))
  let longitude = Number(match[3].replace(',', '.'))
  if (match[2] && /s/i.test(match[2])) latitude = -Math.abs(latitude)
  if (match[4] && /[wo]/i.test(match[4])) longitude = -Math.abs(longitude)
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return null
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
  return { latitude, longitude }
}

/** Dirección que Nominatim da a un punto del mapa (para rellenar el campo «Dirección») */
export function parseReverse(item: unknown): string | null {
  if (!item || typeof item !== 'object') return null
  const label = shortLabel(item as NominatimItem)
  return label || null
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()

/** Carriles ya registrados cuyo nombre o dirección contiene lo escrito (funciona sin conexión) */
export function matchLanes(
  query: string,
  lanes: { name: string; address?: string; latitude: number; longitude: number }[],
  limit = 3,
): Place[] {
  const q = normalize(query)
  if (q.length < 2) return []
  return lanes
    .filter((lane) => normalize(`${lane.name} ${lane.address ?? ''}`).includes(q))
    .slice(0, limit)
    .map((lane) => ({
      latitude: lane.latitude,
      longitude: lane.longitude,
      label: lane.name,
      detail: lane.address,
      source: 'lane' as const,
    }))
}
