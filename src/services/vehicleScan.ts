/**
 * Recorre varios fotogramas de un video, una foto o una cámara y devuelve los
 * vehículos vistos en cada uno (cajas normalizadas 0–1). Lo usa el mapeo
 * automático de espacios (RoiEditor + core/autoMap.ts).
 */

import { AERIAL_CLASS_IDS, filterAerial } from '../core/aerial'
import { buildTiles, filterDetections, mergePredictions, type PixelPrediction } from '../core/stability'
import { VEHICLE_CLASSES, normalizeBox } from '../core/vision'
import type { Detection, Roi } from '../types'
import { loadYolo, type YoloDetector } from './yoloModel'

export type ScanSource = HTMLVideoElement | HTMLImageElement | HTMLCanvasElement

export interface ScanModel {
  name: string
  fullFrameOnly: boolean
  minScore: number
  detect(input: CanvasImageSource, maxBoxes?: number, minScore?: number, classIds?: ReadonlySet<number>): Promise<PixelPrediction[]>
}

let cachedModel: Promise<ScanModel> | null = null

export async function loadScanModel(): Promise<ScanModel> {
  cachedModel ??= (async () => {
    const yolo: YoloDetector | null = await loadYolo()
    if (!yolo) {
      throw new Error('No se pudo cargar el modelo YOLO26 (¿faltan los archivos de public/models?).')
    }
    return yolo
  })().catch((error) => {
    cachedModel = null
    throw error
  })
  return cachedModel
}

function sizeOf(source: ScanSource): { width: number; height: number } {
  if (source instanceof HTMLVideoElement) return { width: source.videoWidth, height: source.videoHeight }
  if (source instanceof HTMLCanvasElement) return { width: source.width, height: source.height }
  return { width: source.naturalWidth, height: source.naturalHeight }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Vehículos de un fotograma en píxeles. En modo aéreo (dron o cámara cenital)
 * también acepta las etiquetas «cell phone», «tv»… que los modelos COCO dan a
 * un auto visto desde arriba, siempre que la caja tenga forma de auto.
 */
export async function detectPixels(
  model: ScanModel,
  source: ScanSource,
  aerial = false,
  /** true: una sola pasada sobre la imagen completa (mucho más rápido que con recortes) */
  fullFrame = false,
): Promise<{ width: number; height: number; predictions: PixelPrediction[] }> {
  const { width, height } = sizeOf(source)
  if (!width || !height) return { width, height, predictions: [] }

  const canvas = document.createElement('canvas')
  const all: PixelPrediction[] = []
  for (const tile of buildTiles(width, height, fullFrame || model.fullFrameOnly ? 1 : 2, 0.25)) {
    let input: CanvasImageSource = source
    if (tile.sw !== width || tile.sh !== height) {
      canvas.width = Math.round(tile.sw)
      canvas.height = Math.round(tile.sh)
      const context = canvas.getContext('2d')
      if (!context) continue
      context.drawImage(source, tile.sx, tile.sy, tile.sw, tile.sh, 0, 0, canvas.width, canvas.height)
      input = canvas
    }
    const found = await model.detect(input, 40, model.minScore, aerial ? AERIAL_CLASS_IDS : undefined)
    for (const p of found) {
      all.push({ ...p, bbox: [p.bbox[0] + tile.sx, p.bbox[1] + tile.sy, p.bbox[2], p.bbox[3]] })
    }
  }

  const merged = mergePredictions(all)
  const predictions = (aerial ? filterAerial(merged, width, height) : merged).filter((p) => VEHICLE_CLASSES.has(p.class))
  return { width, height, predictions }
}

/** Vehículos de un fotograma, en cajas normalizadas */
async function scanFrame(model: ScanModel, source: ScanSource, aerial: boolean): Promise<Roi[]> {
  const { width, height, predictions } = await detectPixels(model, source, aerial)
  if (!width || !height) return []
  const detections: Detection[] = predictions.map((p) => ({
    className: p.class,
    confidence: p.score,
    box: normalizeBox({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3] }, width, height),
  }))
  return filterDetections(detections).kept.map((d) => d.box)
}

export interface ScanOptions {
  /** Cuántos fotogramas revisar (una foto fija usa solo 1) */
  samples?: number
  /** Espera entre fotogramas de un video o cámara */
  intervalMs?: number
  onProgress?: (done: number, total: number, engine: string) => void
  signal?: AbortSignal
  /** Vista aérea: acepta las etiquetas que los modelos dan a un auto visto desde arriba */
  aerial?: boolean
}

export async function scanVehicles(source: ScanSource, options: ScanOptions = {}): Promise<{ frames: Roi[][]; engine: string }> {
  const model = await loadScanModel()
  const isStill = source instanceof HTMLImageElement
  const total = isStill ? 1 : (options.samples ?? 8)
  const interval = options.intervalMs ?? 1200

  const frames: Roi[][] = []
  for (let i = 0; i < total; i += 1) {
    if (options.signal?.aborted) break
    frames.push(await scanFrame(model, source, options.aerial ?? false))
    options.onProgress?.(i + 1, total, model.name)
    if (i < total - 1) await sleep(interval)
  }
  return { frames, engine: model.name }
}
