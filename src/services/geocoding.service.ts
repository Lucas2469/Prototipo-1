import { buildReverseUrl, buildSearchUrl, parseNominatim, parseReverse, type Place } from '../core/geocoding'
import type { LatLng } from '../types'

const searchCache = new Map<string, Place[]>()
const reverseCache = new Map<string, string | null>()

async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal, headers: { Accept: 'application/json' } })
  if (!response.ok) throw new Error(`El buscador de lugares respondió ${response.status}.`)
  return response.json()
}

export const geocodingService = {
  /**
   * Busca un lugar. Primero dentro de Bolivia; si no hay nada, en todo el mundo.
   * Lanza un error entendible si no hay conexión.
   */
  async search(query: string, signal?: AbortSignal): Promise<Place[]> {
    const key = query.trim().toLowerCase()
    const cached = searchCache.get(key)
    if (cached) return cached
    try {
      let places = parseNominatim(await getJson(buildSearchUrl(query), signal))
      if (places.length === 0) places = parseNominatim(await getJson(buildSearchUrl(query, { worldwide: true }), signal))
      searchCache.set(key, places)
      return places
    } catch (error) {
      if (signal?.aborted) throw error
      throw new Error(
        error instanceof TypeError ? 'No se pudo conectar con el buscador de lugares. Revisa tu conexión.' : (error as Error).message,
      )
    }
  },

  /** Dirección de un punto del mapa; null si no se pudo averiguar (nunca lanza) */
  async reverse(point: LatLng, signal?: AbortSignal): Promise<string | null> {
    const key = `${point.latitude.toFixed(5)},${point.longitude.toFixed(5)}`
    if (reverseCache.has(key)) return reverseCache.get(key) ?? null
    try {
      const label = parseReverse(await getJson(buildReverseUrl(point), signal))
      reverseCache.set(key, label)
      return label
    } catch {
      return null
    }
  },
}
