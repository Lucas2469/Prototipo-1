/**
 * Barrido de una cámara que se mueve (giro de 180° o 360°, patrulla, dron).
 *
 * Mira los fotogramas a medida que llegan y decide cuándo ya se vio todo:
 * - `closed`: la cámara se alejó del primer encuadre y volvió a él (dio la vuelta);
 * - `static`: la cámara no se movió (cámara fija: basta una vista);
 * - `collecting`: sigue barriendo.
 * La traslación se estima como en frameMotion.ts (no corrige giro ni zoom).
 */

import { estimateShift, type Pyramid } from './frameMotion'

export type SweepState = 'collecting' | 'static' | 'closed'

export interface SweepStatus {
  state: SweepState
  /** Distancia recorrida desde el primer encuadre, en anchos de fotograma */
  travel: number
  /** Posición respecto del primer encuadre, en píxeles de miniatura fina */
  offset: { x: number; y: number }
  /** Parecido con el primer encuadre (0–1) */
  similarityToStart: number
  /** Se perdió la alineación (la cámara se movió demasiado rápido) */
  lost: boolean
}

export interface SweepOptions {
  /** Recorrido mínimo, en anchos de fotograma, para considerar que hubo un barrido */
  minTravel?: number
  /** Parecido mínimo con el primer encuadre para dar por cerrada la vuelta */
  closeScore?: number
  /** Distancia máxima al encuadre inicial al cerrar, en anchos de fotograma */
  closeRadius?: number
  /** Fotogramas sin movimiento tras los cuales se considera cámara fija */
  staticAfter?: number
  /** Recorrido bajo el cual se considera «sin movimiento», en anchos de fotograma */
  staticTravel?: number
}

const DEFAULTS: Required<SweepOptions> = { minTravel: 0.25, closeScore: 0.5, closeRadius: 0.12, staticAfter: 6, staticTravel: 0.03 }

export class SweepMonitor {
  private first: Pyramid | null = null
  private prev: Pyramid | null = null
  private chain = { x: 0, y: 0 }
  private maxTravel = 0
  private count = 0
  private opts: Required<SweepOptions>

  constructor(options: SweepOptions = {}) {
    this.opts = { ...DEFAULTS, ...options }
  }

  push(frame: Pyramid): SweepStatus {
    this.count += 1
    if (!this.first || !this.prev) {
      this.first = frame
      this.prev = frame
      return { state: 'collecting', travel: 0, offset: { x: 0, y: 0 }, similarityToStart: 1, lost: false }
    }
    const width = frame.fine.w
    const step = estimateShift(this.prev, frame)
    const lost = step.score < 0.2
    if (!lost) {
      this.chain = { x: this.chain.x + step.dx, y: this.chain.y + step.dy }
    }
    this.prev = frame
    const travel = Math.hypot(this.chain.x, this.chain.y) / width
    this.maxTravel = Math.max(this.maxTravel, travel)

    let similarity = 0
    let state: SweepState = 'collecting'
    if (this.maxTravel >= this.opts.minTravel) {
      const back = estimateShift(this.first, frame, 0.35)
      similarity = back.score
      if (back.score >= this.opts.closeScore && Math.hypot(back.dx, back.dy) / width <= this.opts.closeRadius) state = 'closed'
    } else if (this.count >= this.opts.staticAfter && this.maxTravel < this.opts.staticTravel) {
      state = 'static'
    }
    return { state, travel, offset: { ...this.chain }, similarityToStart: similarity, lost }
  }
}
