/**
 * Seguimiento de vehículos en el tiempo.
 *
 * Un auto que entra o sale del cajón se mueve; uno que quedó mal estacionado
 * se queda quieto. Para no confundirlos, el reporte de «mal estacionado» solo
 * se emite cuando el mismo auto lleva varios minutos sin moverse y sigue mal
 * puesto. El tiempo solo corre mientras la cámara lo está viendo, así que
 * funciona también con cámaras que giran o cámaras que miran otra zona un rato.
 */

import type { Detection, Roi } from '../types'
import {
  DEFAULT_DETECTION_OPTIONS,
  detectMisplaced,
  iou,
  type DetectionOptions,
  type MisplacedFinding,
  type SpaceRoi,
} from './vision'

export interface TrackObservation {
  box: Roi
  confidence: number
  /** Auto cortado por el borde del fotograma: no se juzga */
  edge?: boolean
  className?: string
  /** Dato libre del llamador (p. ej. la caja en píxeles del video) que se conserva en el seguimiento */
  payload?: unknown
}

export interface Track {
  id: number
  box: Roi
  confidence: number
  edge: boolean
  firstSeen: number
  lastSeen: number
  hits: number
  /** Centro donde empezó la quietud */
  anchor: { x: number; y: number }
  /** Tiempo acumulado sin moverse, mientras estuvo a la vista */
  stationaryMs: number
  /** Lecturas seguidas en que se vio mal estacionado */
  flags: number
  reported: boolean
  /** Último `payload` recibido */
  payload?: unknown
}

export interface TrackerOptions {
  /** Desplazamiento máximo del centro, como fracción del lado menor del auto, para seguir «quieto» */
  moveTolerance?: number
  /** Se olvida un auto que no se ve (estando su zona a la vista) durante este tiempo */
  maxMissMs?: number
  /** Tope de tiempo que cuenta una sola actualización (evita saltos si la pestaña estuvo dormida) */
  maxStepMs?: number
}

const DEFAULTS: Required<TrackerOptions> = { moveTolerance: 0.3, maxMissMs: 10_000, maxStepMs: 5_000 }

const centerOf = (b: Roi) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 })

export class ParkingTracker {
  tracks: Track[] = []
  private nextId = 1
  private lastNow: number | null = null
  private opts: Required<TrackerOptions>

  constructor(options: TrackerOptions = {}) {
    this.opts = { ...DEFAULTS, ...options }
  }

  reset(): void {
    this.tracks = []
    this.lastNow = null
  }

  /**
   * Incorpora las detecciones de un fotograma.
   * `isObserved(box)`: ¿la cámara está viendo esa zona ahora? (con cámara fija: siempre)
   */
  update(now: number, observations: TrackObservation[], isObserved: (box: Roi) => boolean = () => true): Track[] {
    const dt = this.lastNow === null ? 0 : Math.min(this.opts.maxStepMs, Math.max(0, now - this.lastNow))
    this.lastNow = now

    // pares posibles, los mejores primero
    const pairs: { t: number; o: number; score: number }[] = []
    this.tracks.forEach((track, t) => {
      const tc = centerOf(track.box)
      const reach = 0.6 * Math.max(track.box.w, track.box.h)
      observations.forEach((obs, o) => {
        const overlap = iou(track.box, obs.box)
        const oc = centerOf(obs.box)
        const dist = Math.hypot(tc.x - oc.x, tc.y - oc.y)
        if (overlap >= 0.2) pairs.push({ t, o, score: 1 + overlap })
        else if (dist <= reach) pairs.push({ t, o, score: 1 - dist / (reach * 2) })
      })
    })
    pairs.sort((a, b) => b.score - a.score)

    const usedT = new Set<number>()
    const usedO = new Set<number>()
    for (const { t, o } of pairs) {
      if (usedT.has(t) || usedO.has(o)) continue
      usedT.add(t)
      usedO.add(o)
      const track = this.tracks[t]
      const obs = observations[o]
      const c = centerOf(obs.box)
      const side = Math.max(1e-6, Math.min(track.box.w, track.box.h))
      const moved = Math.hypot(c.x - track.anchor.x, c.y - track.anchor.y) / side
      if (moved <= this.opts.moveTolerance) {
        track.stationaryMs += dt
      } else {
        track.anchor = c
        track.stationaryMs = 0
        track.flags = 0
        track.reported = false
      }
      track.box = obs.box
      track.confidence = obs.confidence
      track.edge = !!obs.edge
      track.payload = obs.payload
      track.lastSeen = now
      track.hits += 1
    }

    observations.forEach((obs, o) => {
      if (usedO.has(o)) return
      this.tracks.push({
        id: this.nextId++,
        box: obs.box,
        confidence: obs.confidence,
        edge: !!obs.edge,
        firstSeen: now,
        lastSeen: now,
        hits: 1,
        anchor: centerOf(obs.box),
        stationaryMs: 0,
        flags: 0,
        reported: false,
        payload: obs.payload,
      })
    })

    // los que no se vieron: solo se olvidan si su zona estaba a la vista
    this.tracks = this.tracks.filter((track, index) => {
      if (usedT.has(index) || track.lastSeen === now) return true
      if (!isObserved(track.box)) {
        track.lastSeen = now // la zona no se ve: el reloj de «no visto» no corre
        return true
      }
      return now - track.lastSeen <= this.opts.maxMissMs
    })
    return this.tracks
  }

  /**
   * Autos quietos el tiempo pedido que además están mal puestos respecto de los
   * cajones. Cada auto se reporta una sola vez (hasta que se mueva).
   * `confirmReads`: lecturas seguidas necesarias para evitar falsos avisos.
   */
  collectMisplaced(
    rois: SpaceRoi[],
    dwellMs: number,
    options: DetectionOptions = DEFAULT_DETECTION_OPTIONS,
    confirmReads = 3,
  ): { track: Track; finding: MisplacedFinding }[] {
    const out: { track: Track; finding: MisplacedFinding }[] = []
    if (rois.length === 0) return out
    for (const track of this.tracks) {
      if (track.reported || track.edge) continue
      if (track.stationaryMs < dwellMs || track.hits < 5) {
        track.flags = 0
        continue
      }
      const detection: Detection = { className: 'car', confidence: Math.max(track.confidence, options.confidenceThreshold), box: track.box }
      const finding = detectMisplaced(rois, [detection], options)[0]
      if (!finding) {
        track.flags = 0
        continue
      }
      track.flags += 1
      if (track.flags >= confirmReads) {
        track.reported = true
        out.push({ track, finding })
      }
    }
    return out
  }
}

export interface StatusEvent {
  spaceId: string
  label: string
  from: string | undefined
  to: string
}

/** Cambios de estado entre dos lecturas de los espacios (ocupado ↔ libre) */
export function diffStatuses(
  previous: Record<string, string>,
  spaces: { id: string; label: string; status: string }[],
): StatusEvent[] {
  const out: StatusEvent[] = []
  for (const space of spaces) {
    const before = previous[space.id]
    if (before !== undefined && before !== space.status && (space.status === 'occupied' || space.status === 'available')) {
      out.push({ spaceId: space.id, label: space.label, from: before, to: space.status })
    }
  }
  return out
}
