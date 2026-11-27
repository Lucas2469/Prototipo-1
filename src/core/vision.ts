/**
 * Lógica de asignación "vehículo detectado → espacio de estacionamiento".
 *
 * Esta es la mejora que pedía el manual técnico (sección 12, punto 3): en vez
 * de contar vehículos totales del frame y marcar los primeros N espacios como
 * ocupados, cada espacio tiene una región de interés (ROI) sobre el fotograma
 * y se decide su estado por el solapamiento real con las cajas detectadas.
 *
 * Es código puro (sin React ni Firestore) para poder probarlo con Vitest y
 * para que `vision/detect.py` replique exactamente la misma lógica.
 */

import type { Detection, MisplacedType, Roi } from '../types'
import { VEHICLE_CLASS_NAMES, occupancyFromClassName } from './models'

/** Clases COCO que contamos como vehículo (coinciden con las de detect.py) */
export const VEHICLE_CLASSES = new Set<string>([
  ...VEHICLE_CLASS_NAMES,
  // Nombres que usan los modelos de caja orientada entrenados con DOTAv1
  'small vehicle',
  'large vehicle',
  'small-vehicle',
  'large-vehicle',
])

export interface SpaceRoi {
  spaceId: string
  roi: Roi
}

export interface DetectionOptions {
  /** Confianza mínima para aceptar una detección (0–1) */
  confidenceThreshold: number
  /** Proporción del espacio que debe cubrir el vehículo para marcarlo ocupado */
  overlapThreshold: number
  /**
   * Desviación máxima (grados) entre el ángulo del vehículo y el del cajón
   * antes de reportarlo como torcido. Solo aplica con modelos orientados.
   */
  angleToleranceDeg?: number
}

export const DEFAULT_DETECTION_OPTIONS: DetectionOptions = {
  confidenceThreshold: 0.45,
  overlapThreshold: 0.35,
  angleToleranceDeg: 25,
}

export interface OccupancyResult {
  spaceId: string
  occupied: boolean
  confidence: number
  coverage: number
}

export interface MisplacedFinding {
  spaceId: string
  type: MisplacedType
  confidence: number
  box: Roi
  /** Desviación del vehículo respecto del cajón, si el modelo da ángulo */
  angleDeltaDeg?: number
}

export const MISPLACED_LABELS: Record<MisplacedType, string> = {
  double_occupancy: 'Vehículo ocupando dos espacios',
  outside_space: 'Vehículo fuera del espacio delimitado',
  double_parking: 'Vehículo detenido en doble fila',
  misaligned: 'Vehículo torcido dentro del espacio',
}

export function area(r: Roi): number {
  return Math.max(0, r.w) * Math.max(0, r.h)
}

export function intersectionArea(a: Roi, b: Roi): number {
  const x1 = Math.max(a.x, b.x)
  const y1 = Math.max(a.y, b.y)
  const x2 = Math.min(a.x + a.w, b.x + b.w)
  const y2 = Math.min(a.y + a.h, b.y + b.h)
  return Math.max(0, x2 - x1) * Math.max(0, y2 - y1)
}

/** Intersección sobre unión entre dos cajas */
export function iou(a: Roi, b: Roi): number {
  const inter = intersectionArea(a, b)
  const union = area(a) + area(b) - inter
  return union > 0 ? inter / union : 0
}

/** Proporción del espacio delimitado que queda cubierta por el vehículo */
export function roiCoverage(roi: Roi, box: Roi): number {
  const roiArea = area(roi)
  return roiArea > 0 ? intersectionArea(roi, box) / roiArea : 0
}

/** Proporción del vehículo que cae dentro del espacio delimitado */
export function boxInside(roi: Roi, box: Roi): number {
  const boxArea = area(box)
  return boxArea > 0 ? intersectionArea(roi, box) / boxArea : 0
}

export function vehicleDetections(detections: Detection[], opts: DetectionOptions): Detection[] {
  return detections.filter(
    (d) => VEHICLE_CLASSES.has(d.className) && d.confidence >= opts.confidenceThreshold,
  )
}

/** Convierte una caja en píxeles a coordenadas normalizadas (0–1) */
export function normalizeBox(
  box: { x: number; y: number; w: number; h: number },
  frameWidth: number,
  frameHeight: number,
): Roi {
  if (frameWidth <= 0 || frameHeight <= 0) return { x: 0, y: 0, w: 0, h: 0 }
  return {
    x: box.x / frameWidth,
    y: box.y / frameHeight,
    w: box.w / frameWidth,
    h: box.h / frameHeight,
  }
}

/**
 * Calcula el estado de cada espacio delimitado a partir de las detecciones.
 * Un espacio queda ocupado si algún vehículo cubre al menos `overlapThreshold`
 * de su región.
 */
export function computeOccupancy(
  rois: SpaceRoi[],
  detections: Detection[],
  opts: DetectionOptions = DEFAULT_DETECTION_OPTIONS,
): OccupancyResult[] {
  const valid = vehicleDetections(detections, opts)

  return rois.map(({ spaceId, roi }) => {
    let best: Detection | undefined
    let bestCoverage = 0
    for (const det of valid) {
      const coverage = roiCoverage(roi, det.box)
      if (coverage > bestCoverage) {
        bestCoverage = coverage
        best = det
      }
    }

    const occupied = !!best && bestCoverage >= opts.overlapThreshold
    return {
      spaceId,
      occupied,
      coverage: round(bestCoverage, 3),
      confidence: occupied
        ? round(best!.confidence, 2)
        : round(Math.min(0.99, 0.75 + (1 - bestCoverage) * 0.24), 2),
    }
  })
}

/**
 * Diferencia entre dos orientaciones, en grados.
 * Un rectángulo se ve igual girado 180°, así que el resultado va de 0 a 90:
 * un auto a 175° y un cajón a 0° están desviados 5°, no 175°.
 */
export function angleDifference(a: number, b: number): number {
  const diff = Math.abs(((a - b) % 180) + 180) % 180
  return round(Math.min(diff, 180 - diff), 1)
}

/**
 * ¿El vehículo quedó torcido dentro del cajón?
 * Necesita un modelo de caja orientada (YOLOv8-OBB): sin `angle` en la
 * detección no hay nada que comparar y devuelve null.
 */
export function misalignment(det: Detection, roi: Roi): number | null {
  if (det.angle === undefined || Number.isNaN(det.angle)) return null
  return angleDifference(det.angle, roi.angle ?? 0)
}

/**
 * Identifica usos indebidos del espacio (perfil, módulo 5.2):
 * - ocupación doble: un vehículo invade dos espacios;
 * - fuera del espacio: la mayor parte del vehículo queda fuera del cajón;
 * - doble fila: el vehículo está en la calzada, sin ocupar ningún espacio;
 * - torcido: está dentro del cajón pero mal alineado (solo con modelo orientado).
 */
export function detectMisplaced(
  rois: SpaceRoi[],
  detections: Detection[],
  opts: DetectionOptions = DEFAULT_DETECTION_OPTIONS,
): MisplacedFinding[] {
  const findings: MisplacedFinding[] = []
  if (rois.length === 0) return findings

  for (const det of vehicleDetections(detections, opts)) {
    const shares = rois
      .map(({ spaceId, roi }) => ({ spaceId, roi, inside: boxInside(roi, det.box) }))
      .sort((a, b) => b.inside - a.inside)

    const invaded = shares.filter((s) => s.inside >= 0.25)
    const best = shares[0]

    if (invaded.length >= 2) {
      findings.push({
        spaceId: invaded[0].spaceId,
        type: 'double_occupancy',
        confidence: det.confidence,
        box: det.box,
      })
    } else if (best.inside > 0.1 && best.inside < 0.6) {
      findings.push({
        spaceId: best.spaceId,
        type: 'outside_space',
        confidence: det.confidence,
        box: det.box,
      })
    } else if (best.inside <= 0.1) {
      findings.push({
        spaceId: nearestSpaceId(rois, det.box),
        type: 'double_parking',
        confidence: det.confidence,
        box: det.box,
      })
    } else {
      // El vehículo está bien encajado: queda revisar si entró torcido.
      const delta = misalignment(det, best.roi)
      const tolerance = opts.angleToleranceDeg ?? DEFAULT_DETECTION_OPTIONS.angleToleranceDeg!
      if (delta !== null && delta > tolerance) {
        findings.push({
          spaceId: best.spaceId,
          type: 'misaligned',
          confidence: det.confidence,
          box: det.box,
          angleDeltaDeg: delta,
        })
      }
    }
  }

  return findings
}

/**
 * Ocupación cuando el modelo ya fue entrenado sobre estacionamientos
 * (PKLot / CNRPark): sus clases son `space-empty` y `space-occupied`, así que
 * no hace falta geometría para decidir — basta con ver qué etiqueta cayó
 * encima de cada cajón. Se elige la detección que más lo cubre.
 */
export function computeOccupancyFromClasses(
  rois: SpaceRoi[],
  detections: Detection[],
  opts: DetectionOptions = DEFAULT_DETECTION_OPTIONS,
): OccupancyResult[] {
  const labelled = detections
    .filter((d) => d.confidence >= opts.confidenceThreshold)
    .map((d) => ({ det: d, state: occupancyFromClassName(d.className) }))
    .filter((d): d is { det: Detection; state: 'occupied' | 'empty' } => d.state !== null)

  return rois.map(({ spaceId, roi }) => {
    let best: { det: Detection; state: 'occupied' | 'empty' } | undefined
    let bestOverlap = 0
    for (const candidate of labelled) {
      const overlap = iou(roi, candidate.det.box)
      if (overlap > bestOverlap) {
        bestOverlap = overlap
        best = candidate
      }
    }

    // Sin etiqueta encima del cajón no inventamos nada: lo damos por libre
    // con confianza baja, para que se note que el modelo no lo vio.
    if (!best || bestOverlap < 0.1) {
      return { spaceId, occupied: false, coverage: round(bestOverlap, 3), confidence: 0.5 }
    }
    return {
      spaceId,
      occupied: best.state === 'occupied',
      coverage: round(bestOverlap, 3),
      confidence: round(best.det.confidence, 2),
    }
  })
}

function nearestSpaceId(rois: SpaceRoi[], box: Roi): string {
  const cx = box.x + box.w / 2
  let bestId = rois[0].spaceId
  let bestDist = Infinity
  for (const { spaceId, roi } of rois) {
    const dist = Math.abs(roi.x + roi.w / 2 - cx)
    if (dist < bestDist) {
      bestDist = dist
      bestId = spaceId
    }
  }
  return bestId
}

/**
 * Distribuye automáticamente las regiones de los espacios sobre el fotograma.
 * Sirve como punto de partida para el mapeo: el administrador ajusta después
 * cada región arrastrándola sobre el video real.
 */
export function autoDistributeRois(count: number): Roi[] {
  if (count <= 0) return []
  const rows = count > 8 ? 2 : 1
  const perRow = Math.ceil(count / rows)
  const marginX = 0.04
  const gap = 0.012
  const w = (1 - marginX * 2 - gap * (perRow - 1)) / perRow
  const rowTops = rows === 1 ? [0.5] : [0.3, 0.64]
  const h = rows === 1 ? 0.3 : 0.26

  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    return {
      x: round(marginX + col * (w + gap), 3),
      y: rowTops[row],
      w: round(w, 3),
      h,
    }
  })
}

/** Mantiene una región dentro del fotograma y con tamaño mínimo utilizable */
export function clampRoi(roi: Roi): Roi {
  const w = Math.min(Math.max(roi.w, 0.02), 1)
  const h = Math.min(Math.max(roi.h, 0.02), 1)
  return {
    x: round(Math.min(Math.max(roi.x, 0), 1 - w), 3),
    y: round(Math.min(Math.max(roi.y, 0), 1 - h), 3),
    w: round(w, 3),
    h: round(h, 3),
    ...(roi.angle ? { angle: normalizeAngle(roi.angle) } : {}),
  }
}

/** Deja el ángulo en el rango [0, 180): un cajón girado 190° es uno de 10° */
export function normalizeAngle(degrees: number): number {
  const value = ((degrees % 180) + 180) % 180
  return round(value, 1)
}

function round(n: number, decimals: number): number {
  const factor = 10 ** decimals
  return Math.round(n * factor) / factor
}
