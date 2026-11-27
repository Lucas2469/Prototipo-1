import type { Roi, SpaceStatus } from '../types'
import { clampRoi, normalizeAngle } from './vision'

/** Lienzo del editor de mapeo (16:9). Los ROI se guardan normalizados a este lienzo. */
export const CANVAS_W = 1600
export const CANVAS_H = 900

export type MaquetaPoint = [number, number]

export interface MaquetaStall {
  id: string
  poly: MaquetaPoint[]
  state: SpaceStatus
  source: string
  conf: number
}

export interface MaquetaCar {
  box: [number, number, number, number]
  conf: number
  partial: boolean
}

/** Resultado de `python mosaic_map.py` (archivo maqueta.json) */
export interface MaquetaData {
  w: number
  h: number
  stalls: MaquetaStall[]
  cars: MaquetaCar[]
  lines: [number, number, number, number][]
}

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n)

/** mosaic_map.py usa free/occupied/unknown; la app usa available/occupied/unknown */
function toSpaceStatus(value: unknown): SpaceStatus {
  if (value === 'free' || value === 'available') return 'available'
  if (value === 'occupied') return 'occupied'
  return 'unknown'
}

/** Valida el JSON de la maqueta; devuelve datos o un mensaje para el usuario */
export function parseMaqueta(raw: unknown): { data: MaquetaData } | { error: string } {
  if (!raw || typeof raw !== 'object') return { error: 'El archivo no es una maqueta válida.' }
  const obj = raw as Record<string, unknown>
  if (!finite(obj.w) || !finite(obj.h) || obj.w <= 0 || obj.h <= 0) {
    return { error: 'La maqueta no trae el tamaño del plano (w, h). Usa el maqueta.json que genera mosaic_map.py.' }
  }
  if (!Array.isArray(obj.stalls) || obj.stalls.length === 0) {
    return { error: 'La maqueta no tiene cajones propuestos.' }
  }

  const stalls: MaquetaStall[] = []
  for (const item of obj.stalls) {
    const s = item as Record<string, unknown>
    const poly = s?.poly
    if (
      !Array.isArray(poly) ||
      poly.length !== 4 ||
      !poly.every((p) => Array.isArray(p) && p.length === 2 && finite(p[0]) && finite(p[1]))
    ) {
      return { error: `El cajón ${String(s?.id ?? '?')} no tiene cuatro esquinas válidas.` }
    }
    stalls.push({
      id: String(s.id ?? `E${stalls.length + 1}`),
      poly: poly as MaquetaPoint[],
      state: toSpaceStatus(s.state),
      source: String(s.source ?? ''),
      conf: finite(s.conf) ? s.conf : 0,
    })
  }

  const cars: MaquetaCar[] = Array.isArray(obj.cars)
    ? obj.cars.flatMap((c) => {
        const car = c as Record<string, unknown>
        const box = car?.box
        if (!Array.isArray(box) || box.length !== 4 || !box.every(finite)) return []
        return [{ box: box as MaquetaCar['box'], conf: finite(car.conf) ? car.conf : 0, partial: !!car.partial }]
      })
    : []

  const lines = Array.isArray(obj.lines)
    ? (obj.lines.filter((l) => Array.isArray(l) && l.length === 4 && l.every(finite)) as MaquetaData['lines'])
    : []

  return { data: { w: obj.w, h: obj.h, stalls, cars, lines } }
}

/** Ajuste del plano dentro del lienzo 16:9 sin deformarlo (se centra con barras) */
export function fitToCanvas(w: number, h: number) {
  const scale = Math.min(CANVAS_W / w, CANVAS_H / h)
  return { scale, offsetX: (CANVAS_W - w * scale) / 2, offsetY: (CANVAS_H - h * scale) / 2 }
}

/** Cuadrilátero (cuatro esquinas del plano) -> región rotada normalizada al lienzo */
export function polyToRoi(poly: MaquetaPoint[], plan: { w: number; h: number }): Roi {
  const { scale, offsetX, offsetY } = fitToCanvas(plan.w, plan.h)
  const [p0, p1, p2] = poly
  const wLen = Math.hypot(p1[0] - p0[0], p1[1] - p0[1])
  const hLen = Math.hypot(p2[0] - p1[0], p2[1] - p1[1])
  const angle = (Math.atan2(p1[1] - p0[1], p1[0] - p0[0]) * 180) / Math.PI
  const cx = poly.reduce((sum, p) => sum + p[0], 0) / poly.length
  const cy = poly.reduce((sum, p) => sum + p[1], 0) / poly.length
  const w = (wLen * scale) / CANVAS_W
  const h = (hLen * scale) / CANVAS_H
  return clampRoi({
    x: (cx * scale + offsetX) / CANVAS_W - w / 2,
    y: (cy * scale + offsetY) / CANVAS_H - h / 2,
    w,
    h,
    angle: normalizeAngle(angle),
  })
}

/** Orden natural de los cajones propuestos: E1, E2, … E10 */
function stallOrder(a: MaquetaStall, b: MaquetaStall) {
  return a.id.localeCompare(b.id, undefined, { numeric: true })
}

/**
 * Reparte los cajones propuestos entre los espacios registrados del carril
 * (en orden). Si sobran cajones o espacios se informa cuántos.
 */
export function assignStalls(data: MaquetaData, spaceCount: number) {
  const ordered = [...data.stalls].sort(stallOrder)
  const used = ordered.slice(0, spaceCount)
  return {
    rois: used.map((stall) => polyToRoi(stall.poly, data)),
    used: used.length,
    leftoverStalls: Math.max(ordered.length - spaceCount, 0),
    leftoverSpaces: Math.max(spaceCount - ordered.length, 0),
  }
}
