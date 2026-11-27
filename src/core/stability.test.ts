import { describe, expect, it } from 'vitest'
import type { Detection } from '../types'
import {
  ChangeGate,
  FrameGuard,
  OccupancySmoother,
  adaptiveDelayMs,
  buildTiles,
  mergePredictions,
  filterDetections,
  isImplausibleCount,
} from './stability'

const det = (x: number, y: number, w: number, h: number, confidence = 0.8): Detection => ({
  className: 'car',
  confidence,
  box: { x, y, w, h },
})

const reading = (spaceId: string, occupied: boolean, confidence = 0.9) => ({ spaceId, occupied, confidence })

describe('filterDetections', () => {
  it('conserva un vehículo normal', () => {
    expect(filterDetections([det(0.1, 0.1, 0.1, 0.08)])).toEqual({ kept: [det(0.1, 0.1, 0.1, 0.08)], dropped: 0 })
  })

  it('descarta cajas diminutas, gigantes y deformes', () => {
    const { kept, dropped } = filterDetections([
      det(0.1, 0.1, 0.005, 0.005),
      det(0, 0, 0.95, 0.95),
      det(0.2, 0.2, 0.6, 0.05),
    ])
    expect(kept).toEqual([])
    expect(dropped).toBe(3)
  })

  it('quita duplicados y se queda con el de mayor confianza', () => {
    const { kept, dropped } = filterDetections([det(0.1, 0.1, 0.1, 0.08, 0.6), det(0.101, 0.1, 0.1, 0.08, 0.9)])
    expect(kept).toHaveLength(1)
    expect(kept[0].confidence).toBe(0.9)
    expect(dropped).toBe(1)
  })
})

describe('isImplausibleCount', () => {
  it('detecta cantidades imposibles y protege carriles chicos', () => {
    expect(isImplausibleCount(10, 5)).toBe(false)
    expect(isImplausibleCount(40, 5)).toBe(true)
    expect(isImplausibleCount(8, 2)).toBe(false)
  })
})

describe('OccupancySmoother', () => {
  it('acepta la primera lectura tal cual', () => {
    expect(new OccupancySmoother().update([reading('a', true)])[0].occupied).toBe(true)
  })

  it('ignora un parpadeo aislado', () => {
    const s = new OccupancySmoother(2, 4)
    s.update([reading('a', true)])
    for (let i = 0; i < 3; i += 1) expect(s.update([reading('a', false)])[0].occupied).toBe(true)
    s.update([reading('a', true)]) // vuelve: borra los votos
    for (let i = 0; i < 3; i += 1) expect(s.update([reading('a', false)])[0].occupied).toBe(true)
  })

  it('aplica el cambio una vez confirmado', () => {
    const s = new OccupancySmoother(2, 3)
    s.update([reading('a', false)])
    expect(s.update([reading('a', true)])[0].occupied).toBe(false)
    expect(s.update([reading('a', true)])[0].occupied).toBe(true)
    const out = [0, 1, 2].map(() => s.update([reading('a', false)])[0].occupied)
    expect(out).toEqual([true, true, false])
  })

  it('baja la confianza mientras el cambio no se confirma', () => {
    const s = new OccupancySmoother(3, 4)
    s.update([reading('a', false, 0.95)])
    expect(s.update([reading('a', true, 0.95)])[0].confidence).toBeLessThanOrEqual(0.6)
  })

  it('olvida los cajones que ya no existen', () => {
    const s = new OccupancySmoother()
    s.update([reading('a', true), reading('b', false)])
    s.update([reading('a', true)])
    expect(s.update([reading('b', true)])[0].occupied).toBe(true)
  })
})

describe('ChangeGate', () => {
  it('escribe solo con cambios o por latido', () => {
    const g = new ChangeGate(60_000)
    expect(g.shouldWrite([reading('a', true)], 0)).toBe(true)
    expect(g.shouldWrite([reading('a', true)], 10_000)).toBe(false)
    expect(g.shouldWrite([reading('a', false)], 11_000)).toBe(true)
    expect(g.shouldWrite([reading('a', false)], 80_000)).toBe(true)
  })

  it('un cambio solo de confianza no escribe', () => {
    const g = new ChangeGate()
    g.shouldWrite([reading('a', true, 0.9)], 0)
    expect(g.shouldWrite([reading('a', true, 0.7)], 5_000)).toBe(false)
  })
})

describe('FrameGuard', () => {
  const solid = (value: number, pixels = 64) => {
    const data = new Uint8ClampedArray(pixels * 4)
    for (let i = 0; i < data.length; i += 4) {
      data[i] = value
      data[i + 1] = value
      data[i + 2] = value
      data[i + 3] = 255
    }
    return data
  }
  const noisy = (seed: number) => {
    const data = solid(128)
    for (let i = 0; i < data.length; i += 4) data[i] = (i * 31 + seed * 17) % 255
    return data
  }

  it('rechaza imagen oscura y sobreexpuesta', () => {
    expect(new FrameGuard().check(solid(5)).reason).toMatch(/oscura/)
    expect(new FrameGuard().check(solid(250)).reason).toMatch(/sobreexpuesta/)
  })

  it('acepta una imagen normal que cambia', () => {
    const g = new FrameGuard()
    for (let i = 0; i < 30; i += 1) expect(g.check(noisy(i)).ok).toBe(true)
  })

  it('detecta imagen congelada tras varias lecturas idénticas', () => {
    const g = new FrameGuard(22, 238, 0.25, 5)
    const frame = noisy(1)
    let last = g.check(frame)
    for (let i = 0; i < 8; i += 1) last = g.check(frame)
    expect(last.ok).toBe(false)
    expect(last.reason).toMatch(/congelada/)
  })
})

describe('adaptiveDelayMs', () => {
  it('se adapta a la velocidad del equipo con límites', () => {
    expect(adaptiveDelayMs(100)).toBe(500)
    expect(adaptiveDelayMs(800)).toBe(1200)
    expect(adaptiveDelayMs(5000)).toBe(3000)
    expect(adaptiveDelayMs(Number.NaN)).toBe(500)
  })
})

describe('detección por mosaicos', () => {
  it('genera la imagen completa más la cuadrícula, dentro de los límites', () => {
    const tiles = buildTiles(1000, 600, 2, 0.25)
    expect(tiles).toHaveLength(5)
    expect(tiles[0]).toEqual({ sx: 0, sy: 0, sw: 1000, sh: 600 })
    for (const t of tiles) {
      expect(t.sx).toBeGreaterThanOrEqual(0)
      expect(t.sy).toBeGreaterThanOrEqual(0)
      expect(t.sx + t.sw).toBeLessThanOrEqual(1000.001)
      expect(t.sy + t.sh).toBeLessThanOrEqual(600.001)
    }
  })

  it('une detecciones duplicadas y recortes cortados por el borde', () => {
    const merged = mergePredictions([
      { class: 'car', score: 0.9, bbox: [100, 100, 200, 100] },
      { class: 'car', score: 0.6, bbox: [105, 102, 195, 98] }, // casi igual
      { class: 'car', score: 0.5, bbox: [100, 100, 90, 100] }, // mitad cortada, dentro de la primera
      { class: 'car', score: 0.7, bbox: [600, 300, 200, 100] }, // otro auto
    ])
    expect(merged.map((m) => m.score)).toEqual([0.9, 0.7])
  })
})
