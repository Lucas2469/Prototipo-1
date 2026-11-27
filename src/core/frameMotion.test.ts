import { describe, expect, it } from 'vitest'
import { gradientThumb, makePyramid, estimateShift, registerSequence } from './frameMotion'

/** Imagen de ruido suave "grande" desde la que se recortan fotogramas desplazados */
function world(W: number, H: number): Uint8ClampedArray {
  const px = new Uint8ClampedArray(W * H * 4)
  let seed = 7
  const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
  const blocks: number[] = []
  const bw = 6
  for (let i = 0; i < Math.ceil(W / bw) * Math.ceil(H / bw); i += 1) blocks.push(rnd() * 255)
  for (let y = 0; y < H; y += 1) {
    for (let x = 0; x < W; x += 1) {
      const v = blocks[Math.floor(y / bw) * Math.ceil(W / bw) + Math.floor(x / bw)]
      const o = (y * W + x) * 4
      px[o] = px[o + 1] = px[o + 2] = v
      px[o + 3] = 255
    }
  }
  return px
}

function crop(src: Uint8ClampedArray, W: number, x0: number, y0: number, w: number, h: number) {
  const out = new Uint8ClampedArray(w * h * 4)
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const s = ((y0 + y) * W + (x0 + x)) * 4
      const o = (y * w + x) * 4
      out[o] = src[s]
      out[o + 1] = src[s + 1]
      out[o + 2] = src[s + 2]
      out[o + 3] = 255
    }
  }
  return out
}

describe('estimateShift', () => {
  const W = 400
  const H = 220
  const big = world(W, H)
  const w = 160
  const h = 90
  const pyr = (x0: number, y0: number) => makePyramid(gradientThumb(crop(big, W, x0, y0, w, h), w, h))

  it('recupera una traslación conocida', () => {
    // b es a desplazado 37 px a la derecha y 11 hacia abajo en el mundo:
    // un punto de b está en el sistema de a en (x + 37, y + 11)
    const a = pyr(20, 20)
    const b = pyr(57, 31)
    const s = estimateShift(a, b)
    expect(s.dx).toBe(37)
    expect(s.dy).toBe(11)
    expect(s.score).toBeGreaterThan(0.8)
  })

  it('encadena varios fotogramas', () => {
    const frames = [pyr(10, 10), pyr(40, 20), pyr(75, 25), pyr(110, 35)]
    const r = registerSequence(frames)
    expect(r.offsets[3]).toEqual({ x: 100, y: 25 })
    expect(r.reliable.every(Boolean)).toBe(true)
  })

  it('marca como poco fiable cuando no hay solape reconocible', () => {
    const other = world(400, 220)
    // mundo distinto: no hay nada en común
    let seed = 99
    for (let i = 0; i < other.length; i += 4) {
      seed = (seed * 1103515245 + 12345) >>> 0
      other[i] = other[i + 1] = other[i + 2] = seed % 255
    }
    const a = pyr(20, 20)
    const b = makePyramid(gradientThumb(crop(other, W, 20, 20, w, h), w, h))
    expect(estimateShift(a, b).score).toBeLessThan(0.25)
  })
})
