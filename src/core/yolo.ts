/**
 * Piezas puras para correr YOLOv8 (exportado a ONNX) en el navegador.
 *
 * Aquí no hay red ni ONNX Runtime: solo la preparación de la imagen y la
 * lectura del resultado, para poder probarlas con Vitest. La carga del modelo
 * y la inferencia están en src/services/yoloModel.ts.
 *
 * Por qué YOLOv8 y no COCO-SSD: ambos se entrenan con COCO, pero YOLOv8
 * detecta bastante mejor objetos pequeños y vistos desde arriba, que es lo que
 * ve una cámara cenital sobre un estacionamiento. Junto con los recortes
 * (mosaicos) de stability.ts reconoce los autos que COCO-SSD dejaba pasar.
 */

import { mergePredictions, type PixelPrediction } from './stability'

export const COCO_CLASSES = [
  'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light',
  'fire hydrant', 'stop sign', 'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow',
  'elephant', 'bear', 'zebra', 'giraffe', 'backpack', 'umbrella', 'handbag', 'tie', 'suitcase', 'frisbee',
  'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard',
  'tennis racket', 'bottle', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple',
  'sandwich', 'orange', 'broccoli', 'carrot', 'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch',
  'potted plant', 'bed', 'dining table', 'toilet', 'tv', 'laptop', 'mouse', 'remote', 'keyboard', 'cell phone',
  'microwave', 'oven', 'toaster', 'sink', 'refrigerator', 'book', 'clock', 'vase', 'scissors', 'teddy bear',
  'hair drier', 'toothbrush',
] as const

/** car, motorcycle, bus, truck */
export const YOLO_VEHICLE_IDS: ReadonlySet<number> = new Set([2, 3, 5, 7])

export const YOLO_INPUT_SIZE = 640

export interface LetterboxMeta {
  size: number
  scale: number
  padX: number
  padY: number
  srcWidth: number
  srcHeight: number
}

/** Cómo se acomoda una imagen cualquiera en el cuadrado del modelo sin deformarla */
export function letterboxMeta(srcWidth: number, srcHeight: number, size = YOLO_INPUT_SIZE): LetterboxMeta {
  const scale = Math.min(size / srcWidth, size / srcHeight)
  return {
    size,
    scale,
    padX: (size - srcWidth * scale) / 2,
    padY: (size - srcHeight * scale) / 2,
    srcWidth,
    srcHeight,
  }
}

/** RGBA (size×size) → tensor CHW normalizado 0–1, el formato que espera YOLO */
export function rgbaToChw(rgba: Uint8ClampedArray, size = YOLO_INPUT_SIZE, reuse?: Float32Array): Float32Array {
  const plane = size * size
  const out = reuse && reuse.length === 3 * plane ? reuse : new Float32Array(3 * plane)
  for (let i = 0; i < plane; i += 1) {
    out[i] = rgba[i * 4] / 255
    out[plane + i] = rgba[i * 4 + 1] / 255
    out[2 * plane + i] = rgba[i * 4 + 2] / 255
  }
  return out
}

export interface DecodeOptions {
  confidence: number
  iou: number
  classIds: ReadonlySet<number>
}

/**
 * Lee la salida de YOLOv8 con forma [1, 4+clases, cajas] (canal primero):
 * filas 0–3 = centro x, centro y, ancho, alto (en píxeles del cuadrado de 640),
 * resto = puntaje de cada clase. Devuelve cajas en píxeles de la imagen original.
 */
export function decodeYolo(
  output: Float32Array,
  numClasses: number,
  numBoxes: number,
  meta: LetterboxMeta,
  options: Partial<DecodeOptions> = {},
): PixelPrediction[] {
  const opts: DecodeOptions = { confidence: 0.25, iou: 0.45, classIds: YOLO_VEHICLE_IDS, ...options }
  const candidates: PixelPrediction[] = []

  for (let i = 0; i < numBoxes; i += 1) {
    let bestScore = 0
    let bestClass = -1
    for (const classId of opts.classIds) {
      if (classId >= numClasses) continue
      const score = output[(4 + classId) * numBoxes + i]
      if (score > bestScore) {
        bestScore = score
        bestClass = classId
      }
    }
    if (bestScore < opts.confidence) continue

    const cx = output[i]
    const cy = output[numBoxes + i]
    const w = output[2 * numBoxes + i]
    const h = output[3 * numBoxes + i]

    // Del cuadrado del modelo a la imagen original (quitando el relleno)
    const x1 = Math.max(0, (cx - w / 2 - meta.padX) / meta.scale)
    const y1 = Math.max(0, (cy - h / 2 - meta.padY) / meta.scale)
    const x2 = Math.min(meta.srcWidth, (cx + w / 2 - meta.padX) / meta.scale)
    const y2 = Math.min(meta.srcHeight, (cy + h / 2 - meta.padY) / meta.scale)
    if (x2 <= x1 || y2 <= y1) continue

    candidates.push({
      class: COCO_CLASSES[bestClass] ?? 'object',
      score: bestScore,
      bbox: [x1, y1, x2 - x1, y2 - y1],
    })
  }

  // Supresión de no-máximos: una sola caja por vehículo (sin la regla de "contenido en")
  return mergePredictions(candidates, opts.iou, 2)
}
