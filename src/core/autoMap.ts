/**
 * Mapeo automático de espacios a partir de los vehículos detectados.
 *
 * Idea: los vehículos estacionados se alinean en filas con una separación casi
 * regular. Si el sistema ve algunos autos de una fila, puede deducir dónde
 * están los cajones vacíos entre ellos (huecos) y a los lados (extensión de
 * la fila), y como se conoce cuántos espacios tiene el carril, completa la
 * cantidad exacta. El administrador revisa la propuesta y la ajusta si hace
 * falta; no se guarda nada sin su confirmación.
 *
 * Código puro (sin React ni Firestore) para poder probarlo con Vitest.
 */

import type { Roi } from '../types'
import { autoDistributeRois, clampRoi } from './vision'

export interface AutoMapResult {
  /** Regiones propuestas, en orden de lectura (fila por fila, de izquierda a derecha) */
  rois: Roi[]
  /** Cuántas salieron de vehículos realmente vistos */
  detected: number
  /** Cuántas se deducen (huecos y extremos de fila) */
  inferred: number
  rows: number
  /** 'distribuido' = no se vio ningún vehículo y solo se repartieron en cuadrícula */
  method: 'vehiculos' | 'distribuido'
}

interface Slot {
  cx: number
  cy: number
  w: number
  h: number
  real: boolean
}

function median(values: number[]): number {
  if (values.length === 0) return 0
  const sorted = [...values].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2
}

/** Recta y = a·x + b por mínimos cuadrados (si todos los x son iguales, pendiente 0) */
function fitLine(points: { x: number; y: number }[]): { a: number; b: number } {
  const n = points.length
  if (n < 2) return { a: 0, b: points[0]?.y ?? 0 }
  const mx = points.reduce((s, p) => s + p.x, 0) / n
  const my = points.reduce((s, p) => s + p.y, 0) / n
  let num = 0
  let den = 0
  for (const p of points) {
    num += (p.x - mx) * (p.y - my)
    den += (p.x - mx) ** 2
  }
  const a = den > 1e-9 ? num / den : 0
  return { a, b: my - a * mx }
}

/**
 * Separación entre cajones vecinos. Los autos visibles rara vez están pegados,
 * así que las distancias medidas son múltiplos del paso real (1×, 2×, 3×…).
 * Se busca el paso que mejor las explica como múltiplos enteros; ante empates,
 * el mayor (el paso más chico siempre "explica" cualquier distancia).
 */
export function estimatePitch(gaps: number[], vehicleWidth: number): number {
  const fallback = vehicleWidth * 1.15
  if (gaps.length === 0) return fallback
  let best = fallback
  let bestError = Infinity
  const from = vehicleWidth * 0.9
  const to = vehicleWidth * 2.2
  const step = vehicleWidth * 0.005
  for (let p = from; p <= to; p += step) {
    let error = 0
    for (const g of gaps) {
      const ratio = g / p
      error += Math.abs(ratio - Math.round(ratio))
    }
    error /= gaps.length
    if (error < bestError - 1e-3 || (Math.abs(error - bestError) <= 1e-3 && p > best)) {
      bestError = error
      best = p
    }
  }
  return best
}

export function autoMapSpaces(boxes: Roi[], count: number): AutoMapResult {
  if (count <= 0) return { rois: [], detected: 0, inferred: 0, rows: 0, method: 'distribuido' }
  if (boxes.length === 0) {
    return { rois: autoDistributeRois(count), detected: 0, inferred: count, rows: 0, method: 'distribuido' }
  }

  const medW = median(boxes.map((b) => b.w))
  const medH = median(boxes.map((b) => b.h))

  // 1) Agrupar en filas: cada vehículo se une a la fila cuya recta lo explica mejor
  const items = boxes
    .map((b) => ({ cx: b.x + b.w / 2, cy: b.y + b.h / 2, w: b.w, h: b.h }))
    .sort((p, q) => p.cx - q.cx)

  const rows: { members: typeof items }[] = []
  for (const item of items) {
    let best: { row: (typeof rows)[number]; error: number } | null = null
    for (const row of rows) {
      const line = fitLine(row.members.map((m) => ({ x: m.cx, y: m.cy })))
      const predicted = line.a * item.cx + line.b
      const error = Math.abs(predicted - item.cy)
      const last = row.members[row.members.length - 1]
      const reach = Math.abs(item.cx - last.cx) <= medW * 8
      if (error <= medH * 0.6 && reach && (!best || error < best.error)) best = { row, error }
    }
    if (best) best.row.members.push(item)
    else rows.push({ members: [item] })
  }

  // 2) Dentro de cada fila: paso entre cajones y relleno de huecos
  const slotsByRow: Slot[][] = []
  const pitches: number[] = []
  for (const row of rows) {
    const members = row.members
    const gaps: number[] = []
    for (let i = 1; i < members.length; i += 1) gaps.push(members[i].cx - members[i - 1].cx)
    const pitch = estimatePitch(gaps, medW)
    pitches.push(pitch)

    const slots: Slot[] = []
    members.forEach((m, i) => {
      if (i > 0) {
        const prev = members[i - 1]
        const dx = m.cx - prev.cx
        const k = Math.round(dx / pitch)
        for (let j = 1; j < k; j += 1) {
          const t = j / k
          slots.push({
            cx: prev.cx + dx * t,
            cy: prev.cy + (m.cy - prev.cy) * t,
            w: medW,
            h: medH,
            real: false,
          })
        }
      }
      slots.push({ cx: m.cx, cy: m.cy, w: m.w, h: m.h, real: true })
    })
    slotsByRow.push(slots)
  }

  // 3) Completar hasta `count` extendiendo los extremos de las filas más largas
  let total = slotsByRow.reduce((s, r) => s + r.length, 0)
  let guard = count * 4
  while (total < count && guard > 0) {
    guard -= 1
    let added = false
    const order = slotsByRow.map((_, i) => i).sort((a, b) => slotsByRow[b].length - slotsByRow[a].length)
    for (const index of order) {
      if (total >= count) break
      const slots = slotsByRow[index]
      const pitch = pitches[index]
      const first = slots[0]
      const last = slots[slots.length - 1]
      const line = fitLine(slots.map((s) => ({ x: s.cx, y: s.cy })))
      const right = { cx: last.cx + pitch, cy: line.a * (last.cx + pitch) + line.b }
      const left = { cx: first.cx - pitch, cy: line.a * (first.cx - pitch) + line.b }
      const inside = (c: { cx: number; cy: number }) => c.cx > 0.02 && c.cx < 0.98 && c.cy > 0.02 && c.cy < 0.98
      // Hacia el lado con más espacio libre en la imagen
      const preferRight = 1 - last.cx >= first.cx
      const candidates = preferRight ? [right, left] : [left, right]
      const pick = candidates.find(inside)
      if (!pick) continue
      const slot: Slot = { cx: pick.cx, cy: pick.cy, w: medW, h: medH, real: false }
      if (pick === right) slots.push(slot)
      else slots.unshift(slot)
      total += 1
      added = true
    }
    if (!added) break
  }

  // 4) Ordenar en lectura (filas de arriba abajo, cada una de izquierda a derecha)
  const ordered = slotsByRow
    .map((slots) => ({ slots, meanY: slots.reduce((s, x) => s + x.cy, 0) / slots.length }))
    .sort((a, b) => a.meanY - b.meanY)
    .flatMap((row) => [...row.slots].sort((a, b) => a.cx - b.cx))

  // Si sobran (más vehículos que espacios), se descartan primero los deducidos
  let kept = ordered
  if (kept.length > count) {
    const realOnes = kept.filter((s) => s.real)
    const surplus = kept.length - count
    if (realOnes.length >= count) {
      kept = realOnes.slice(0, count)
    } else {
      let toDrop = surplus
      kept = kept.filter((s) => {
        if (!s.real && toDrop > 0) {
          toDrop -= 1
          return false
        }
        return true
      })
    }
  }

  const rois = kept.map((s) => clampRoi({ x: s.cx - s.w / 2, y: s.cy - s.h / 2, w: s.w, h: s.h }))
  const detected = kept.filter((s) => s.real).length
  return { rois, detected, inferred: kept.length - detected, rows: slotsByRow.length, method: 'vehiculos' }
}

// --------------------------------------------------------------------------- //
// Estabilizar varias lecturas: quedarse con lo que no se mueve
// --------------------------------------------------------------------------- //

function iou(a: Roi, b: Roi): number {
  const w = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)
  const h = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y)
  if (w <= 0 || h <= 0) return 0
  const inter = w * h
  return inter / (a.w * a.h + b.w * b.h - inter)
}

/**
 * Une las detecciones de varios fotogramas y conserva los vehículos que
 * aparecen en el mismo lugar en una parte suficiente de ellos (los estacionados).
 * Los que pasan en movimiento se descartan. Si el video se mueve tanto que casi
 * nada queda quieto, se usa el fotograma con más vehículos.
 */
export function stableVehicles(frames: Roi[][], minShare = 0.4, minIou = 0.5): Roi[] {
  const usable = frames.filter((f) => f.length > 0)
  if (usable.length === 0) return []
  if (usable.length === 1) return usable[0]

  const clusters: { box: Roi; hits: number }[] = []
  for (const frame of usable) {
    for (const box of frame) {
      const match = clusters.find((c) => iou(c.box, box) >= minIou)
      if (match) {
        match.hits += 1
        const n = match.hits
        match.box = {
          x: (match.box.x * (n - 1) + box.x) / n,
          y: (match.box.y * (n - 1) + box.y) / n,
          w: (match.box.w * (n - 1) + box.w) / n,
          h: (match.box.h * (n - 1) + box.h) / n,
        }
      } else {
        clusters.push({ box: { ...box }, hits: 1 })
      }
    }
  }

  const needed = Math.max(2, Math.ceil(usable.length * minShare))
  const stable = clusters.filter((c) => c.hits >= needed).map((c) => c.box)
  if (stable.length >= 2) return stable
  return usable.reduce((best, f) => (f.length > best.length ? f : best), usable[0])
}
