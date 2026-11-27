/**
 * Ubica cada fotograma en vivo dentro de la maqueta guardada.
 *
 * Compara los bordes del fotograma con los del mosaico (traslación) y devuelve
 * dónde cae el fotograma en el plano. La primera vez busca en todo el mosaico;
 * después solo cerca de la posición anterior, que es muy rápido.
 */

import { gradientThumb, locateFrame, makePyramid, type Pyramid } from '../core/frameMotion'
import { LOCATE_THUMB_W, type LotPlan, type Offset } from '../core/lotPlan'

/** Parecido mínimo para fiarse de una ubicación */
const MIN_SCORE = 0.3
/** Fotogramas seguidos sin ubicar antes de volver a buscar en todo el mosaico */
const LOST_BEFORE_GLOBAL = 3

export interface Placement {
  /** Esquina superior izquierda del fotograma, en píxeles del plano */
  offset: Offset
  score: number
}

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image()
    img.onload = () => resolve(img)
    img.onerror = () => reject(new Error('No se pudo leer la imagen del mosaico.'))
    img.src = url
  })
}

export class PlanLocalizer {
  private last: { x: number; y: number } | null = null
  private lost = 0
  private readonly frameCanvas: HTMLCanvasElement
  private readonly frameCtx: CanvasRenderingContext2D
  private readonly mosaic: Pyramid
  private readonly factor: number
  private readonly thumbW: number
  private readonly thumbH: number

  private constructor(mosaic: Pyramid, factor: number, thumbW: number, thumbH: number) {
    this.mosaic = mosaic
    this.factor = factor
    this.thumbW = thumbW
    this.thumbH = thumbH
    this.frameCanvas = document.createElement('canvas')
    this.frameCanvas.width = thumbW
    this.frameCanvas.height = thumbH
    const ctx = this.frameCanvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('El navegador no permite leer imágenes.')
    this.frameCtx = ctx
  }

  static async create(plan: Pick<LotPlan, 'w' | 'h' | 'frameW' | 'frameH'>, imageUrl: string): Promise<PlanLocalizer> {
    const image = await loadImage(imageUrl)
    const factor = plan.frameW / LOCATE_THUMB_W
    const w = Math.max(8, Math.round(plan.w / factor))
    const h = Math.max(8, Math.round(plan.h / factor))
    const canvas = document.createElement('canvas')
    canvas.width = w
    canvas.height = h
    const ctx = canvas.getContext('2d', { willReadFrequently: true })
    if (!ctx) throw new Error('El navegador no permite leer imágenes.')
    ctx.drawImage(image, 0, 0, w, h)
    const mosaic = makePyramid(gradientThumb(ctx.getImageData(0, 0, w, h).data, w, h))
    const thumbH = Math.max(8, Math.round((LOCATE_THUMB_W * plan.frameH) / plan.frameW / 2) * 2)
    return new PlanLocalizer(mosaic, factor, LOCATE_THUMB_W, thumbH)
  }

  /** Olvida la posición anterior (p. ej. al cambiar de video) */
  reset(): void {
    this.last = null
    this.lost = 0
  }

  /** Ubica el fotograma actual; null si no se pudo (cámara fuera de la zona mapeada, imagen borrosa…) */
  locate(source: CanvasImageSource): Placement | null {
    this.frameCtx.drawImage(source, 0, 0, this.thumbW, this.thumbH)
    const frame = makePyramid(gradientThumb(this.frameCtx.getImageData(0, 0, this.thumbW, this.thumbH).data, this.thumbW, this.thumbH))
    const found = locateFrame(this.mosaic, frame, this.last ?? undefined)
    if (found.score < MIN_SCORE) {
      this.lost += 1
      if (this.lost >= LOST_BEFORE_GLOBAL) this.last = null
      return null
    }
    this.lost = 0
    this.last = { x: found.x, y: found.y }
    return { offset: { x: found.x * this.factor, y: found.y * this.factor }, score: found.score }
  }
}
