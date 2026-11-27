import { describe, expect, it } from 'vitest'
import { buildAerialMaqueta, estimateLineGeometry, mergeVehicleHits, stallsFromVehicles, type FrameHit } from './aerialMap'

describe('mergeVehicleHits', () => {
  const hit = (x: number, y: number, conf = 0.4, edge = false): FrameHit => ({ box: [x, y, 100, 60], conf, edge })

  it('une el mismo auto visto en varios fotogramas y exige repetición', () => {
    const merged = mergeVehicleHits([hit(10, 10), hit(14, 12), hit(300, 300, 0.3)])
    expect(merged).toHaveLength(1)
    expect(merged[0].n).toBe(2)
  })
  it('acepta un auto visto una sola vez si la confianza es alta', () => {
    expect(mergeVehicleHits([hit(10, 10, 0.6)])).toHaveLength(1)
  })
  it('ignora el auto cortado por el borde si ya se vio completo', () => {
    const merged = mergeVehicleHits([hit(10, 10, 0.9), { box: [10, 10, 40, 60], conf: 0.9, edge: true }])
    expect(merged).toHaveLength(1)
    expect(merged[0].partial).toBe(false)
  })
})

describe('stallsFromVehicles', () => {
  const car = (x: number, y: number) => ({ box: [x, y, 200, 100] as [number, number, number, number], n: 3, conf: 0.9, partial: false })

  it('completa el hueco entre dos autos de la misma columna', () => {
    // tres autos en una columna, con un cajón vacío entre el 2.º y el 3.º
    const result = stallsFromVehicles([car(100, 0), car(100, 112), car(100, 336)], { w: 600, h: 600 }, { theta: 0, pitch: 112 })!
    expect(result.stalls.map((s) => s.state)).toEqual(['occupied', 'occupied', 'available', 'occupied'])
    expect(result.stalls[2].source).toBe('extrapolated')
  })
  it('marca indeterminado un auto cortado por el borde', () => {
    const partial = { ...car(0, 0), partial: true }
    const result = stallsFromVehicles([partial], { w: 600, h: 600 }, { theta: 0, pitch: 100 })!
    expect(result.stalls[0].state).toBe('unknown')
  })
  it('sin vehículos no inventa cajones', () => {
    expect(stallsFromVehicles([], { w: 100, h: 100 })).toBeNull()
    expect(buildAerialMaqueta([], { w: 100, h: 100 })).toBeNull()
  })
})

describe('estimateLineGeometry', () => {
  it('mide el ángulo y la separación de rayas pintadas', () => {
    const w = 640
    const h = 320
    const theta = (12 * Math.PI) / 180
    const pitch = 44
    const rgba = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const d = -x * Math.sin(theta) + y * Math.cos(theta)
        const line = ((d % pitch) + pitch) % pitch < 3
        const v = line ? 235 : 90
        const o = (y * w + x) * 4
        rgba[o] = rgba[o + 1] = rgba[o + 2] = v
        rgba[o + 3] = 255
      }
    }
    const g = estimateLineGeometry(rgba, w, h, [], 1, 42)!
    expect((g.theta * 180) / Math.PI).toBeGreaterThan(10)
    expect((g.theta * 180) / Math.PI).toBeLessThan(14)
    expect(g.pitch).not.toBeNull()
    expect(Math.abs(g.pitch! - pitch)).toBeLessThan(4)
  })
})
