/**
 * Detección en vista aérea (dron o cámara cenital).
 *
 * Causa raíz medida con el video de prueba: los modelos COCO nunca vieron un
 * auto desde arriba y lo llaman «cell phone», «tv», «laptop», «suitcase» o
 * «boat» con 0.9+ de confianza. El filtro normal solo acepta car/truck/bus/
 * motorcycle y descartaba casi todo. Aquí esas etiquetas se aceptan SOLO si la
 * caja tiene tamaño y forma de auto.
 */

import type { PixelPrediction } from './stability'

/** boat, suitcase, tv, laptop, cell phone */
export const AERIAL_ALIAS_IDS: ReadonlySet<number> = new Set([8, 28, 62, 63, 67])
export const AERIAL_ALIAS_NAMES: ReadonlySet<string> = new Set(['boat', 'suitcase', 'tv', 'laptop', 'cell phone'])

/** Clases que el decodificador de YOLO debe conservar en modo aéreo */
/** car, motorcycle, bus, truck (mismos ids que YOLO_VEHICLE_IDS en yolo.ts) */
const VEHICLE_IDS = [2, 3, 5, 7]
export const AERIAL_CLASS_IDS: ReadonlySet<number> = new Set([...VEHICLE_IDS, ...AERIAL_ALIAS_IDS])

export interface AerialOptions {
  /** Confianza mínima para aceptar una etiqueta «prestada» (cell phone, tv…) */
  aliasConfidence: number
  /** Área mínima de la caja como fracción del fotograma */
  minAreaFraction: number
  /** Relación de lados máxima, medida en píxeles (un auto cenital es ~1.5–2.5) */
  maxAspect: number
}

export const DEFAULT_AERIAL: AerialOptions = { aliasConfidence: 0.5, minAreaFraction: 0.004, maxAspect: 3.2 }

/**
 * Filtra las predicciones de un fotograma en modo aéreo y renombra a «car»
 * las etiquetas prestadas. `width`/`height` son los píxeles del fotograma.
 */
export function filterAerial(
  predictions: PixelPrediction[],
  width: number,
  height: number,
  options: Partial<AerialOptions> = {},
): PixelPrediction[] {
  const opts = { ...DEFAULT_AERIAL, ...options }
  const frameArea = width * height
  const out: PixelPrediction[] = []
  for (const p of predictions) {
    const [, , w, h] = p.bbox
    if (!(w > 0 && h > 0)) continue
    if (AERIAL_ALIAS_NAMES.has(p.class)) {
      if (p.score < opts.aliasConfidence) continue
      if ((w * h) / frameArea < opts.minAreaFraction) continue
      if (Math.max(w / h, h / w) > opts.maxAspect) continue
      if (Math.min(w / h, h / w) < 0.3) continue
      out.push({ ...p, class: 'car' })
    } else {
      out.push(p)
    }
  }
  return out
}
