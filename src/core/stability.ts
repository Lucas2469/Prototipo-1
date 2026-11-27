/**
 * Estabilidad y control de calidad de los datos de visión (lado navegador).
 *
 * Es el equivalente en TypeScript de vision/stability.py: las mismas reglas,
 * para que el detector del navegador y el de Python se comporten igual ante
 * un reflejo, un peatón que tapa un auto o una cámara saturada por el sol.
 * Código puro (sin React ni Firestore): se prueba con Vitest.
 *
 * Las cuatro defensas, de la imagen a la base de datos:
 *  1. FrameGuard           no se interpreta una imagen oscura, quemada o congelada.
 *  2. filterDetections     se descartan cajas imposibles y duplicadas.
 *  3. OccupancySmoother    un cajón cambia de estado solo tras varias lecturas
 *                          seguidas (histéresis).
 *  4. ChangeGate           solo se escribe si algo cambió o toca el latido
 *                          (cuida la cuota de escrituras del plan gratuito).
 */

import type { Detection, Roi } from '../types'

// --------------------------------------------------------------------------- //
// 1. Filtro de cajas
// --------------------------------------------------------------------------- //

export interface FilterOptions {
  minArea: number
  maxArea: number
  maxAspect: number
  dedupeIou: number
}

export const DEFAULT_FILTER: FilterOptions = {
  minArea: 0.0006,
  maxArea: 0.65,
  maxAspect: 7,
  dedupeIou: 0.7,
}

function boxArea(b: Roi): number {
  return Math.max(0, b.w) * Math.max(0, b.h)
}

function boxIou(a: Roi, b: Roi): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  const inter = Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
  const union = boxArea(a) + boxArea(b) - inter
  return union > 0 ? inter / union : 0
}

/** Quita detecciones imposibles (diminutas, gigantes, deformes) y duplicadas. */
export function filterDetections(
  detections: Detection[],
  options: Partial<FilterOptions> = {},
): { kept: Detection[]; dropped: number } {
  const opts = { ...DEFAULT_FILTER, ...options }
  const kept: Detection[] = []
  let dropped = 0

  const ordered = [...detections].sort((a, b) => b.confidence - a.confidence)
  for (const det of ordered) {
    const { w, h } = det.box
    const area = boxArea(det.box)
    if (!(w > 0 && h > 0) || area < opts.minArea || area > opts.maxArea) {
      dropped += 1
      continue
    }
    if (Math.max(w / h, h / w) > opts.maxAspect) {
      dropped += 1
      continue
    }
    if (kept.some((other) => boxIou(det.box, other.box) >= opts.dedupeIou)) {
      dropped += 1
      continue
    }
    kept.push(det)
  }
  return { kept, dropped }
}

/** ¿Muchos más vehículos de los que caben? Casi seguro es un error, no se escribe. */
export function isImplausibleCount(vehicleCount: number, mappedSpaces: number, factor = 3, floor = 12): boolean {
  return vehicleCount > Math.max(floor, mappedSpaces * factor)
}

// --------------------------------------------------------------------------- //
// 2. Calidad de imagen
// --------------------------------------------------------------------------- //

export interface FrameVerdict {
  ok: boolean
  reason: string
}

/**
 * Revisa una miniatura RGBA (por ejemplo 32×18 dibujada en un canvas).
 * Brillo medio fuera de rango = oscura/quemada; casi idéntica a la anterior
 * durante muchas lecturas = cámara congelada.
 */
export class FrameGuard {
  private previous: Uint8ClampedArray | null = null
  private sameCount = 0

  private readonly darkBelow: number
  private readonly brightAbove: number
  private readonly freezeDiff: number
  private readonly freezeFrames: number

  constructor(darkBelow = 22, brightAbove = 238, freezeDiff = 0.25, freezeFrames = 20) {
    this.darkBelow = darkBelow
    this.brightAbove = brightAbove
    this.freezeDiff = freezeDiff
    this.freezeFrames = freezeFrames
  }

  check(rgba: Uint8ClampedArray): FrameVerdict {
    if (rgba.length < 4) return { ok: false, reason: 'fotograma vacío' }

    let sum = 0
    const gray = new Uint8ClampedArray(rgba.length / 4)
    for (let i = 0, g = 0; i < rgba.length; i += 4, g += 1) {
      const value = 0.299 * rgba[i] + 0.587 * rgba[i + 1] + 0.114 * rgba[i + 2]
      gray[g] = value
      sum += value
    }
    const brightness = sum / gray.length

    if (this.previous && this.previous.length === gray.length) {
      let diff = 0
      for (let i = 0; i < gray.length; i += 1) diff += Math.abs(gray[i] - this.previous[i])
      this.sameCount = diff / gray.length < this.freezeDiff ? this.sameCount + 1 : 0
    }
    this.previous = gray

    if (this.sameCount >= this.freezeFrames) {
      return { ok: false, reason: 'la cámara dejó de enviar video nuevo (imagen congelada)' }
    }
    if (brightness < this.darkBelow) return { ok: false, reason: 'imagen demasiado oscura' }
    if (brightness > this.brightAbove) return { ok: false, reason: 'imagen sobreexpuesta' }
    return { ok: true, reason: '' }
  }
}

// --------------------------------------------------------------------------- //
// 3. Histéresis por cajón
// --------------------------------------------------------------------------- //

export interface SpaceReading {
  spaceId: string
  occupied: boolean
  confidence: number
  /** Estado de tres valores (libre / ocupado / indeterminado), si se conoce */
  state?: string
}

/**
 * Convierte lecturas ruidosas en estados estables. Una lectura contraria suma
 * un voto; al llegar al umbral cambia. Una lectura que coincide borra los votos.
 * "Libre" exige más confirmaciones que "ocupado": soltar un cajón por error
 * deja cobrar de menos y avisa mal a conductores; retenerlo unos segundos más
 * es el error más barato.
 */
export class OccupancySmoother {
  private state = new Map<string, boolean>()
  private votes = new Map<string, number>()

  private readonly confirmOccupied: number
  private readonly confirmFree: number

  constructor(confirmOccupied = 2, confirmFree = 4) {
    this.confirmOccupied = confirmOccupied
    this.confirmFree = confirmFree
  }

  reset(): void {
    this.state.clear()
    this.votes.clear()
  }

  update(readings: SpaceReading[]): SpaceReading[] {
    const present = new Set(readings.map((r) => r.spaceId))
    for (const id of [...this.state.keys()]) {
      if (!present.has(id)) {
        this.state.delete(id)
        this.votes.delete(id)
      }
    }

    return readings.map((reading) => {
      const current = this.state.get(reading.spaceId)
      if (current === undefined) {
        this.state.set(reading.spaceId, reading.occupied)
        this.votes.set(reading.spaceId, 0)
        return reading
      }
      if (reading.occupied === current) {
        this.votes.set(reading.spaceId, 0)
        return { ...reading, occupied: current }
      }
      const votes = (this.votes.get(reading.spaceId) ?? 0) + 1
      const needed = reading.occupied ? this.confirmOccupied : this.confirmFree
      if (votes >= needed) {
        this.state.set(reading.spaceId, reading.occupied)
        this.votes.set(reading.spaceId, 0)
        return reading
      }
      this.votes.set(reading.spaceId, votes)
      // Cambio aún sin confirmar: se conserva el estado y baja la confianza
      return { spaceId: reading.spaceId, occupied: current, confidence: Math.min(reading.confidence, 0.6) }
    })
  }
}

// --------------------------------------------------------------------------- //
// 4. Compuerta de escritura
// --------------------------------------------------------------------------- //

/**
 * Decide si vale la pena escribir en la base: cuando cambió el estado de algún
 * cajón o pasó `maxSilenceMs` sin escribir (para que la app sepa que el
 * detector sigue vivo). Un cambio solo de confianza NO provoca escritura.
 */
export class ChangeGate {
  private lastSignature: string | null = null
  private lastWrite = 0

  private readonly maxSilenceMs: number

  constructor(maxSilenceMs = 60_000) {
    this.maxSilenceMs = maxSilenceMs
  }

  static signature(readings: SpaceReading[]): string {
    return [...readings]
      .sort((a, b) => a.spaceId.localeCompare(b.spaceId))
      .map((r) => `${r.spaceId}:${r.state ?? (r.occupied ? 1 : 0)}`)
      .join('|')
  }

  shouldWrite(readings: SpaceReading[], now = Date.now()): boolean {
    const signature = ChangeGate.signature(readings)
    if (signature !== this.lastSignature || now - this.lastWrite >= this.maxSilenceMs) {
      this.lastSignature = signature
      this.lastWrite = now
      return true
    }
    return false
  }
}

// --------------------------------------------------------------------------- //
// Ritmo adaptativo
// --------------------------------------------------------------------------- //

/**
 * Espera entre detecciones según lo que tarde el equipo. Un portátil potente
 * analiza cada 0,5 s; un celular modesto que tarda 800 ms por inferencia
 * espera más para no ponerse al rojo vivo ni congelar la pantalla.
 */
export function adaptiveDelayMs(inferenceMs: number, minMs = 500, maxMs = 3000): number {
  if (!Number.isFinite(inferenceMs) || inferenceMs <= 0) return minMs
  return Math.round(Math.min(maxMs, Math.max(minMs, inferenceMs * 1.5)))
}

// --------------------------------------------------------------------------- //
// Detección por mosaicos (vistas aéreas / vehículos pequeños)
// --------------------------------------------------------------------------- //

export interface PixelPrediction {
  class: string
  score: number
  /** [x, y, ancho, alto] en píxeles */
  bbox: [number, number, number, number]
}

export interface Tile {
  sx: number
  sy: number
  sw: number
  sh: number
}

/**
 * Recortes con que se analiza un fotograma: la imagen completa más una
 * cuadrícula `grid`×`grid` con traslape. Un auto visto desde arriba ocupa pocos
 * píxeles en la imagen completa y el modelo lo ignora; en un recorte se ve más
 * grande y sí lo reconoce.
 */
export function buildTiles(width: number, height: number, grid = 2, overlap = 0.25): Tile[] {
  const tiles: Tile[] = [{ sx: 0, sy: 0, sw: width, sh: height }]
  if (grid < 2) return tiles
  const tw = width / (grid - (grid - 1) * overlap)
  const th = height / (grid - (grid - 1) * overlap)
  const stepX = tw * (1 - overlap)
  const stepY = th * (1 - overlap)
  for (let r = 0; r < grid; r += 1) {
    for (let c = 0; c < grid; c += 1) {
      tiles.push({
        sx: Math.min(width - tw, c * stepX),
        sy: Math.min(height - th, r * stepY),
        sw: tw,
        sh: th,
      })
    }
  }
  return tiles
}

function pxIntersection(a: PixelPrediction['bbox'], b: PixelPrediction['bbox']): number {
  const w = Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0])
  const h = Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1])
  return w > 0 && h > 0 ? w * h : 0
}

/**
 * Une las detecciones de varios recortes: se queda con la más segura de cada
 * grupo y descarta las que se solapan con ella (IoU alto) o quedan casi
 * dentro de ella (cajas cortadas por el borde de un recorte).
 */
export function mergePredictions(predictions: PixelPrediction[], iouLimit = 0.45, containment = 0.8): PixelPrediction[] {
  const kept: PixelPrediction[] = []
  for (const p of [...predictions].sort((a, b) => b.score - a.score)) {
    const areaP = p.bbox[2] * p.bbox[3]
    const duplicate = kept.some((k) => {
      const inter = pxIntersection(p.bbox, k.bbox)
      if (inter <= 0) return false
      const areaK = k.bbox[2] * k.bbox[3]
      const union = areaP + areaK - inter
      return inter / union >= iouLimit || inter / Math.min(areaP, areaK) >= containment
    })
    if (!duplicate) kept.push(p)
  }
  return kept
}
