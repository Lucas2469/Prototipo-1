/**
 * Estado de cada cajón con TRES valores: libre, ocupado o indeterminado.
 * Equivalente en el navegador de vision/occupancy_engine.py.
 *
 * Reglas:
 *  1. Un auto se asigna al cajón donde está su HUELLA en el suelo (franja baja de su caja),
 *     no a todo lo que tapa su caja. En una cámara lateral, el techo y el costado de un auto
 *     cubren visualmente los cajones de atrás sin ocuparlos.
 *  2. OCUPADO: la huella de un auto cubre una parte suficiente del cajón.
 *  3. INDETERMINADO si:
 *     - el auto cubre el cajón solo en parte,
 *     - el cajón está invadido por la huella de un auto asignado a otro cajón,
 *     - el cajón está TAPADO por la carrocería de un auto de adelante (oclusión).
 *  4. LIBRE solo si la cámara ve el cajón despejado. Nunca se declara libre lo que no se ve.
 *  5. En vista cenital (dron o cámara en el techo) la huella es la caja completa y no hay oclusión.
 *
 * Código puro (sin React ni Firestore) para probarlo con Vitest.
 */

import type { Detection, Roi } from '../types'

export type TriState = 'occupied' | 'free' | 'unknown'

export interface SpaceShape {
  spaceId: string
  /** Rectángulo normalizado 0–1 */
  roi?: Roi
  /** Contorno normalizado 0–1 (tiene prioridad sobre roi) */
  polygon?: { x: number; y: number }[]
}

export interface EngineOptions {
  /** Confianza mínima de una detección */
  confidenceThreshold: number
  /** Parte del cajón que debe cubrir la huella para marcarlo ocupado */
  occupiedCover: number
  /** Por debajo de occupiedCover y por encima de esto: indeterminado (auto a medias) */
  partialCover: number
  /**
   * Parte de la HUELLA del auto que cae dentro del cajón para darlo por ocupado aunque cubra poco del
   * cajón (auto pequeño, o cajón grande visto de lejos). Con menos, sigue la regla de occupiedCover.
   */
  insideFraction: number
  /** Huella de un auto de OTRO cajón que cubre al menos esto: indeterminado (invadido) */
  invadedCover: number
  /** Carrocería de un auto de adelante que tapa al menos esto del cajón: indeterminado (tapado) */
  occludedCover: number
  /** Fracción inferior de la caja que se considera apoyada en el suelo */
  groundFraction: number
  /** Vista cenital: la huella es toda la caja y no hay oclusión */
  topDown: boolean
}

export const DEFAULT_ENGINE_OPTIONS: EngineOptions = {
  confidenceThreshold: 0.45,
  occupiedCover: 0.35,
  partialCover: 0.12,
  insideFraction: 0.8,
  invadedCover: 0.2,
  occludedCover: 0.5,
  groundFraction: 0.6,
  topDown: false,
}

export interface SpaceReading3 {
  spaceId: string
  state: TriState
  confidence: number
  /** Explicación corta en español (se muestra al administrador) */
  reason: string
  /** true si el cajón está tapado por un auto de adelante */
  occluded?: boolean
}

type Pt = { x: number; y: number }

// ----------------------------------------------------------------------------- geometría

export function rectToPolygon(r: { x: number; y: number; w: number; h: number }): Pt[] {
  return [
    { x: r.x, y: r.y },
    { x: r.x + r.w, y: r.y },
    { x: r.x + r.w, y: r.y + r.h },
    { x: r.x, y: r.y + r.h },
  ]
}

export function polygonArea(points: Pt[]): number {
  if (points.length < 3) return 0
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return Math.abs(sum) / 2
}

function ensureCcw(points: Pt[]): Pt[] {
  let sum = 0
  for (let i = 0; i < points.length; i++) {
    const a = points[i]
    const b = points[(i + 1) % points.length]
    sum += a.x * b.y - b.x * a.y
  }
  return sum >= 0 ? points : [...points].reverse()
}

/** Área de la intersección de dos polígonos CONVEXOS (Sutherland–Hodgman) */
export function convexIntersectionArea(a: Pt[], b: Pt[]): number {
  if (a.length < 3 || b.length < 3) return 0
  const clip = ensureCcw(b)
  let output = ensureCcw(a)
  const inside = (p: Pt, e1: Pt, e2: Pt) => (e2.x - e1.x) * (p.y - e1.y) - (e2.y - e1.y) * (p.x - e1.x) >= -1e-12
  const cross = (p1: Pt, p2: Pt, e1: Pt, e2: Pt): Pt => {
    const den = (p1.x - p2.x) * (e1.y - e2.y) - (p1.y - p2.y) * (e1.x - e2.x)
    if (Math.abs(den) < 1e-15) return p2
    const t = ((p1.x - e1.x) * (e1.y - e2.y) - (p1.y - e1.y) * (e1.x - e2.x)) / den
    return { x: p1.x + t * (p2.x - p1.x), y: p1.y + t * (p2.y - p1.y) }
  }
  for (let i = 0; i < clip.length; i++) {
    const e1 = clip[i]
    const e2 = clip[(i + 1) % clip.length]
    if (output.length === 0) return 0
    const source = output
    output = []
    let prev = source[source.length - 1]
    for (const cur of source) {
      if (inside(cur, e1, e2)) {
        if (!inside(prev, e1, e2)) output.push(cross(prev, cur, e1, e2))
        output.push(cur)
      } else if (inside(prev, e1, e2)) {
        output.push(cross(prev, cur, e1, e2))
      }
      prev = cur
    }
  }
  return polygonArea(output)
}

/** Franja inferior de la caja: la parte del auto que toca el suelo */
export function footprint(box: Roi, groundFraction: number): Pt[] {
  const top = box.y + box.h * (1 - groundFraction)
  return rectToPolygon({ x: box.x, y: top, w: box.w, h: box.y + box.h - top })
}

function shapeOf(space: SpaceShape): Pt[] | null {
  if (space.polygon && space.polygon.length >= 3) return space.polygon
  if (space.roi) return rectToPolygon(space.roi)
  return null
}

const round2 = (n: number) => Math.round(n * 100) / 100

/** Rectángulo que envuelve un contorno (para lo que solo entiende rectángulos) */
export function boundingRoi(points: Pt[]): Roi {
  const xs = points.map((p) => p.x)
  const ys = points.map((p) => p.y)
  const x = Math.min(...xs)
  const y = Math.min(...ys)
  return { x, y, w: Math.max(...xs) - x, h: Math.max(...ys) - y }
}

// ----------------------------------------------------------------------------- lectura de un instante

export function classifySpaces(
  spaces: SpaceShape[],
  detections: Detection[],
  options: Partial<EngineOptions> = {},
): SpaceReading3[] {
  const cfg = { ...DEFAULT_ENGINE_OPTIONS, ...options }
  const ground = cfg.topDown ? 1 : cfg.groundFraction
  const shapes = spaces
    .map((s) => ({ id: s.spaceId, poly: shapeOf(s) }))
    .filter((s): s is { id: string; poly: Pt[] } => !!s.poly && polygonArea(s.poly) > 0)
  const areas = new Map(shapes.map((s) => [s.id, polygonArea(s.poly)]))
  const cars = detections.filter((d) => d.confidence >= cfg.confidenceThreshold)

  const assigned = new Map<string, { cover: number; inside: number; confidence: number }[]>()
  const invaded = new Map<string, number>()
  const occluded = new Map<string, number>()
  for (const s of shapes) {
    assigned.set(s.id, [])
    invaded.set(s.id, 0)
    occluded.set(s.id, 0)
  }

  for (const car of cars) {
    const foot = footprint(car.box, ground)
    const footArea = polygonArea(foot)
    const body = rectToPolygon(car.box)
    const bottom = car.box.y + car.box.h
    // parte de cada cajón que cubre la huella de este auto
    const row = new Map<string, number>()
    for (const s of shapes) {
      const inter = convexIntersectionArea(s.poly, foot)
      if (inter > 0) row.set(s.id, inter / areas.get(s.id)!)
    }
    let best: string | null = null
    for (const [id, cover] of row) {
      if (best === null || cover * areas.get(id)! > row.get(best)! * areas.get(best)!) best = id
    }
    if (best) {
      const inside = footArea > 0 ? (row.get(best)! * areas.get(best)!) / footArea : 0
      assigned.get(best)!.push({ cover: row.get(best)!, inside, confidence: car.confidence })
    }
    for (const [id, cover] of row) {
      if (id !== best) invaded.set(id, Math.max(invaded.get(id)!, cover))
    }

    if (cfg.topDown) continue
    // Oclusión: la carrocería de un auto de ADELANTE (su base está más abajo en la imagen
    // que el centro del cajón) tapa un cajón que no es el suyo.
    for (const s of shapes) {
      if (s.id === best || row.has(s.id)) continue
      const centerY = s.poly.reduce((acc, p) => acc + p.y, 0) / s.poly.length
      if (bottom <= centerY) continue
      const covered = convexIntersectionArea(s.poly, body) / areas.get(s.id)!
      if (covered > 0) occluded.set(s.id, Math.max(occluded.get(s.id)!, covered))
    }
  }

  return shapes.map(({ id }) => {
    const mine = [...assigned.get(id)!].sort((a, b) => b.cover - a.cover)[0]
    if (mine && mine.cover >= cfg.occupiedCover) {
      const confidence = 0.5 * mine.confidence + 0.5 * Math.min(1, mine.cover / 0.7)
      return { spaceId: id, state: 'occupied' as const, confidence: round2(Math.min(0.99, confidence)), reason: 'vehículo estacionado' }
    }
    // Auto pequeño (o cajón grande) que cae casi entero dentro del cajón: está ahí, aunque no lo llene
    if (mine && mine.cover >= cfg.partialCover && mine.inside >= cfg.insideFraction) {
      const confidence = 0.5 * mine.confidence + 0.5 * Math.min(1, mine.inside)
      return { spaceId: id, state: 'occupied' as const, confidence: round2(Math.min(0.9, confidence)), reason: 'vehículo dentro del cajón' }
    }
    if (mine && mine.cover >= cfg.partialCover) {
      return { spaceId: id, state: 'unknown' as const, confidence: 0.4, reason: 'vehículo solo parcialmente sobre el cajón' }
    }
    if (invaded.get(id)! >= cfg.invadedCover) {
      return { spaceId: id, state: 'unknown' as const, confidence: 0.4, reason: 'invadido por un vehículo de otro cajón' }
    }
    if (occluded.get(id)! >= cfg.occludedCover) {
      return { spaceId: id, state: 'unknown' as const, confidence: 0.3, reason: 'tapado por un vehículo de adelante', occluded: true }
    }
    return { spaceId: id, state: 'free' as const, confidence: 0.85, reason: 'cajón despejado' }
  })
}

// ----------------------------------------------------------------------------- histéresis

export interface TriStateOptions {
  /** Lecturas seguidas para pasar a ocupado */
  confirmOccupied: number
  /** Lecturas seguidas para pasar a libre (más exigente: soltar un cajón por error es el error caro) */
  confirmFree: number
  /** Lecturas seguidas para pasar a indeterminado */
  confirmUnknown: number
  /**
   * Un cajón OCUPADO que pasa a estar tapado conserva «ocupado» este tiempo (ms): el auto de atrás
   * no desaparece porque otro se estacionó adelante. Pasado el plazo, queda indeterminado.
   */
  occludedHoldMs: number
}

export const DEFAULT_TRISTATE_OPTIONS: TriStateOptions = {
  confirmOccupied: 2,
  confirmFree: 4,
  confirmUnknown: 3,
  occludedHoldMs: 10 * 60_000,
}

export interface StableReading extends SpaceReading3 {
  /** true si el estado mostrado se conserva de antes porque el cajón está tapado */
  held?: boolean
}

/** Convierte lecturas ruidosas de tres estados en estados estables. */
export class TriStateSmoother {
  private state = new Map<string, { value: TriState; reason: string; lastSeenOccupied: number }>()
  private votes = new Map<string, { target: TriState; count: number }>()
  private readonly opts: TriStateOptions

  constructor(options: Partial<TriStateOptions> = {}) {
    this.opts = { ...DEFAULT_TRISTATE_OPTIONS, ...options }
  }

  reset(): void {
    this.state.clear()
    this.votes.clear()
  }

  update(readings: SpaceReading3[], now = Date.now()): StableReading[] {
    return readings.map((reading) => {
      const current = this.state.get(reading.spaceId)
      if (reading.state === 'occupied' && current) current.lastSeenOccupied = now

      if (!current) {
        this.state.set(reading.spaceId, {
          value: reading.state,
          reason: reading.reason,
          lastSeenOccupied: reading.state === 'occupied' ? now : -Infinity,
        })
        return reading
      }

      // Tapado: si estaba ocupado hace poco, se conserva «ocupado»
      if (reading.occluded && current.value === 'occupied' && now - current.lastSeenOccupied <= this.opts.occludedHoldMs) {
        this.votes.delete(reading.spaceId)
        return { ...reading, state: 'occupied', confidence: 0.5, reason: 'ocupado (tapado ahora por un vehículo de adelante)', held: true }
      }

      if (reading.state === current.value) {
        this.votes.delete(reading.spaceId)
        current.reason = reading.reason
        return reading
      }

      const vote = this.votes.get(reading.spaceId)
      const count = vote && vote.target === reading.state ? vote.count + 1 : 1
      const needed =
        reading.state === 'occupied' ? this.opts.confirmOccupied : reading.state === 'free' ? this.opts.confirmFree : this.opts.confirmUnknown
      if (count >= needed) {
        this.state.set(reading.spaceId, { value: reading.state, reason: reading.reason, lastSeenOccupied: current.lastSeenOccupied })
        this.votes.delete(reading.spaceId)
        return reading
      }
      this.votes.set(reading.spaceId, { target: reading.state, count })
      // Cambio aún sin confirmar: se conserva el estado anterior con confianza rebajada
      return { ...reading, state: current.value, confidence: Math.min(reading.confidence, 0.6), reason: current.reason, held: true }
    })
  }
}

/** Resumen por estado */
export function countTriState(readings: { state: TriState }[]) {
  const out = { occupied: 0, free: 0, unknown: 0 }
  for (const r of readings) out[r.state] += 1
  return out
}
