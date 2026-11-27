import { describe, expect, it } from 'vitest'
import { AERIAL_CLASS_IDS, filterAerial } from './aerial'

const pred = (cls: string, score: number, w: number, h: number) => ({ class: cls, score, bbox: [10, 10, w, h] as [number, number, number, number] })

describe('filterAerial', () => {
  const W = 1280
  const H = 720
  it('acepta «cell phone» con forma de auto y lo renombra a car', () => {
    const out = filterAerial([pred('cell phone', 0.93, 220, 120)], W, H)
    expect(out).toHaveLength(1)
    expect(out[0].class).toBe('car')
  })
  it('descarta etiquetas prestadas con poca confianza, diminutas o deformes', () => {
    expect(filterAerial([pred('tv', 0.4, 220, 120)], W, H)).toHaveLength(0)
    expect(filterAerial([pred('laptop', 0.9, 20, 12)], W, H)).toHaveLength(0)
    expect(filterAerial([pred('suitcase', 0.9, 600, 60)], W, H)).toHaveLength(0)
  })
  it('deja pasar los vehículos normales sin tocarlos', () => {
    const out = filterAerial([pred('truck', 0.3, 50, 30)], W, H)
    expect(out[0].class).toBe('truck')
  })
  it('ids de clases: vehículos más etiquetas prestadas', () => {
    for (const id of [2, 3, 5, 7, 8, 28, 62, 63, 67]) expect(AERIAL_CLASS_IDS.has(id)).toBe(true)
    expect(AERIAL_CLASS_IDS.has(0)).toBe(false)
  })
})
