/**
 * Movimiento entre fotogramas de un video con cámara en movimiento (dron).
 *
 * Estima solo la traslación entre fotogramas consecutivos comparando los
 * bordes (gradiente) de miniaturas: es lo que permite poner las detecciones de
 * todos los fotogramas en un mismo plano. No corrige giro ni zoom: si el dron
 * gira o se acerca mucho, la alineación empeora y el resultado lo avisa.
 */

export interface Thumb {
  w: number
  h: number
  data: Float32Array
}

export interface Pyramid {
  /** Resolución fina (se usa para afinar) */
  fine: Thumb
  /** Mitad de resolución (búsqueda gruesa en todo el rango) */
  coarse: Thumb
}

/** Miniatura de bordes a partir de píxeles RGBA ya reducidos al tamaño w×h */
export function gradientThumb(rgba: Uint8ClampedArray, w: number, h: number): Thumb {
  const gray = new Float32Array(w * h)
  for (let i = 0; i < w * h; i += 1) {
    gray[i] = 0.299 * rgba[i * 4] + 0.587 * rgba[i * 4 + 1] + 0.114 * rgba[i * 4 + 2]
  }
  const data = new Float32Array(w * h)
  let sum = 0
  for (let y = 1; y < h - 1; y += 1) {
    for (let x = 1; x < w - 1; x += 1) {
      const gx = gray[y * w + x + 1] - gray[y * w + x - 1]
      const gy = gray[(y + 1) * w + x] - gray[(y - 1) * w + x]
      const m = Math.hypot(gx, gy)
      data[y * w + x] = m
      sum += m
    }
  }
  const mean = sum / (w * h)
  for (let i = 0; i < data.length; i += 1) data[i] -= mean
  return { w, h, data }
}

function halve(t: Thumb): Thumb {
  const w = t.w >> 1
  const h = t.h >> 1
  const data = new Float32Array(w * h)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const i = y * 2 * t.w + x * 2
      data[y * w + x] = (t.data[i] + t.data[i + 1] + t.data[i + t.w] + t.data[i + t.w + 1]) / 4
    }
  }
  return { w, h, data }
}

export function makePyramid(fine: Thumb): Pyramid {
  return { fine, coarse: halve(fine) }
}

interface Candidate {
  dx: number
  dy: number
  score: number
}

/**
 * Mejor traslación (dx, dy) tal que b(x, y) ≈ a(x + dx, y + dy), en la zona de
 * solape, por correlación normalizada. Un punto de b queda en el sistema de a
 * como (x + dx, y + dy).
 */
function search(a: Thumb, b: Thumb, minDx: number, maxDx: number, minDy: number, maxDy: number): Candidate {
  const { w, h } = a
  let best: Candidate = { dx: 0, dy: 0, score: -Infinity }
  for (let dy = minDy; dy <= maxDy; dy += 1) {
    for (let dx = minDx; dx <= maxDx; dx += 1) {
      // zona de b cuyo desplazado cae dentro de a
      const x0 = Math.max(0, -dx)
      const x1 = Math.min(w, w - dx)
      const y0 = Math.max(0, -dy)
      const y1 = Math.min(h, h - dy)
      const overlap = (x1 - x0) * (y1 - y0)
      if (x1 <= x0 || y1 <= y0 || overlap < 0.35 * w * h) continue
      let ab = 0
      let aa = 0
      let bb = 0
      for (let y = y0; y < y1; y += 1) {
        const rowB = y * w
        const rowA = (y + dy) * w + dx
        for (let x = x0; x < x1; x += 1) {
          const va = a.data[rowA + x]
          const vb = b.data[rowB + x]
          ab += va * vb
          aa += va * va
          bb += vb * vb
        }
      }
      const score = ab / (Math.sqrt(aa * bb) + 1e-9)
      if (score > best.score) best = { dx, dy, score }
    }
  }
  return best
}

export interface Shift {
  /** En píxeles de la miniatura fina */
  dx: number
  dy: number
  /** 0–1: confianza de la alineación */
  score: number
}

/** Traslación de b respecto de a (a y b del mismo tamaño) */
export function estimateShift(a: Pyramid, b: Pyramid, range = 0.5): Shift {
  const cw = Math.round(a.coarse.w * range)
  const ch = Math.round(a.coarse.h * range)
  const coarse = search(a.coarse, b.coarse, -cw, cw, -ch, ch)
  const cx = coarse.dx * 2
  const cy = coarse.dy * 2
  const fine = search(a.fine, b.fine, cx - 3, cx + 3, cy - 3, cy + 3)
  return { dx: fine.dx, dy: fine.dy, score: Math.max(fine.score, 0) }
}

export interface Registration {
  /** Posición de cada fotograma en el plano común, en píxeles de la miniatura fina */
  offsets: { x: number; y: number }[]
  /** Fotogramas cuya alineación es de fiar */
  reliable: boolean[]
}

/**
 * Encadena las traslaciones fotograma a fotograma. El fotograma 0 es el origen.
 * `minScore`: por debajo, ese fotograma se marca como poco fiable.
 */
export function registerSequence(pyramids: Pyramid[], minScore = 0.25): Registration {
  const offsets = [{ x: 0, y: 0 }]
  const reliable = [true]
  for (let i = 1; i < pyramids.length; i += 1) {
    const s = estimateShift(pyramids[i - 1], pyramids[i])
    const prev = offsets[i - 1]
    offsets.push({ x: prev.x + s.dx, y: prev.y + s.dy })
    reliable.push(reliable[i - 1] && s.score >= minScore)
  }
  return { offsets, reliable }
}

export interface Placement {
  /** Esquina superior izquierda de la miniatura pequeña dentro de la grande, en píxeles de miniatura fina */
  x: number
  y: number
  /** 0–1: confianza de la ubicación */
  score: number
}

/**
 * Mejor posición (ox, oy) de `small` dentro de `big` por correlación normalizada.
 * La miniatura pequeña puede asomarse un poco fuera de la grande, pero al menos
 * la mitad de su área debe caer dentro.
 */
function searchPlace(big: Thumb, small: Thumb, minX: number, maxX: number, minY: number, maxY: number): Placement {
  let best: Placement = { x: 0, y: 0, score: -Infinity }
  for (let oy = minY; oy <= maxY; oy += 1) {
    for (let ox = minX; ox <= maxX; ox += 1) {
      const sx0 = Math.max(0, -ox)
      const sx1 = Math.min(small.w, big.w - ox)
      const sy0 = Math.max(0, -oy)
      const sy1 = Math.min(small.h, big.h - oy)
      if (sx1 <= sx0 || sy1 <= sy0) continue
      if ((sx1 - sx0) * (sy1 - sy0) < 0.5 * small.w * small.h) continue
      let ab = 0
      let aa = 0
      let bb = 0
      for (let y = sy0; y < sy1; y += 1) {
        const rowS = y * small.w
        const rowB = (y + oy) * big.w + ox
        for (let x = sx0; x < sx1; x += 1) {
          const vb = big.data[rowB + x]
          const vs = small.data[rowS + x]
          ab += vb * vs
          aa += vb * vb
          bb += vs * vs
        }
      }
      const score = ab / (Math.sqrt(aa * bb) + 1e-9)
      if (score > best.score) best = { x: ox, y: oy, score }
    }
  }
  return best
}

/**
 * Ubica un fotograma (miniatura `frame`) dentro del mosaico (miniatura `mosaic`,
 * a la misma escala). Sin `around` busca en todo el mosaico; con `around` (la
 * posición del fotograma anterior) solo busca cerca, que es mucho más rápido.
 */
export function locateFrame(mosaic: Pyramid, frame: Pyramid, around?: { x: number; y: number }, radius = 0.25): Placement {
  const big = mosaic.coarse
  const small = frame.coarse
  let minX = Math.floor(-small.w / 2)
  let maxX = Math.ceil(big.w - small.w / 2)
  let minY = Math.floor(-small.h / 2)
  let maxY = Math.ceil(big.h - small.h / 2)
  if (around) {
    const cx = Math.round(around.x / 2)
    const cy = Math.round(around.y / 2)
    const rx = Math.max(3, Math.round(small.w * radius))
    const ry = Math.max(3, Math.round(small.h * radius))
    minX = Math.max(minX, cx - rx)
    maxX = Math.min(maxX, cx + rx)
    minY = Math.max(minY, cy - ry)
    maxY = Math.min(maxY, cy + ry)
  }
  const coarse = searchPlace(big, small, minX, maxX, minY, maxY)
  if (!Number.isFinite(coarse.score)) return { x: 0, y: 0, score: 0 }
  const fine = searchPlace(mosaic.fine, frame.fine, coarse.x * 2 - 3, coarse.x * 2 + 3, coarse.y * 2 - 3, coarse.y * 2 + 3)
  return { x: fine.x, y: fine.y, score: Math.max(fine.score, 0) }
}

// --------------------------------------------------------------------------- //
// Alineación global y de precisión de subpíxel (barrido del lote)
// --------------------------------------------------------------------------- //

/** Correlación normalizada de b contra a para una traslación dada (misma convención que `search`) */
function corrAt(a: Thumb, b: Thumb, dx: number, dy: number): number {
  const { w, h } = a
  const x0 = Math.max(0, -dx)
  const x1 = Math.min(w, w - dx)
  const y0 = Math.max(0, -dy)
  const y1 = Math.min(h, h - dy)
  if (x1 <= x0 || y1 <= y0 || (x1 - x0) * (y1 - y0) < 0.35 * w * h) return -1
  let ab = 0
  let aa = 0
  let bb = 0
  for (let y = y0; y < y1; y += 1) {
    const rowB = y * w
    const rowA = (y + dy) * w + dx
    for (let x = x0; x < x1; x += 1) {
      const va = a.data[rowA + x]
      const vb = b.data[rowB + x]
      ab += va * vb
      aa += va * va
      bb += vb * vb
    }
  }
  return ab / (Math.sqrt(aa * bb) + 1e-9)
}

/** Posición del máximo de una parábola por tres puntos (−1, 0, +1): desplazamiento en [−0.5, 0.5] */
function parabolaPeak(left: number, center: number, right: number): number {
  const denom = left - 2 * center + right
  if (!(denom < -1e-9)) return 0
  return Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / denom))
}

export interface PairShift {
  /** Posición (en fotogramas) de los dos extremos: b queda en el sistema de a desplazado (dx, dy) */
  i: number
  j: number
  dx: number
  dy: number
  score: number
}

/**
 * Traslación de b respecto de a con precisión de subpíxel. Si se da `guess`,
 * solo se busca cerca de ese valor (±`window` píxeles finos); si no, en un rango
 * `range` (fracción del ancho) con una búsqueda gruesa primero.
 */
export function refineShift(
  a: Pyramid,
  b: Pyramid,
  guess?: { dx: number; dy: number },
  window = 4,
  range = 0.15,
): Shift {
  let cx: number
  let cy: number
  if (guess) {
    cx = Math.round(guess.dx)
    cy = Math.round(guess.dy)
  } else {
    const rx = Math.max(3, Math.round(a.coarse.w * range))
    const ry = Math.max(3, Math.round(a.coarse.h * range))
    const coarse = search(a.coarse, b.coarse, -rx, rx, -ry, ry)
    cx = coarse.dx * 2
    cy = coarse.dy * 2
  }
  const r = guess ? window : 3
  const fine = search(a.fine, b.fine, cx - r, cx + r, cy - r, cy + r)
  if (!Number.isFinite(fine.score) || fine.score < 0) return { dx: fine.dx, dy: fine.dy, score: 0 }
  const sx = parabolaPeak(corrAt(a.fine, b.fine, fine.dx - 1, fine.dy), fine.score, corrAt(a.fine, b.fine, fine.dx + 1, fine.dy))
  const sy = parabolaPeak(corrAt(a.fine, b.fine, fine.dx, fine.dy - 1), fine.score, corrAt(a.fine, b.fine, fine.dx, fine.dy + 1))
  return { dx: fine.dx + sx, dy: fine.dy + sy, score: fine.score }
}

/** Resuelve A·x = y (A simétrica definida positiva, pequeña) por eliminación gaussiana */
function solveDense(A: number[][], y: number[]): number[] {
  const n = y.length
  const M = A.map((row, r) => [...row, y[r]])
  for (let c = 0; c < n; c += 1) {
    let p = c
    for (let r = c + 1; r < n; r += 1) if (Math.abs(M[r][c]) > Math.abs(M[p][c])) p = r
    ;[M[c], M[p]] = [M[p], M[c]]
    const d = M[c][c] || 1e-12
    for (let r = c + 1; r < n; r += 1) {
      const f = M[r][c] / d
      if (f === 0) continue
      for (let k = c; k <= n; k += 1) M[r][k] -= f * M[c][k]
    }
  }
  const x = new Array<number>(n).fill(0)
  for (let r = n - 1; r >= 0; r -= 1) {
    let s = M[r][n]
    for (let k = r + 1; k < n; k += 1) s -= M[r][k] * x[k]
    x[r] = s / (M[r][r] || 1e-12)
  }
  return x
}

export interface GlobalRegistration extends Registration {
  /** Puntaje de la alineación de cada fotograma con el anterior (0–1) */
  scores: number[]
  /** Cuántas parejas de fotogramas se compararon */
  pairs: number
}

/**
 * Alineación global de una secuencia: además de cada fotograma con el anterior
 * compara cada uno con los 2, 4 y 8 siguientes y reparte el error por mínimos
 * cuadrados. Con muchos fotogramas esto evita que los errores de cada paso se
 * acumulen (la deriva), que es lo que desenfoca el mosaico. Precisión de subpíxel.
 */
export async function registerGlobal(
  pyramids: Pyramid[],
  options: {
    minScore?: number
    lags?: number[]
    onProgress?: (done: number, total: number) => void
    /** Se llama entre pasos para dejar respirar a la pantalla (por ejemplo, `() => sleep(0)`) */
    yieldNow?: () => Promise<void>
  } = {},
): Promise<GlobalRegistration> {
  const n = pyramids.length
  const minScore = options.minScore ?? 0.25
  const lags = options.lags ?? [2, 4, 8]
  const offsets = [{ x: 0, y: 0 }]
  const scores = [1]
  const reliable = [true]
  const pairList: PairShift[] = []

  // 1. Cadena fotograma a fotograma
  for (let i = 1; i < n; i += 1) {
    const s = refineShift(pyramids[i - 1], pyramids[i])
    const prev = offsets[i - 1]
    offsets.push({ x: prev.x + s.dx, y: prev.y + s.dy })
    scores.push(s.score)
    reliable.push(reliable[i - 1] && s.score >= minScore)
    pairList.push({ i: i - 1, j: i, dx: s.dx, dy: s.dy, score: s.score })
    options.onProgress?.(i, n)
    await options.yieldNow?.()
  }
  // Solo se refinan los fotogramas alineables
  let usable = reliable.findIndex((ok) => !ok)
  if (usable === -1) usable = n

  // 2. Parejas con salto: buscan cerca de lo que predice la cadena
  for (const lag of lags) {
    for (let i = 0; i + lag < usable; i += 1) {
      const j = i + lag
      const guess = { dx: offsets[j].x - offsets[i].x, dy: offsets[j].y - offsets[i].y }
      const s = refineShift(pyramids[i], pyramids[j], guess, 3 + lag)
      if (s.score >= minScore) pairList.push({ i, j, dx: s.dx, dy: s.dy, score: s.score })
      await options.yieldNow?.()
    }
  }

  // 3. Mínimos cuadrados ponderados (el fotograma 0 queda fijo)
  let refined = offsets
  if (usable >= 3) {
    const m = usable - 1 // incógnitas: fotogramas 1..usable-1
    const A: number[][] = Array.from({ length: m }, () => new Array<number>(m).fill(0))
    const bx = new Array<number>(m).fill(0)
    const by = new Array<number>(m).fill(0)
    for (const p of pairList) {
      if (p.j >= usable) continue
      const w = p.score * p.score
      const a = p.i - 1
      const b = p.j - 1
      // restricción: o_j − o_i = (dx, dy)
      if (b >= 0) {
        A[b][b] += w
        bx[b] += w * p.dx
        by[b] += w * p.dy
      }
      if (a >= 0) {
        A[a][a] += w
        bx[a] -= w * p.dx
        by[a] -= w * p.dy
        if (b >= 0) {
          A[a][b] -= w
          A[b][a] -= w
        }
      }
    }
    const sx = solveDense(A, bx)
    const sy = solveDense(A, by)
    refined = [{ x: 0, y: 0 }, ...sx.map((x, k) => ({ x, y: sy[k] })), ...offsets.slice(usable)]
  }
  return { offsets: refined, reliable, scores, pairs: pairList.length }
}
