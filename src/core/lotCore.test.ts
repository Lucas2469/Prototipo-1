import { describe, expect, it } from 'vitest'
import { gradientThumb, locateFrame, makePyramid, registerGlobal } from './frameMotion'
import { refineClusters, type VehicleCluster } from './aerialMap'
import { liveToPlan, planBoxToCanvas, planToLive, stallSpaceMap, touchesEdge, visibleStallIds } from './lotPlan'
import { ParkingTracker, diffStatuses } from './parkingTracker'
import { SweepMonitor } from './sweep'
import type { MaquetaStall } from './maquetaImport'

// Escena sintética con textura (rectángulos al azar) para probar el registro
function scene(w: number, h: number, seed = 7): Uint8ClampedArray {
  let s = seed
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32)
  const px = new Uint8ClampedArray(w * h * 4).fill(255)
  for (let k = 0; k < 140; k += 1) {
    const x0 = Math.floor(rnd() * w)
    const y0 = Math.floor(rnd() * h)
    const rw = 3 + Math.floor(rnd() * 24)
    const rh = 3 + Math.floor(rnd() * 14)
    const v = Math.floor(rnd() * 255)
    for (let y = y0; y < Math.min(h, y0 + rh); y += 1)
      for (let x = x0; x < Math.min(w, x0 + rw); x += 1) {
        const i = (y * w + x) * 4
        px[i] = px[i + 1] = px[i + 2] = v
      }
  }
  return px
}

function crop(src: Uint8ClampedArray, sw: number, x: number, y: number, w: number, h: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let yy = 0; yy < h; yy += 1)
    for (let xx = 0; xx < w; xx += 1) {
      const si = ((yy + y) * sw + xx + x) * 4
      const di = (yy * w + xx) * 4
      out[di] = src[si]
      out[di + 1] = src[si + 1]
      out[di + 2] = src[si + 2]
      out[di + 3] = 255
    }
  return out
}

describe('locateFrame', () => {
  const BW = 320
  const BH = 96
  const big = scene(BW, BH)
  const mosaic = makePyramid(gradientThumb(big, BW, BH))
  const frameAt = (x: number, y: number) => makePyramid(gradientThumb(crop(big, BW, x, y, 160, 90), 160, 90))

  it('encuentra el fotograma dentro del mosaico (búsqueda global)', () => {
    const p = locateFrame(mosaic, frameAt(120, 4))
    expect(Math.abs(p.x - 120)).toBeLessThanOrEqual(1)
    expect(Math.abs(p.y - 4)).toBeLessThanOrEqual(1)
    expect(p.score).toBeGreaterThan(0.8)
  })

  it('con una pista cercana da el mismo resultado', () => {
    const p = locateFrame(mosaic, frameAt(60, 3), { x: 52, y: 2 })
    expect(Math.abs(p.x - 60)).toBeLessThanOrEqual(1)
    expect(Math.abs(p.y - 3)).toBeLessThanOrEqual(1)
  })
})

describe('SweepMonitor', () => {
  const BW = 480
  const BH = 90
  const big = scene(BW, BH, 11)
  const at = (x: number) => makePyramid(gradientThumb(crop(big, BW, x, 0, 160, 90), 160, 90))

  it('cierra la vuelta cuando la cámara regresa al inicio', () => {
    const m = new SweepMonitor()
    const path = [0, 30, 60, 90, 120, 150, 180, 150, 120, 90, 60, 30, 0]
    const states = path.map((x) => m.push(at(x)).state)
    expect(states.slice(0, 6).every((s) => s === 'collecting')).toBe(true)
    expect(states[states.length - 1]).toBe('closed')
  })

  it('detecta una cámara fija', () => {
    const m = new SweepMonitor()
    let last = ''
    for (let i = 0; i < 8; i += 1) last = m.push(at(40)).state
    expect(last).toBe('static')
  })
})

describe('lotPlan', () => {
  const plan = { w: 2000, h: 800, frameW: 1280, frameH: 720 }

  it('liveToPlan y planToLive son inversas', () => {
    const live: [number, number, number, number] = [100, 50, 200, 120]
    const off = { x: 300, y: 40 }
    const p = liveToPlan(live, 1920, plan, off)
    const back = planToLive(p, 1920, plan, off)
    back.forEach((v, i) => expect(v).toBeCloseTo(live[i], 6))
  })

  it('planBoxToCanvas deja el plano centrado en el lienzo', () => {
    const r = planBoxToCanvas([0, 0, 2000, 800], plan)
    expect(r.w).toBeCloseTo(1, 5)
    expect(r.y).toBeGreaterThan(0.1)
  })

  it('visibleStallIds: solo los cajones a la vista', () => {
    const stall = (id: string, x: number): MaquetaStall => ({
      id,
      poly: [[x, 100], [x + 100, 100], [x + 100, 300], [x, 300]],
      state: 'unknown',
      source: 'vehicles',
      conf: 1,
    })
    const ids = visibleStallIds([stall('A', 100), stall('B', 900), stall('C', 1500)], plan, { x: 0, y: 0 })
    expect([...ids].sort()).toEqual(['A', 'B'])
  })

  it('stallSpaceMap empareja cajones y espacios por número, no por orden de llegada', () => {
    const map = stallSpaceMap(
      [{ id: 'E10' }, { id: 'E2' }, { id: 'E1' }],
      [{ id: 'sp3', number: 3 }, { id: 'sp1', number: 1 }, { id: 'sp2', number: 2 }],
    )
    expect(map).toEqual({ E1: 'sp1', E2: 'sp2', E10: 'sp3' })
  })

  it('touchesEdge', () => {
    expect(touchesEdge([0, 100, 50, 50], 1000, 500)).toBe(true)
    expect(touchesEdge([100, 100, 50, 50], 1000, 500)).toBe(false)
  })
})

describe('ParkingTracker', () => {
  const car = { x: 0.2, y: 0.3, w: 0.1, h: 0.2 }
  const rois = [{ spaceId: 's1', roi: { x: 0.6, y: 0.3, w: 0.15, h: 0.25 } }] // el auto NO está en el cajón

  it('un auto que se mueve no se reporta', () => {
    const t = new ParkingTracker()
    for (let i = 0; i < 100; i += 1) {
      t.update(i * 3000, [{ box: { ...car, x: 0.2 + i * 0.005 }, confidence: 0.9 }])
    }
    expect(t.collectMisplaced(rois, 3 * 60_000)).toHaveLength(0)
  })

  it('un auto quieto fuera de cajón se reporta solo tras el tiempo pedido', () => {
    const t = new ParkingTracker()
    const reports: number[] = []
    for (let i = 0; i <= 120; i += 1) {
      const now = i * 3000 // 6 minutos
      t.update(now, [{ box: car, confidence: 0.9 }])
      if (t.collectMisplaced(rois, 3 * 60_000).length > 0) reports.push(now)
    }
    expect(reports).toHaveLength(1)
    expect(reports[0]).toBeGreaterThanOrEqual(3 * 60_000)
    expect(reports[0]).toBeLessThan(3.5 * 60_000)
  })

  it('un auto bien dentro del cajón no genera reporte aunque esté quieto', () => {
    const t = new ParkingTracker()
    const inside = { x: 0.61, y: 0.31, w: 0.13, h: 0.23 }
    for (let i = 0; i <= 120; i += 1) {
      t.update(i * 3000, [{ box: inside, confidence: 0.9 }])
      expect(t.collectMisplaced(rois, 3 * 60_000)).toHaveLength(0)
    }
  })

  it('conserva el dato libre de la última observación', () => {
    const t = new ParkingTracker()
    t.update(0, [{ box: car, confidence: 0.9, payload: 'a' }])
    t.update(1000, [{ box: car, confidence: 0.9, payload: 'b' }])
    expect(t.tracks[0].payload).toBe('b')
  })

  it('el tiempo no corre mientras la zona no se ve', () => {
    const t = new ParkingTracker()
    for (let i = 0; i < 20; i += 1) t.update(i * 3000, [{ box: car, confidence: 0.9 }])
    const before = t.tracks[0].stationaryMs
    for (let i = 20; i < 60; i += 1) t.update(i * 3000, [], () => false)
    expect(t.tracks).toHaveLength(1)
    expect(t.tracks[0].stationaryMs).toBe(before)
  })

  it('se olvida el auto que desapareció estando su zona a la vista', () => {
    const t = new ParkingTracker()
    for (let i = 0; i < 5; i += 1) t.update(i * 1000, [{ box: car, confidence: 0.9 }])
    for (let i = 5; i < 30; i += 1) t.update(i * 1000, [])
    expect(t.tracks).toHaveLength(0)
  })
})

describe('diffStatuses', () => {
  it('avisa los cambios ocupado ↔ libre', () => {
    const ev = diffStatuses({ a: 'available', b: 'occupied', c: 'occupied' }, [
      { id: 'a', label: '01', status: 'occupied' },
      { id: 'b', label: '02', status: 'available' },
      { id: 'c', label: '03', status: 'occupied' },
      { id: 'd', label: '04', status: 'occupied' },
    ])
    expect(ev.map((e) => `${e.label}:${e.to}`)).toEqual(['01:occupied', '02:available'])
  })
})

describe('registerGlobal', () => {
  // Escena sintética con textura y ventanas que se desplazan como una cámara que barre
  const W = 700
  const H = 300
  const scene = new Uint8ClampedArray(W * H * 4)
  let seed = 7
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296
    return seed / 4294967296
  }
  const blobs = Array.from({ length: 140 }, () => ({ x: rand() * W, y: rand() * H, r: 3 + rand() * 12, v: 40 + rand() * 200 }))
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      let v = 90
      for (const b of blobs) {
        const d2 = (x - b.x) ** 2 + (y - b.y) ** 2
        if (d2 < (3 * b.r) ** 2) v += (b.v - 90) * Math.exp(-d2 / (2 * b.r * b.r)) * 0.5
      }
      const i = (y * W + x) * 4
      scene[i] = scene[i + 1] = scene[i + 2] = Math.max(0, Math.min(255, v))
      scene[i + 3] = 255
    }
  }
  const view = (ox: number, oy: number) => {
    const w = 320
    const h = 180
    const out = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const from = ((oy + y) * W + (ox + x)) * 4
        out.set(scene.subarray(from, from + 4), (y * w + x) * 4)
      }
    }
    return makePyramid(gradientThumb(out, w, h))
  }

  it('recupera el recorrido de una cámara que barre, sin acumular error', async () => {
    const truth = Array.from({ length: 24 }, (_, i) => ({ x: i * 9 + (i % 3), y: Math.round(i * 0.6) }))
    const result = await registerGlobal(truth.map((t) => view(t.x, t.y)))
    expect(result.reliable.every(Boolean)).toBe(true)
    result.offsets.forEach((o, i) => {
      expect(Math.abs(o.x - truth[i].x)).toBeLessThan(1.5)
      expect(Math.abs(o.y - truth[i].y)).toBeLessThan(1.5)
    })
    expect(result.pairs).toBeGreaterThan(truth.length)
    // Prueba pesada (24 vistas): en equipos lentos o con muchas pruebas en paralelo supera los 5 s por defecto
  }, 20_000)
})

describe('refineClusters', () => {
  const car = (x: number, y: number, n: number, conf: number, partial = false, w = 200, h = 100): VehicleCluster => ({
    box: [x, y, w, h],
    n,
    conf,
    partial,
  })
  it('quita ruido (poca confianza, forma rara, fragmentos) y conserva autos reales', () => {
    const kept = refineClusters(
      [
        car(0, 0, 50, 0.92),
        car(300, 0, 40, 0.9),
        car(600, 0, 30, 0.88),
        car(900, 0, 2, 0.3), // visto dos veces con poca confianza
        car(1200, 0, 5, 0.54, false, 60, 230), // alto y delgado: poste o sombra
        car(0, 400, 12, 0.8, true, 90, 20), // fragmento diminuto en el borde
        car(300, 400, 2, 0.72), // auto que cruza rápido pero se ve bien
        car(5, 5, 3, 0.6, false, 190, 95), // casi contenido en el primero
      ],
      3,
    )
    expect(kept.map((k) => k.box[0]).sort((a, b) => a - b)).toEqual([0, 300, 300, 600])
  })
})
