/**
 * Un cajón visto por varias cámaras.
 *
 * - Vista principal: `roi`/`polygon` + `cameraId` (como siempre, compatible con lo ya guardado).
 * - Vistas adicionales: `views[cameraId] = { roi, polygon }`, la región del MISMO cajón en otra cámara.
 * - Cada cámara guarda su lectura en `observations[cameraId]` y el estado del cajón sale de
 *   fusionar las lecturas recientes (`fuseObservations`). Se fusiona por CAJÓN, no por vehículo,
 *   así que un auto visto por dos cámaras nunca se cuenta dos veces.
 *
 * Mismo criterio en Python: vision/space_views.py.
 */

import type { ParkingSpace, Roi } from '../types'
import type { TriState } from './occupancyEngine'

export interface SpaceView {
  roi?: Roi
  polygon?: { x: number; y: number }[]
}

export interface CameraObservation {
  state: TriState
  confidence: number
  reason: string
  /** Momento de la lectura (ms desde 1970) */
  atMs: number
}

/** Lecturas más viejas que esto se ignoran (cámara caída o sin imagen) */
export const OBSERVATION_MAX_AGE_MS = 2 * 60_000

const hasShape = (v: SpaceView | undefined | null): v is SpaceView =>
  !!v && (!!v.roi || (Array.isArray(v.polygon) && v.polygon.length >= 3))

/**
 * Región del cajón en una cámara. La vista principal vale para la cámara dueña y, si el cajón no
 * tiene dueño, para cualquiera (compatibilidad). Sin `cameraId` se devuelve la principal.
 */
export function viewFor(space: Pick<ParkingSpace, 'roi' | 'polygon' | 'cameraId' | 'views'>, cameraId?: string): SpaceView | null {
  const primary: SpaceView = { roi: space.roi, polygon: space.polygon }
  if (!cameraId || !space.cameraId || space.cameraId === cameraId) return hasShape(primary) ? primary : null
  const extra = space.views?.[cameraId]
  return hasShape(extra) ? extra : null
}

/** Cámaras que ven este cajón */
export function camerasOf(space: Pick<ParkingSpace, 'roi' | 'polygon' | 'cameraId' | 'views'>): string[] {
  const out: string[] = []
  if (space.cameraId && hasShape({ roi: space.roi, polygon: space.polygon })) out.push(space.cameraId)
  for (const [id, view] of Object.entries(space.views ?? {})) if (hasShape(view) && !out.includes(id)) out.push(id)
  return out
}

/**
 * Estado del cajón a partir de lo que dice cada cámara:
 *  - OCUPADO si alguna cámara lo ve ocupado;
 *  - LIBRE solo si al menos una lo ve despejado y ninguna lo ve ocupado;
 *  - INDETERMINADO si ninguna puede verificarlo (tapado, a medias o sin lecturas recientes).
 */
export function fuseObservations(
  observations: Record<string, CameraObservation> | undefined,
  nowMs: number,
  maxAgeMs = OBSERVATION_MAX_AGE_MS,
): { state: TriState; confidence: number; reason: string; cameras: number } {
  const fresh = Object.values(observations ?? {}).filter((o) => nowMs - o.atMs <= maxAgeMs)
  if (fresh.length === 0) return { state: 'unknown', confidence: 0, reason: 'sin lecturas recientes de ninguna cámara', cameras: 0 }
  const best = (state: TriState) =>
    fresh.filter((o) => o.state === state).sort((a, b) => b.confidence - a.confidence)[0]
  const occupied = best('occupied')
  if (occupied) {
    const note = fresh.length > 1 ? ` (${fresh.length} cámaras)` : ''
    return { state: 'occupied', confidence: occupied.confidence, reason: occupied.reason + note, cameras: fresh.length }
  }
  const free = best('free')
  if (free) {
    const note = fresh.length > 1 ? ` (visto libre por al menos 1 de ${fresh.length} cámaras)` : ''
    return { state: 'free', confidence: free.confidence, reason: free.reason + note, cameras: fresh.length }
  }
  const unknown = best('unknown')!
  return { state: 'unknown', confidence: unknown.confidence, reason: unknown.reason, cameras: fresh.length }
}
