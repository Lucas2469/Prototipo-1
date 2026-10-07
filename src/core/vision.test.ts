import { describe, expect, it } from 'vitest'
import type { Detection, Roi } from '../types'
import {
  autoDistributeRois,
  clampRoi,
  computeOccupancy,
  detectMisplaced,
  iou,
  normalizeBox,
  roiCoverage,
  type SpaceRoi,
} from './vision'

const OPTIONS = { confidenceThreshold: 0.45, overlapThreshold: 0.35 }

function detection(box: Roi, confidence = 0.9, className = 'car'): Detection {
  return { className, confidence, box }
}

function laneRois(count: number): SpaceRoi[] {
  return autoDistributeRois(count).map((roi, i) => ({ spaceId: `sp-${i + 1}`, roi }))
}

/** Vehículo bien estacionado dentro de un espacio */
function parkedIn(roi: Roi): Roi {
  return {
    x: roi.x + roi.w * 0.1,
    y: roi.y + roi.h * 0.12,
    w: roi.w * 0.8,
    h: roi.h * 0.76,
  }
}

describe('geometría de cajas', () => {
  it('iou es 1 con cajas idénticas y 0 con cajas separadas', () => {
    const box = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
    expect(iou(box, box)).toBeCloseTo(1)
    expect(iou(box, { x: 0.6, y: 0.6, w: 0.2, h: 0.2 })).toBe(0)
  })

  it('roiCoverage mide la parte del espacio cubierta por el vehículo', () => {
    expect(roiCoverage({ x: 0, y: 0, w: 1, h: 1 }, { x: 0.5, y: 0, w: 1, h: 1 })).toBeCloseTo(0.5)
  })

  it('normalizeBox convierte píxeles a coordenadas 0–1', () => {
    expect(normalizeBox({ x: 320, y: 180, w: 160, h: 90 }, 640, 360)).toEqual({
      x: 0.5,
      y: 0.5,
      w: 0.25,
      h: 0.25,
    })
  })
})

describe('computeOccupancy — estado de cada espacio', () => {
  const rois = laneRois(4)

  it('marca ocupado solo el espacio donde está el vehículo', () => {
    const results = computeOccupancy(rois, [detection(parkedIn(rois[1].roi))], OPTIONS)
    expect(results.map((r) => r.occupied)).toEqual([false, true, false, false])
  })

  it('deja todos disponibles cuando no hay detecciones', () => {
    expect(computeOccupancy(rois, [], OPTIONS).every((r) => !r.occupied)).toBe(true)
  })

  it('ignora detecciones por debajo del umbral de confianza', () => {
    const results = computeOccupancy(rois, [detection(parkedIn(rois[0].roi), 0.2)], OPTIONS)
    expect(results[0].occupied).toBe(false)
  })

  it('ignora objetos que no son vehículos', () => {
    const results = computeOccupancy(rois, [detection(parkedIn(rois[0].roi), 0.95, 'person')], OPTIONS)
    expect(results[0].occupied).toBe(false)
  })

  it('no marca ocupado un espacio apenas rozado por un vehículo', () => {
    const roi = rois[2].roi
    const grazing = detection({ x: roi.x + roi.w * 0.85, y: roi.y, w: roi.w, h: roi.h })
    expect(computeOccupancy(rois, [grazing], OPTIONS)[2].occupied).toBe(false)
  })

  it('distingue espacios distintos (lo que el conteo simple no podía hacer)', () => {
    const results = computeOccupancy(rois, [detection(parkedIn(rois[3].roi))], OPTIONS)
    expect(results[3].occupied).toBe(true)
    expect(results[0].occupied).toBe(false)
  })
})

describe('detectMisplaced — uso indebido del espacio', () => {
  const rois = laneRois(6)

  it('no reporta nada cuando todos están bien estacionados', () => {
    const detections = rois.map(({ roi }) => detection(parkedIn(roi)))
    expect(detectMisplaced(rois, detections, OPTIONS)).toHaveLength(0)
  })

  it('detecta un vehículo que invade dos espacios', () => {
    const a = rois[1].roi
    const box = { x: a.x + a.w * 0.5, y: a.y + a.h * 0.1, w: a.w * 0.95, h: a.h * 0.78 }
    const findings = detectMisplaced(rois, [detection(box)], OPTIONS)
    expect(findings).toHaveLength(1)
    expect(findings[0].type).toBe('double_occupancy')
  })

  it('detecta un vehículo mayormente fuera del espacio delimitado', () => {
    const roi = rois[2].roi
    const box = { x: roi.x + roi.w * 0.07, y: roi.y + roi.h * 0.55, w: roi.w * 0.86, h: roi.h * 0.8 }
    const findings = detectMisplaced(rois, [detection(box)], OPTIONS)
    expect(findings).toHaveLength(1)
    expect(findings[0].type).toBe('outside_space')
  })

  it('detecta un vehículo en doble fila (fuera de todo espacio)', () => {
    const top = Math.min(...rois.map((r) => r.roi.y))
    const box = { x: 0.3, y: Math.max(0.02, top - 0.2), w: 0.12, h: 0.14 }
    const findings = detectMisplaced(rois, [detection(box)], OPTIONS)
    expect(findings).toHaveLength(1)
    expect(findings[0].type).toBe('double_parking')
  })
})

describe('autoDistributeRois', () => {
  it.each([1, 8, 12])('genera %i regiones dentro del fotograma y sin superposición', (count) => {
    const rois = autoDistributeRois(count)
    expect(rois).toHaveLength(count)
    for (const roi of rois) {
      expect(roi.x).toBeGreaterThanOrEqual(0)
      expect(roi.y).toBeGreaterThanOrEqual(0)
      expect(roi.x + roi.w).toBeLessThanOrEqual(1.0001)
      expect(roi.y + roi.h).toBeLessThanOrEqual(1.0001)
    }
    for (let i = 0; i < rois.length; i++) {
      for (let j = i + 1; j < rois.length; j++) {
        expect(iou(rois[i], rois[j])).toBe(0)
      }
    }
  })

  it('clampRoi mantiene la región dentro del fotograma', () => {
    const roi = clampRoi({ x: 0.95, y: -0.2, w: 0.3, h: 0.3 })
    expect(roi.x + roi.w).toBeLessThanOrEqual(1)
    expect(roi.y).toBe(0)
  })
})
