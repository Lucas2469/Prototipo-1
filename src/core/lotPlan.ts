/**
 * Maqueta guardada del lote y su relación con lo que ve la cámara ahora.
 *
 * El plano (mosaico) se arma una vez con un barrido. Después, cada fotograma en
 * vivo se ubica dentro del plano (traslación) y sus autos se pasan a las
 * coordenadas del plano: así los cajones guardados valen aunque la cámara se mueva.
 */

import type { Roi } from '../types'
import { CANVAS_H, CANVAS_W, fitToCanvas, type MaquetaCar, type MaquetaStall } from './maquetaImport'

/** Ancho (px) de la miniatura de bordes con la que se compara un fotograma con el plano */
export const LOCATE_THUMB_W = 160

export type LotPlanStatus = 'proposed' | 'confirmed'

export interface LotPlan {
  laneId: string
  status: LotPlanStatus
  /** Tamaño del plano (mosaico) en píxeles */
  w: number
  h: number
  /** Tamaño de un fotograma ya reducido (el mosaico se armó con fotogramas de este tamaño) */
  frameW: number
  frameH: number
  stalls: MaquetaStall[]
  cars: MaquetaCar[]
  lines: [number, number, number, number][]
  source: 'video' | 'camera' | 'import'
  /** El barrido volvió al punto de partida (vista completa) */
  closed: boolean
  frames: number
  createdAt: string
  updatedAt: string
}

/** Posición (px del plano) de la esquina superior izquierda del fotograma en vivo */
export interface Offset {
  x: number
  y: number
}

export type PixelBox = [number, number, number, number]

/** Caja del fotograma en vivo (px del video) → caja en px del plano */
export function liveToPlan(box: PixelBox, liveWidth: number, plan: Pick<LotPlan, 'frameW'>, offset: Offset): PixelBox {
  const s = plan.frameW / liveWidth
  return [box[0] * s + offset.x, box[1] * s + offset.y, box[2] * s, box[3] * s]
}

/** Caja en px del plano → caja del fotograma en vivo (px del video) */
export function planToLive(box: PixelBox, liveWidth: number, plan: Pick<LotPlan, 'frameW'>, offset: Offset): PixelBox {
  const s = liveWidth / plan.frameW
  return [(box[0] - offset.x) * s, (box[1] - offset.y) * s, box[2] * s, box[3] * s]
}

/** Caja en px del plano → caja normalizada sobre el lienzo de mapeo (el mismo que usan los cajones guardados) */
export function planBoxToCanvas(box: PixelBox, plan: Pick<LotPlan, 'w' | 'h'>): Roi {
  const fit = fitToCanvas(plan.w, plan.h)
  return {
    x: (box[0] * fit.scale + fit.offsetX) / CANVAS_W,
    y: (box[1] * fit.scale + fit.offsetY) / CANVAS_H,
    w: (box[2] * fit.scale) / CANVAS_W,
    h: (box[3] * fit.scale) / CANVAS_H,
  }
}

/**
 * Cajones que la cámara está viendo bien en este momento. Solo esos se pueden
 * dar por libres u ocupados; los demás conservan su último estado.
 * Un cajón cortado por el borde del plano cuenta si la parte que existe está a la vista.
 */
export function visibleStallIds(
  stalls: MaquetaStall[],
  plan: Pick<LotPlan, 'w' | 'h' | 'frameW' | 'frameH'>,
  offset: Offset,
  margin = 0.03,
): Set<string> {
  const out = new Set<string>()
  const mx = plan.frameW * margin
  const my = plan.frameH * margin
  for (const stall of stalls) {
    const xs = stall.poly.map((p) => p[0])
    const ys = stall.poly.map((p) => p[1])
    const x0 = Math.min(...xs)
    const x1 = Math.max(...xs)
    const y0 = Math.min(...ys)
    const y1 = Math.max(...ys)
    const cx0 = Math.max(0, x0)
    const cx1 = Math.min(plan.w, x1)
    const cy0 = Math.max(0, y0)
    const cy1 = Math.min(plan.h, y1)
    if (cx1 <= cx0 || cy1 <= cy0) continue
    // la parte del cajón que existe en el plano debe ser casi todo el cajón
    const kept = ((cx1 - cx0) * (cy1 - cy0)) / ((x1 - x0) * (y1 - y0))
    if (kept < 0.6) continue
    const inside =
      cx0 >= offset.x + (x0 < 0 ? 0 : mx) &&
      cx1 <= offset.x + plan.frameW - (x1 > plan.w ? 0 : mx) &&
      cy0 >= offset.y + (y0 < 0 ? 0 : my) &&
      cy1 <= offset.y + plan.frameH - (y1 > plan.h ? 0 : my)
    if (inside) out.add(stall.id)
  }
  return out
}

/** ¿La caja toca el borde del fotograma? (un auto cortado no se puede juzgar) */
export function touchesEdge(box: PixelBox, width: number, height: number, tolerance = 0.01): boolean {
  return (
    box[0] < tolerance * width ||
    box[1] < tolerance * height ||
    box[0] + box[2] > (1 - tolerance) * width ||
    box[1] + box[3] > (1 - tolerance) * height
  )
}

const numericId = (id: string) => Number(id.replace(/\D/g, '')) || 0

/**
 * Cajón del plano ↔ espacio del carril: el cajón i (por número) corresponde al
 * espacio i (por número). Es el mismo orden con el que se guardó el mapeo.
 */
export function stallSpaceMap(
  stalls: { id: string }[],
  spaces: { id: string; number: number }[],
): Record<string, string> {
  const orderedStalls = [...stalls].sort((a, b) => numericId(a.id) - numericId(b.id))
  const orderedSpaces = [...spaces].sort((a, b) => a.number - b.number)
  const out: Record<string, string> = {}
  orderedStalls.forEach((stall, index) => {
    const space = orderedSpaces[index]
    if (space) out[stall.id] = space.id
  })
  return out
}
