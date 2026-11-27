import { describe, expect, it } from 'vitest'
import type { Detection } from '../types'
import { ChangeGate } from './stability'
import { classifySpaces, convexIntersectionArea, countTriState, rectToPolygon, TriStateSmoother } from './occupancyEngine'

/**
 * Escena de cámara LATERAL: dos cajones en la misma columna, uno adelante (abajo en la
 * imagen) y otro atrás (arriba). Un auto alto en el cajón de adelante tapa con su carrocería
 * el cajón de atrás, sin apoyarse en él.
 */
const FRONT = { spaceId: 'adelante', roi: { x: 0.2, y: 0.6, w: 0.3, h: 0.3 } }
const BACK = { spaceId: 'atras', roi: { x: 0.2, y: 0.35, w: 0.3, h: 0.25 } }
const SIDE = { spaceId: 'costado', roi: { x: 0.6, y: 0.6, w: 0.3, h: 0.3 } }

const car = (x: number, y: number, w: number, h: number, confidence = 0.9): Detection => ({
  className: 'car',
  confidence,
  box: { x, y, w, h },
})

/** Auto estacionado adelante: caja alta que tapa el cajón de atrás */
const CAR_FRONT = car(0.21, 0.45, 0.28, 0.43)
/** Auto estacionado atrás, visible */
const CAR_BACK = car(0.21, 0.2, 0.28, 0.38)

const byId = (readings: { spaceId: string; state: string; reason: string; occluded?: boolean }[]) =>
  Object.fromEntries(readings.map((r) => [r.spaceId, r]))

describe('geometría', () => {
  it('intersección de rectángulos', () => {
    const a = rectToPolygon({ x: 0, y: 0, w: 2, h: 2 })
    const b = rectToPolygon({ x: 1, y: 1, w: 2, h: 2 })
    expect(convexIntersectionArea(a, b)).toBeCloseTo(1, 6)
    expect(convexIntersectionArea(a, rectToPolygon({ x: 5, y: 5, w: 1, h: 1 }))).toBe(0)
  })
})

describe('classifySpaces (vista lateral)', () => {
  it('un cajón despejado y visible es libre', () => {
    const r = byId(classifySpaces([FRONT, BACK, SIDE], []))
    expect(r.adelante.state).toBe('free')
    expect(r.atras.state).toBe('free')
  })

  it('el auto de adelante ocupa su cajón y deja el de atrás INDETERMINADO (tapado), nunca libre', () => {
    const r = byId(classifySpaces([FRONT, BACK, SIDE], [CAR_FRONT]))
    expect(r.adelante.state).toBe('occupied')
    expect(r.atras.state).toBe('unknown')
    expect(r.atras.occluded).toBe(true)
    expect(r.atras.reason).toContain('tapado')
    // el cajón del costado no está tapado: sigue libre
    expect(r.costado.state).toBe('free')
  })

  it('si el auto de atrás se ve, su cajón está ocupado aunque haya otro adelante', () => {
    const r = byId(classifySpaces([FRONT, BACK], [CAR_FRONT, CAR_BACK]))
    expect(r.adelante.state).toBe('occupied')
    expect(r.atras.state).toBe('occupied')
  })

  it('un auto de ATRÁS no tapa el cajón de adelante', () => {
    const r = byId(classifySpaces([FRONT, BACK], [CAR_BACK]))
    expect(r.atras.state).toBe('occupied')
    expect(r.adelante.state).toBe('free')
  })

  it('un auto que pisa el cajón solo a medias lo deja indeterminado', () => {
    const half = car(0.42, 0.62, 0.3, 0.26) // huella mitad en «adelante», mitad fuera
    const r = byId(classifySpaces([FRONT], [half]))
    expect(r.adelante.state).toBe('unknown')
  })

  it('ignora detecciones por debajo de la confianza mínima', () => {
    const r = byId(classifySpaces([FRONT], [car(0.21, 0.6, 0.28, 0.29, 0.2)], { confidenceThreshold: 0.45 }))
    expect(r.adelante.state).toBe('free')
  })

  it('acepta cajones con contorno (polygon) además de rectángulo', () => {
    const poly = { spaceId: 'poligono', polygon: rectToPolygon(FRONT.roi) }
    const r = byId(classifySpaces([poly], [car(0.21, 0.6, 0.28, 0.29)]))
    expect(r.poligono.state).toBe('occupied')
  })
})

describe('classifySpaces (vista cenital)', () => {
  it('no aplica oclusión y usa toda la caja como huella', () => {
    const r = byId(classifySpaces([FRONT, BACK], [CAR_FRONT], { topDown: true }))
    expect(r.atras.occluded).toBeUndefined()
    expect(r.adelante.state).toBe('occupied')
  })
})

describe('TriStateSmoother', () => {
  it('un cajón ocupado que queda tapado sigue OCUPADO durante el plazo de retención', () => {
    const smoother = new TriStateSmoother({ occludedHoldMs: 60_000 })
    const t0 = 1_000_000
    // el auto de atrás se ve
    smoother.update(classifySpaces([FRONT, BACK], [CAR_BACK]), t0)
    // llega otro auto adelante y tapa al de atrás (que ya no se detecta)
    const later = byId(smoother.update(classifySpaces([FRONT, BACK], [CAR_FRONT]), t0 + 10_000))
    expect(later.atras.state).toBe('occupied')
    expect(later.atras.reason).toContain('tapado')
  })

  it('pasado el plazo de retención, el cajón tapado pasa a indeterminado (no a libre)', () => {
    const smoother = new TriStateSmoother({ occludedHoldMs: 60_000, confirmUnknown: 2 })
    const t0 = 1_000_000
    smoother.update(classifySpaces([BACK], [CAR_BACK]), t0)
    const covered = classifySpaces([FRONT, BACK], [CAR_FRONT])
    let last = byId(smoother.update(covered, t0 + 120_000))
    last = byId(smoother.update(covered, t0 + 121_000))
    expect(last.atras.state).toBe('unknown')
  })

  it('un cajón libre que queda tapado pasa a indeterminado, nunca sigue «libre» sin verlo', () => {
    const smoother = new TriStateSmoother({ confirmUnknown: 3 })
    smoother.update(classifySpaces([FRONT, BACK], []), 0)
    const covered = classifySpaces([FRONT, BACK], [CAR_FRONT])
    let r = byId(smoother.update(covered, 1000))
    r = byId(smoother.update(covered, 2000))
    expect(r.atras.state).toBe('free') // aún sin confirmar (2 de 3)
    r = byId(smoother.update(covered, 3000))
    expect(r.atras.state).toBe('unknown')
  })

  it('pasar a libre exige más confirmaciones que pasar a ocupado', () => {
    const smoother = new TriStateSmoother({ confirmOccupied: 2, confirmFree: 4 })
    smoother.update(classifySpaces([FRONT], []), 0)
    const busy = classifySpaces([FRONT], [car(0.21, 0.6, 0.28, 0.29)])
    smoother.update(busy, 1)
    expect(byId(smoother.update(busy, 2)).adelante.state).toBe('occupied')
    const empty = classifySpaces([FRONT], [])
    for (let i = 0; i < 3; i++) expect(byId(smoother.update(empty, 3 + i)).adelante.state).toBe('occupied')
    expect(byId(smoother.update(empty, 10)).adelante.state).toBe('free')
  })

  it('cuenta por estado', () => {
    expect(countTriState(classifySpaces([FRONT, BACK, SIDE], [CAR_FRONT]))).toEqual({ occupied: 1, free: 1, unknown: 1 })
  })
})

describe('ChangeGate con tres estados', () => {
  it('escribe cuando un cajón pasa de libre a indeterminado', () => {
    const gate = new ChangeGate(60_000)
    expect(gate.shouldWrite([{ spaceId: 'a', occupied: false, confidence: 0.8, state: 'free' }], 0)).toBe(true)
    expect(gate.shouldWrite([{ spaceId: 'a', occupied: false, confidence: 0.8, state: 'free' }], 1)).toBe(false)
    expect(gate.shouldWrite([{ spaceId: 'a', occupied: false, confidence: 0.4, state: 'unknown' }], 2)).toBe(true)
  })
})

describe('auto pequeño dentro de un cajón grande', () => {
  const BIG = { spaceId: 'grande', roi: { x: 0.1, y: 0.25, w: 0.106, h: 0.444 } }
  it('un auto que cae entero dentro del cajón lo ocupa aunque no lo llene', () => {
    // Medidas del caso que fallaba en evaluate.py: la huella cubre ~30 % del cajón, pero está toda dentro
    const r = byId(classifySpaces([BIG], [car(0.11, 0.31, 0.078, 0.305)]))
    expect(r.grande.state).toBe('occupied')
    expect(r.grande.reason).toBe('vehículo dentro del cajón')
  })
  it('un auto que solo asoma desde afuera sigue indeterminado', () => {
    const r = byId(classifySpaces([BIG], [car(0.16, 0.45, 0.2, 0.3)]))
    expect(r.grande.state).toBe('unknown')
  })
})
