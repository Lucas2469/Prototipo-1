import { describe, expect, it } from 'vitest'
import { COCO_CLASSES, decodeYolo, letterboxMeta, rgbaToChw } from './yolo'

const NC = 80
const N = 4

/** Arma una salida [1, 84, N] con cajas indicadas: [cx, cy, w, h, claseId, puntaje] */
function fakeOutput(boxes: [number, number, number, number, number, number][]): Float32Array {
  const out = new Float32Array((4 + NC) * N)
  boxes.forEach(([cx, cy, w, h, cls, score], i) => {
    out[i] = cx
    out[N + i] = cy
    out[2 * N + i] = w
    out[3 * N + i] = h
    out[(4 + cls) * N + i] = score
  })
  return out
}

describe('letterboxMeta', () => {
  it('centra una imagen apaisada sin deformarla', () => {
    const m = letterboxMeta(1280, 720, 640)
    expect(m.scale).toBe(0.5)
    expect(m.padX).toBe(0)
    expect(m.padY).toBe(140)
  })
})

describe('rgbaToChw', () => {
  it('separa los canales y normaliza a 0–1', () => {
    const rgba = new Uint8ClampedArray([255, 0, 128, 255]) // un solo píxel
    const out = rgbaToChw(rgba, 1)
    expect(out).toHaveLength(3)
    expect(out[0]).toBe(1)
    expect(out[1]).toBe(0)
    expect(out[2]).toBeGreaterThan(0.49)
  })
})

describe('decodeYolo', () => {
  const meta = letterboxMeta(640, 640, 640)

  it('devuelve vehículos con clase y caja en píxeles', () => {
    const out = decodeYolo(fakeOutput([[320, 320, 100, 60, 2, 0.9]]), NC, N, meta)
    expect(out).toHaveLength(1)
    expect(out[0].class).toBe('car')
    expect(out[0].bbox).toEqual([270, 290, 100, 60])
  })

  it('ignora clases que no son vehículo y puntajes bajos', () => {
    const out = decodeYolo(
      fakeOutput([
        [100, 100, 50, 50, 0, 0.95], // persona
        [300, 300, 80, 40, 2, 0.1], // auto con poca confianza
        [500, 500, 90, 50, 7, 0.6], // camión
      ]),
      NC,
      N,
      meta,
    )
    expect(out.map((p) => p.class)).toEqual(['truck'])
  })

  it('une cajas duplicadas del mismo vehículo', () => {
    const out = decodeYolo(
      fakeOutput([
        [320, 320, 100, 60, 2, 0.9],
        [322, 321, 100, 60, 2, 0.7],
      ]),
      NC,
      N,
      meta,
    )
    expect(out).toHaveLength(1)
    expect(out[0].score).toBeCloseTo(0.9)
  })

  it('devuelve las cajas en coordenadas de la imagen original, no del cuadrado', () => {
    const wide = letterboxMeta(1280, 720, 640) // escala 0.5, relleno vertical 140
    // Un auto en el centro de la imagen original (640, 360) cae en (320, 320) del cuadrado
    const out = decodeYolo(fakeOutput([[320, 320, 100, 50, 2, 0.9]]), NC, N, wide)
    expect(out[0].bbox[0]).toBeCloseTo(540)
    expect(out[0].bbox[1]).toBeCloseTo(310)
    expect(out[0].bbox[2]).toBeCloseTo(200)
    expect(out[0].bbox[3]).toBeCloseTo(100)
  })

  it('la lista de clases COCO tiene 80 nombres', () => {
    expect(COCO_CLASSES).toHaveLength(80)
    expect(COCO_CLASSES[2]).toBe('car')
    expect(COCO_CLASSES[7]).toBe('truck')
  })
})
