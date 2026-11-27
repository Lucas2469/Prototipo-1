/**
 * Pruebas de lo que aportan los modelos nuevos:
 *  - caja orientada (YOLOv8-OBB) → detectar vehículos torcidos;
 *  - modelo entrenado sobre estacionamientos (PKLot) → el propio modelo dice
 *    si el cajón está libre u ocupado.
 *
 * Las mismas situaciones están probadas en Python (vision/test_geometry.py),
 * para que el detector y la app no se separen.
 */

import { describe, expect, it } from 'vitest'
import type { Detection, Roi } from '../types'
import { getModel, modelsFor, occupancyFromClassName, supportsAngle } from './models'
import {
  angleDifference,
  clampRoi,
  computeOccupancyFromClasses,
  detectMisplaced,
  misalignment,
  normalizeAngle,
  type SpaceRoi,
} from './vision'

const OPTIONS = { confidenceThreshold: 0.45, overlapThreshold: 0.35, angleToleranceDeg: 25 }

const SPACE: Roi = { x: 0.3, y: 0.5, w: 0.2, h: 0.3 }

const ROIS: SpaceRoi[] = [
  { spaceId: 'sp-1', roi: { x: 0.05, y: 0.5, w: 0.2, h: 0.3 } },
  { spaceId: 'sp-2', roi: SPACE },
  { spaceId: 'sp-3', roi: { x: 0.55, y: 0.5, w: 0.2, h: 0.3 } },
]

/** Vehículo bien encajado dentro de un cajón */
function parkedIn(roi: Roi, angle?: number): Detection {
  return {
    className: 'car',
    confidence: 0.9,
    angle,
    box: { x: roi.x + 0.01, y: roi.y + 0.01, w: roi.w - 0.02, h: roi.h - 0.02 },
  }
}

describe('ángulos', () => {
  it('un rectángulo girado 180° es el mismo rectángulo', () => {
    expect(angleDifference(175, 0)).toBe(5)
    expect(angleDifference(0, 180)).toBe(0)
    expect(angleDifference(90, 0)).toBe(90)
  })

  it('normalizeAngle deja el valor entre 0 y 180', () => {
    expect(normalizeAngle(190)).toBe(10)
    expect(normalizeAngle(-10)).toBe(170)
  })

  it('misalignment devuelve null cuando el modelo no da ángulo', () => {
    expect(misalignment(parkedIn(SPACE), SPACE)).toBeNull()
  })

  it('misalignment compara contra la inclinación del cajón', () => {
    const inclinado: Roi = { ...SPACE, angle: 30 }
    expect(misalignment(parkedIn(inclinado, 35), inclinado)).toBe(5)
  })

  it('clampRoi conserva la inclinación del cajón', () => {
    expect(clampRoi({ x: 0.1, y: 0.1, w: 0.2, h: 0.2, angle: 200 }).angle).toBe(20)
  })
})

describe('vehículo torcido', () => {
  it('reporta el vehículo que entró girado más que la tolerancia', () => {
    const findings = detectMisplaced(ROIS, [parkedIn(SPACE, 40)], OPTIONS)
    expect(findings).toHaveLength(1)
    expect(findings[0].type).toBe('misaligned')
    expect(findings[0].spaceId).toBe('sp-2')
    expect(findings[0].angleDeltaDeg).toBe(40)
  })

  it('no reporta una desviación dentro de la tolerancia', () => {
    expect(detectMisplaced(ROIS, [parkedIn(SPACE, 10)], OPTIONS)).toEqual([])
  })

  it('no reporta nada si el modelo no entrega ángulo', () => {
    const estricto = { ...OPTIONS, angleToleranceDeg: 1 }
    expect(detectMisplaced(ROIS, [parkedIn(SPACE)], estricto)).toEqual([])
  })

  it('mide la desviación contra el cajón inclinado, no contra la horizontal', () => {
    const rois: SpaceRoi[] = [{ spaceId: 'sp-1', roi: { ...SPACE, angle: 45 } }]
    // El vehículo también está a 45°: está bien estacionado
    expect(detectMisplaced(rois, [parkedIn(SPACE, 45)], OPTIONS)).toEqual([])
    // Horizontal en un cajón diagonal: mal estacionado
    const findings = detectMisplaced(rois, [parkedIn(SPACE, 0)], OPTIONS)
    expect(findings[0].type).toBe('misaligned')
  })
})

describe('modelo entrenado sobre estacionamientos', () => {
  const occupancyDetection = (roi: Roi, className: string): Detection => ({
    className,
    confidence: 0.88,
    box: roi,
  })

  it('traduce los nombres de clase habituales', () => {
    expect(occupancyFromClassName('space-occupied')).toBe('occupied')
    expect(occupancyFromClassName('Space-Empty')).toBe('empty')
    expect(occupancyFromClassName('car')).toBeNull()
  })

  it('usa la clase del modelo en vez de la geometría', () => {
    const detections = [
      occupancyDetection(ROIS[0].roi, 'space-occupied'),
      occupancyDetection(ROIS[1].roi, 'space-empty'),
    ]
    const results = computeOccupancyFromClasses(ROIS, detections, OPTIONS)
    expect(results.find((r) => r.spaceId === 'sp-1')?.occupied).toBe(true)
    expect(results.find((r) => r.spaceId === 'sp-2')?.occupied).toBe(false)
  })

  it('no inventa estado para un cajón que el modelo no vio', () => {
    const results = computeOccupancyFromClasses(ROIS, [], OPTIONS)
    expect(results.every((r) => r.occupied === false && r.confidence === 0.5)).toBe(true)
  })
})

describe('catálogo de modelos', () => {
  it('yolo26n es el modelo por defecto cuando la clave no existe', () => {
    expect(getModel('no-existe').key).toBe('yolo26n')
  })

  it('solo los modelos de caja orientada admiten ángulo', () => {
    expect(supportsAngle('yolov8n-obb')).toBe(true)
    expect(supportsAngle('yolov8n')).toBe(false)
  })

  it('separa los modelos por dónde corren', () => {
    expect(modelsFor('browser').every((m) => m.runtime === 'browser')).toBe(true)
    expect(modelsFor('python').length).toBeGreaterThan(1)
  })

  it('YOLO26-OBB reemplaza a YOLOv8-OBB para el ángulo', () => {
    expect(supportsAngle('yolo26n-obb')).toBe(true)
    expect(supportsAngle('yolo26s-obb')).toBe(true)
    expect(getModel('yolo26n-obb').weights).toBe('yolo26n-obb.pt')
  })

  it('los selectores ya no ofrecen YOLOv8 ni YOLO11', () => {
    const keys = modelsFor('python').map((m) => m.key)
    expect(keys).toContain('yolo26n')
    expect(keys).toContain('yolo26n-obb')
    expect(keys.some((k) => k.startsWith('yolov8') || k.startsWith('yolo11'))).toBe(false)
  })

  it('una cámara antigua conserva su modelo en el selector y sigue funcionando', () => {
    expect(modelsFor('python', 'yolov8n').map((m) => m.key)).toContain('yolov8n')
    expect(modelsFor('python', 'yolov8n').filter((m) => m.legacy).length).toBe(1)
    expect(getModel('yolov8n').key).toBe('yolov8n')
  })
})
