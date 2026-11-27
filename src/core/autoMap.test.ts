import { describe, expect, it } from 'vitest'
import type { Roi } from '../types'
import { autoMapSpaces, stableVehicles } from './autoMap'

const car = (cx: number, cy: number, w = 0.1, h = 0.18): Roi => ({ x: cx - w / 2, y: cy - h / 2, w, h })

/** Dos filas de 6 cajones con paso 0.14; se "ven" solo algunos autos */
function lot(visibleTop: number[], visibleBottom: number[]): Roi[] {
  const x = (i: number) => 0.12 + i * 0.15
  return [...visibleTop.map((i) => car(x(i), 0.3)), ...visibleBottom.map((i) => car(x(i), 0.7))]
}

describe('autoMapSpaces', () => {
  it('rellena huecos entre autos de la misma fila', () => {
    // fila superior: autos en 0, 2, 5 -> faltan 1, 3 y 4
    const result = autoMapSpaces(lot([0, 2, 5], []), 6)
    expect(result.rois).toHaveLength(6)
    expect(result.detected).toBe(3)
    expect(result.inferred).toBe(3)
    expect(result.rows).toBe(1)
    const xs = result.rois.map((r) => r.x + r.w / 2)
    expect([...xs].sort((a, b) => a - b)).toEqual(xs) // en orden de izquierda a derecha
    expect(xs[1]).toBeCloseTo(0.27, 1)
  })

  it('separa dos filas y las ordena de arriba a abajo', () => {
    const result = autoMapSpaces(lot([0, 1, 2], [0, 1, 2]), 6)
    expect(result.rows).toBe(2)
    expect(result.rois).toHaveLength(6)
    const ys = result.rois.map((r) => r.y + r.h / 2)
    expect(ys.slice(0, 3).every((y) => y < 0.5)).toBe(true)
    expect(ys.slice(3).every((y) => y > 0.5)).toBe(true)
  })

  it('completa la cantidad de espacios extendiendo los extremos de la fila', () => {
    // se ven 3 autos de una fila de 6; el resto debe salir de extender la fila
    const result = autoMapSpaces(lot([1, 2, 3], []), 6)
    expect(result.rois).toHaveLength(6)
    expect(result.inferred).toBe(3)
    for (const roi of result.rois) {
      expect(roi.x).toBeGreaterThanOrEqual(0)
      expect(roi.x + roi.w).toBeLessThanOrEqual(1.0001)
    }
  })

  it('con más autos que espacios conserva los reales', () => {
    const result = autoMapSpaces(lot([0, 1, 2, 3], []), 3)
    expect(result.rois).toHaveLength(3)
    expect(result.inferred).toBe(0)
  })

  it('sin vehículos reparte una cuadrícula y lo avisa', () => {
    const result = autoMapSpaces([], 12)
    expect(result.method).toBe('distribuido')
    expect(result.rois).toHaveLength(12)
    expect(result.detected).toBe(0)
  })

  it('una fila inclinada se sigue con su pendiente', () => {
    const slanted = [car(0.2, 0.3), car(0.35, 0.34), car(0.65, 0.42)] // pendiente ~0.27
    const result = autoMapSpaces(slanted, 4)
    expect(result.rows).toBe(1)
    expect(result.rois).toHaveLength(4)
    const mid = result.rois[2]
    expect(mid.y + mid.h / 2).toBeGreaterThan(0.37)
    expect(mid.y + mid.h / 2).toBeLessThan(0.41)
  })
})

describe('stableVehicles', () => {
  it('conserva los autos quietos y descarta los que pasan', () => {
    const parked = [car(0.2, 0.3), car(0.5, 0.3)]
    const frames = [0, 1, 2, 3, 4].map((i) => [...parked, car(0.1 + i * 0.18, 0.8)]) // uno en movimiento
    const stable = stableVehicles(frames)
    expect(stable).toHaveLength(2)
  })

  it('si todo se mueve, usa el fotograma con más vehículos', () => {
    const frames = [[car(0.1, 0.3)], [car(0.4, 0.3), car(0.7, 0.3)], [car(0.9, 0.3)]]
    expect(stableVehicles(frames)).toHaveLength(2)
  })

  it('sin detecciones devuelve vacío', () => {
    expect(stableVehicles([[], []])).toEqual([])
  })
})
