/**
 * Mapeo automático desde una vista aérea (puerto a TypeScript de
 * vision/automap.py + vision/mosaic_map.py).
 *
 * 1. Une los vehículos vistos en varios fotogramas (ya puestos en un plano
 *    común) y descarta los que no se repiten.
 * 2. Mide la dirección de las rayas pintadas con los bordes de la imagen.
 * 3. Los autos se estacionan con su largo a lo largo de las rayas: se agrupan
 *    en columnas perpendiculares a ellas y se completan los huecos entre autos.
 *
 * Todo en píxeles del plano. Código puro: se prueba con Vitest sin navegador.
 */

import type { MaquetaData, MaquetaStall } from './maquetaImport'

export type Box = [number, number, number, number]

/** Un vehículo visto en un fotograma, ya en coordenadas del plano */
export interface FrameHit {
  box: Box
  conf: number
  /** La caja toca el borde del fotograma: el auto puede estar cortado */
  edge: boolean
}

export interface VehicleCluster {
  box: Box
  n: number
  conf: number
  partial: boolean
}

function overlap(a: Box, b: Box): number {
  const ix = Math.max(0, Math.min(a[0] + a[2], b[0] + b[2]) - Math.max(a[0], b[0]))
  const iy = Math.max(0, Math.min(a[1] + a[3], b[1] + b[3]) - Math.max(a[1], b[1]))
  return ix * iy
}
const iou = (a: Box, b: Box) => {
  const i = overlap(a, b)
  return i / (a[2] * a[3] + b[2] * b[3] - i + 1e-9)
}
const containment = (a: Box, b: Box) => overlap(a, b) / (Math.min(a[2] * a[3], b[2] * b[3]) + 1e-9)

/**
 * Agrupa las detecciones del mismo auto en distintos fotogramas. Un auto solo
 * cuenta si se repite en `minHits` fotogramas o tiene confianza ≥ 0.5.
 */
export function mergeVehicleHits(hits: FrameHit[], minHits = 2): VehicleCluster[] {
  const clusters: VehicleCluster[] = []
  for (const hit of hits) {
    if (hit.edge && clusters.some((k) => !k.partial && containment(k.box, hit.box) > 0.5)) continue
    const found = clusters.find((k) => iou(k.box, hit.box) > 0.3 || containment(k.box, hit.box) > (hit.edge ? 0.5 : 0.7))
    if (found) {
      const n = found.n
      found.box = found.box.map((v, j) => (v * n + hit.box[j]) / (n + 1)) as Box
      found.n = n + 1
      found.conf = Math.max(found.conf, hit.conf)
      found.partial = found.partial && hit.edge
    } else {
      clusters.push({ box: [...hit.box] as Box, n: 1, conf: hit.conf, partial: hit.edge })
    }
  }
  return clusters.filter((k) => k.n >= minHits || k.conf >= 0.5)
}

/**
 * Limpia los grupos de vehículos de un barrido denso: quita los que se vieron
 * muy pocas veces con poca confianza, los de forma que no es de auto (sombras,
 * postes, cercas), los fragmentos diminutos que asoman por el borde y los que
 * están casi dentro de otro más sólido.
 */
export function refineClusters(clusters: VehicleCluster[], minHits = 2): VehicleCluster[] {
  const solid = clusters.filter((k) => k.n >= Math.max(minHits, 4) && !k.partial && k.conf >= 0.5)
  const refArea = solid.length >= 2 ? median(solid.map((k) => k.box[2] * k.box[3])) : null
  const maxN = Math.max(0, ...clusters.map((k) => k.n))
  const kept = clusters.filter((k) => {
    const [, , w, h] = k.box
    // Con pocas vistas solo se acepta un auto entero y bien visto (los que cruzan rápido por el borde)
    const brief = k.n >= 2 && k.conf >= 0.65 && !k.partial
    if (k.n < minHits && !brief) return false
    if (k.conf < 0.4) return false
    if (k.n < Math.max(3, 0.1 * maxN) && k.conf < 0.6 && !brief) return false
    const aspect = Math.max(w, h) / Math.max(1, Math.min(w, h))
    if (aspect > (k.partial ? 4 : 2.9)) return false
    if (refArea && w * h < (k.partial ? 0.12 : 0.35) * refArea) return false
    return true
  })
  // Un grupo flojo casi contenido en otro más visto es el mismo auto
  return kept.filter((k) => !kept.some((o) => o !== k && o.n > k.n && containment(o.box, k.box) > 0.6))
}

// --------------------------------------------------------------------------- //
// Rayas pintadas: dirección y paso
// --------------------------------------------------------------------------- //

const PERIOD = Math.PI

export interface LineGeometry {
  /** Dirección de las rayas, en radianes [0, π) */
  theta: number
  /** Separación entre rayas vecinas, en píxeles del plano (null si no se pudo medir) */
  pitch: number | null
}

/** Desenfoque de caja 3×3 en el lugar: suaviza los escalones de las rayas inclinadas */
function blur(data: Float32Array, w: number, h: number): void {
  const src = data.slice()
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      let s = 0
      for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) s += src[(y + dy) * w + x + dx]
      data[y * w + x] = s / 9
    }
  }
}

/**
 * Dirección dominante de las rayas con el histograma de orientaciones de los
 * bordes fuertes (se ignoran los vehículos). `rgba` es el plano reducido por
 * `scale` (< 1) respecto de las coordenadas de `masks`.
 */
export function estimateLineGeometry(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  masks: Box[],
  scale: number,
  vehicleShort: number,
): LineGeometry | null {
  const gray = new Float32Array(w * h)
  const valid = new Uint8Array(w * h)
  for (let i = 0; i < w * h; i += 1) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
    valid[i] = rgba[i * 4 + 3] > 0 ? 1 : 0
  }
  blur(gray, w, h)
  blur(gray, w, h)
  for (const m of masks) {
    const pad = 0.08 * Math.max(m[2], m[3])
    const x0 = Math.max(0, Math.floor((m[0] - pad) * scale))
    const x1 = Math.min(w, Math.ceil((m[0] + m[2] + pad) * scale))
    const y0 = Math.max(0, Math.floor((m[1] - pad) * scale))
    const y1 = Math.min(h, Math.ceil((m[1] + m[3] + pad) * scale))
    for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) valid[y * w + x] = 0
  }

  const mags = new Float32Array(w * h)
  const angs = new Float32Array(w * h)
  let sum = 0
  let sum2 = 0
  let count = 0
  for (let y = 2; y < h - 2; y += 1) {
    for (let x = 2; x < w - 2; x += 1) {
      const i = y * w + x
      // ni el píxel ni su vecindad pueden ser vehículo o vacío del mosaico
      if (!valid[i] || !valid[i - 2] || !valid[i + 2] || !valid[i - 2 * w] || !valid[i + 2 * w]) continue
      const gx = gray[i + 1] - gray[i - 1]
      const gy = gray[i + w] - gray[i - w]
      const m = Math.hypot(gx, gy)
      mags[i] = m
      // la raya es perpendicular al gradiente
      angs[i] = (Math.atan2(gy, gx) + Math.PI / 2 + 2 * PERIOD) % PERIOD
      sum += m
      sum2 += m * m
      count += 1
    }
  }
  if (count < 200) return null
  const mean = sum / count
  const sd = Math.sqrt(Math.max(sum2 / count - mean * mean, 0))
  const threshold = mean + 1.5 * sd

  const bins = 180
  const hist = new Float64Array(bins)
  for (let i = 0; i < w * h; i += 1) {
    if (mags[i] < threshold) continue
    hist[Math.min(bins - 1, Math.floor((angs[i] / PERIOD) * bins))] += mags[i]
  }
  const smooth = new Float64Array(bins)
  for (let b = 0; b < bins; b += 1) {
    for (let k = -3; k <= 3; k += 1) smooth[b] += hist[(b + k + bins) % bins]
  }
  let peak = 0
  for (let b = 1; b < bins; b += 1) if (smooth[b] > smooth[peak]) peak = b
  if (smooth[peak] <= 0) return null

  // media circular (periodo π) alrededor del pico
  const centre = ((peak + 0.5) / bins) * PERIOD
  let s = 0
  let c = 0
  for (let i = 0; i < w * h; i += 1) {
    if (mags[i] < threshold) continue
    const d = Math.min(Math.abs(angs[i] - centre), PERIOD - Math.abs(angs[i] - centre))
    if (d > (10 * Math.PI) / 180) continue
    s += mags[i] * Math.sin(2 * angs[i])
    c += mags[i] * Math.cos(2 * angs[i])
  }
  const theta = ((Math.atan2(s, c) / 2) % PERIOD + PERIOD) % PERIOD

  // Paso entre rayas: picos del perfil de energía a lo largo de d (perpendicular)
  const sin = Math.sin(theta)
  const cos = Math.cos(theta)
  const near = (8 * Math.PI) / 180
  let dMin = Infinity
  let dMax = -Infinity
  const proj: { d: number; m: number }[] = []
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * w + x
      if (mags[i] < threshold) continue
      const diff = Math.min(Math.abs(angs[i] - theta), PERIOD - Math.abs(angs[i] - theta))
      if (diff > near) continue
      const d = -x * sin + y * cos
      proj.push({ d, m: mags[i] })
      dMin = Math.min(dMin, d)
      dMax = Math.max(dMax, d)
    }
  }
  let pitch: number | null = null
  if (proj.length > 50 && dMax > dMin) {
    const size = Math.ceil(dMax - dMin) + 1
    const prof = new Float64Array(size)
    for (const p of proj) prof[Math.floor(p.d - dMin)] += p.m
    const sm = new Float64Array(size)
    for (let i = 0; i < size; i += 1) for (let k = -2; k <= 2; k += 1) sm[i] += prof[Math.min(size - 1, Math.max(0, i + k))]
    const top = Math.max(...sm)
    const minSep = Math.max(4, 0.4 * vehicleShort * scale)
    const peaks: number[] = []
    for (let i = 1; i < size - 1; i += 1) {
      if (sm[i] >= 0.35 * top && sm[i] >= sm[i - 1] && sm[i] > sm[i + 1]) {
        if (peaks.length && i - peaks[peaks.length - 1] < minSep) {
          if (sm[i] > sm[peaks[peaks.length - 1]]) peaks[peaks.length - 1] = i
        } else peaks.push(i)
      }
    }
    const lo = 0.6 * vehicleShort * scale
    const hi = 2.2 * vehicleShort * scale
    const gaps = peaks
      .slice(1)
      .map((p, k) => p - peaks[k])
      .filter((g) => g >= lo && g <= hi)
      .sort((a, b) => a - b)
    if (gaps.length) pitch = gaps[Math.floor(gaps.length / 2)] / scale
  }
  return { theta, pitch }
}

// --------------------------------------------------------------------------- //
// Cajones a partir de los vehículos
// --------------------------------------------------------------------------- //

const toXY = (t: number, d: number, th: number): [number, number] => [
  t * Math.cos(th) - d * Math.sin(th),
  t * Math.sin(th) + d * Math.cos(th),
]
const fromXY = (x: number, y: number, th: number): [number, number] => [
  x * Math.cos(th) + y * Math.sin(th),
  -x * Math.sin(th) + y * Math.cos(th),
]
const quad = (t0: number, t1: number, d0: number, d1: number, th: number): [number, number][] => [
  toXY(t0, d0, th),
  toXY(t1, d0, th),
  toXY(t1, d1, th),
  toXY(t0, d1, th),
]

const median = (values: number[]) => {
  const s = [...values].sort((a, b) => a - b)
  const m = Math.floor(s.length / 2)
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2
}

export interface StallResult {
  stalls: MaquetaStall[]
  theta: number
  pitch: number
}

/**
 * Cajones propuestos: uno por vehículo visto y uno por cada hueco entre autos
 * de la misma columna. Los autos cortados por el borde quedan «indeterminados».
 */
export function stallsFromVehicles(
  vehicles: VehicleCluster[],
  size: { w: number; h: number },
  geometry?: Partial<LineGeometry> | null,
): StallResult | null {
  if (vehicles.length === 0) return null
  const boxes = vehicles.map((v) => v.box)
  const med_long = median(boxes.map((b) => Math.max(b[2], b[3])))
  const med_short = median(boxes.map((b) => Math.min(b[2], b[3])))
  let theta = geometry?.theta
  if (theta == null) {
    const wide = boxes.filter((b) => b[2] >= b[3]).length
    theta = wide >= boxes.length / 2 ? 0 : Math.PI / 2
  }
  const proj = boxes.map((b) => fromXY(b[0] + b[2] / 2, b[1] + b[3] / 2, theta))

  const order = proj.map((_, i) => i).sort((a, b) => proj[a][0] - proj[b][0])
  const cols: number[][] = []
  for (const idx of order) {
    const last = cols[cols.length - 1]
    const mean = last ? last.reduce((s, j) => s + proj[j][0], 0) / last.length : 0
    if (last && Math.abs(proj[idx][0] - mean) <= med_long * 0.6) last.push(idx)
    else cols.push([idx])
  }

  // El paso medido en las rayas solo se acepta si es creíble para el tamaño de los autos
  // (sombras y bordes dobles dan separaciones falsas); si no, se usa el ancho del auto + holgura.
  const expected = med_short * 1.12
  const measured = geometry?.pitch ?? null
  const pitch = measured && measured >= 0.8 * expected && measured <= 1.4 * expected ? measured : expected
  const depth = med_long
  const stalls: MaquetaStall[] = []
  const inside = (poly: [number, number][]) => {
    const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length
    const cy = poly.reduce((s, p) => s + p[1], 0) / poly.length
    return cx >= -0.02 * size.w && cx <= 1.02 * size.w && cy >= -0.02 * size.h && cy <= 1.02 * size.h
  }

  for (const col of cols) {
    const tMean = col.reduce((s, j) => s + proj[j][0], 0) / col.length
    const items = col.map((j) => ({ d: proj[j][1], v: vehicles[j] })).sort((a, b) => a.d - b.d)
    const slots: { d: number; real: VehicleCluster | null }[] = [{ d: items[0].d, real: items[0].v }]
    for (let k = 1; k < items.length; k += 1) {
      const a = items[k - 1].d
      const b = items[k].d
      const n = Math.max(1, Math.round((b - a) / pitch))
      for (let m = 1; m < n; m += 1) slots.push({ d: a + ((b - a) * m) / n, real: null })
      slots.push({ d: b, real: items[k].v })
    }
    for (const slot of slots) {
      const poly = quad(tMean - depth / 2, tMean + depth / 2, slot.d - pitch / 2, slot.d + pitch / 2, theta)
      if (!inside(poly)) continue
      stalls.push({
        id: '',
        poly: poly.map((p) => [Math.round(p[0]), Math.round(p[1])] as [number, number]),
        state: slot.real ? (slot.real.partial ? 'unknown' : 'occupied') : 'available',
        source: slot.real ? 'vehicles' : 'extrapolated',
        conf: slot.real ? 0.7 : 0.4,
      })
    }
  }
  stalls.forEach((s, i) => {
    s.id = `E${i + 1}`
  })
  return { stalls, theta, pitch }
}

/** Resultado listo para la maqueta y para importar al mapeo de espacios */
export function buildAerialMaqueta(
  clusters: VehicleCluster[],
  size: { w: number; h: number },
  geometry?: Partial<LineGeometry> | null,
): (MaquetaData & { theta: number; pitch: number }) | null {
  const result = stallsFromVehicles(clusters, size, geometry)
  if (!result) return null
  return {
    w: size.w,
    h: size.h,
    stalls: result.stalls,
    cars: clusters.map((k) => ({ box: k.box.map(Math.round) as Box, conf: k.conf, partial: k.partial })),
    lines: [],
    theta: result.theta,
    pitch: result.pitch,
  }
}
