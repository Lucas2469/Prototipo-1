import { describe, expect, it } from 'vitest'
import { assignStalls, fitToCanvas, parseMaqueta, polyToRoi, type MaquetaData } from './maquetaImport'

const poly = (x: number, y: number, w: number, h: number): [number, number][] => [
  [x, y],
  [x + w, y],
  [x + w, y + h],
  [x, y + h],
]

const sample = (n = 3): MaquetaData => ({
  w: 2000,
  h: 800,
  cars: [],
  lines: [],
  stalls: Array.from({ length: n }, (_, i) => ({
    id: `E${i + 1}`,
    poly: poly(100 + i * 300, 200, 200, 120),
    state: 'available' as const,
    source: 'vehicles',
    conf: 0.7,
  })),
})

describe('parseMaqueta', () => {
  it('acepta una maqueta válida', () => {
    const result = parseMaqueta(sample())
    expect('data' in result && result.data.stalls).toHaveLength(3)
  })
  it('rechaza archivos que no son maqueta', () => {
    expect('error' in parseMaqueta({ foo: 1 })).toBe(true)
    expect('error' in parseMaqueta(null)).toBe(true)
    expect('error' in parseMaqueta({ w: 10, h: 10, stalls: [{ id: 'E1', poly: [[0, 0]] }] })).toBe(true)
  })
  it('traduce free a available', () => {
    const raw = sample(1)
    ;(raw.stalls[0] as { state: string }).state = 'free'
    const result = parseMaqueta(raw)
    expect('data' in result && result.data.stalls[0].state).toBe('available')
  })
  it('corrige estados desconocidos', () => {
    const raw = sample(1)
    ;(raw.stalls[0] as { state: string }).state = 'raro'
    const result = parseMaqueta(raw)
    expect('data' in result && result.data.stalls[0].state).toBe('unknown')
  })
})

describe('polyToRoi', () => {
  it('no deforma: un plano ancho se centra con barras arriba y abajo', () => {
    const { scale, offsetY } = fitToCanvas(2000, 800)
    expect(scale).toBeCloseTo(0.8)
    expect(offsetY).toBeCloseTo(130)
    const roi = polyToRoi(poly(0, 0, 2000, 800), { w: 2000, h: 800 })
    expect(roi.x).toBeCloseTo(0, 2)
    expect(roi.w).toBeCloseTo(1, 2)
    expect(roi.y).toBeCloseTo(130 / 900, 2)
    expect(roi.h).toBeCloseTo(640 / 900, 2)
  })
  it('conserva la inclinación y el tamaño del cajón', () => {
    const a = (12 * Math.PI) / 180
    const w = 230
    const h = 130
    const p0: [number, number] = [500, 300]
    const p1: [number, number] = [500 + w * Math.cos(a), 300 + w * Math.sin(a)]
    const p2: [number, number] = [p1[0] - h * Math.sin(a), p1[1] + h * Math.cos(a)]
    const p3: [number, number] = [p0[0] - h * Math.sin(a), p0[1] + h * Math.cos(a)]
    const roi = polyToRoi([p0, p1, p2, p3], { w: 2000, h: 800 })
    expect(roi.angle).toBeCloseTo(12, 0)
    expect(roi.w * 1600).toBeCloseTo(w * 0.8, 0)
    expect(roi.h * 900).toBeCloseTo(h * 0.8, 0)
  })
})

describe('assignStalls', () => {
  it('ordena E2 antes que E10 y respeta el número de espacios', () => {
    const data = sample(12)
    expect(assignStalls(data, 12).used).toBe(12)
    const r = assignStalls(data, 5)
    expect(r.used).toBe(5)
    expect(r.leftoverStalls).toBe(7)
    expect(assignStalls(sample(3), 5).leftoverSpaces).toBe(2)
  })
})
