/**
 * Carga y ejecuta YOLO26 (ONNX) en el navegador con ONNX Runtime Web
 * (WebGPU si el equipo lo tiene; si no, WebAssembly).
 *
 * Los modelos están en public/models (yolo26m, yolo26s, yolo26n) y se exportan
 * con `docs/YOLO-EN-NAVEGADOR.md`. Se usa el más grande que exista. Los archivos
 * del motor (.wasm) se sirven desde /ort, igual que el resto de la página.
 */

import { YOLO_INPUT_SIZE, decodeYolo, letterboxMeta, rgbaToChw } from '../core/yolo'
import type { PixelPrediction } from '../core/stability'

/** Se prueba de mayor a menor precisión: el que exista en public/models se usa */
export const YOLO_MODEL_FILES = [
  { url: '/models/yolo26m.onnx', label: 'YOLO26m' },
  { url: '/models/yolo26s.onnx', label: 'YOLO26s' },
  { url: '/models/yolo26n.onnx', label: 'YOLO26n' },
] as const

export interface YoloDetector {
  name: string
  /** YOLO ve bien los vehículos en la imagen completa: no necesita recortes (que multiplican el tiempo) */
  /** Con GPU sobra velocidad para analizar también recortes; en CPU solo la imagen completa */
  fullFrameOnly: boolean
  /** Puntaje mínimo recomendado: YOLO COCO da puntajes bajos a autos vistos desde arriba */
  minScore: number
  detect(input: CanvasImageSource, maxBoxes?: number, minScore?: number, classIds?: ReadonlySet<number>): Promise<PixelPrediction[]>
}

function sourceSize(input: CanvasImageSource): { width: number; height: number } {
  if (input instanceof HTMLVideoElement) return { width: input.videoWidth, height: input.videoHeight }
  if (input instanceof HTMLImageElement) return { width: input.naturalWidth, height: input.naturalHeight }
  const sized = input as { width: number; height: number }
  return { width: sized.width, height: sized.height }
}

let cached: Promise<YoloDetector | null> | null = null

/** Intenta cargar YOLOv8; devuelve null si el modelo no está o el equipo no puede ejecutarlo. */
export function loadYolo(): Promise<YoloDetector | null> {
  cached ??= createWithFallback().catch((error) => {
    console.warn('YOLO no disponible:', error)
    cached = null
    return null
  })
  return cached
}

/** Prueba primero con la tarjeta gráfica; si falla al ejecutar, reintenta solo con CPU */
async function createWithFallback(): Promise<YoloDetector | null> {
  try {
    return await createDetector(['webgpu', 'wasm'])
  } catch (error) {
    console.warn('YOLO con GPU falló, se reintenta con CPU:', error)
    return createDetector(['wasm'])
  }
}

/** Versión de la caché de modelos: súbela si reemplazas un .onnx conservando su nombre */
const MODEL_CACHE = 'modelos-v26-1'

/** Los modelos pesan decenas de MB: se guardan en la caché del navegador para no bajarlos otra vez */
async function fetchCached(url: string): Promise<Response> {
  if (typeof caches === 'undefined') return fetch(url, { cache: 'force-cache' })
  try {
    const cache = await caches.open(MODEL_CACHE)
    const hit = await cache.match(url)
    if (hit) return hit
    const response = await fetch(url, { cache: 'force-cache' })
    if (response.ok) {
      const type = response.headers.get('content-type') ?? ''
      // Firebase Hosting devuelve index.html (200) para rutas inexistentes: eso no se guarda
      if (!type.includes('text/html')) await cache.put(url, response.clone()).catch(() => undefined)
    }
    return response
  } catch {
    return fetch(url, { cache: 'force-cache' })
  }
}

async function fetchModel(): Promise<{ buffer: ArrayBuffer; label: string } | null> {
  for (const file of YOLO_MODEL_FILES) {
    try {
      const response = await fetchCached(file.url)
      if (!response.ok) continue
      const buffer = await response.arrayBuffer()
      // Firebase Hosting devuelve index.html (200) para rutas inexistentes: se descarta
      // lo que sea demasiado chico o empiece como una página web.
      if (buffer.byteLength < 1_000_000 || new Uint8Array(buffer, 0, 1)[0] === 0x3c) continue
      return { buffer, label: file.label }
    } catch {
      // red caída o archivo ausente: se prueba el siguiente
    }
  }
  return null
}

async function localOrtAvailable(): Promise<boolean> {
  try {
    const response = await fetch('/ort/ort-wasm-simd-threaded.jsep.mjs', { method: 'HEAD', cache: 'force-cache' })
    const type = response.headers.get('content-type') ?? ''
    return response.ok && !type.includes('text/html')
  } catch {
    return false
  }
}

async function createDetector(providers: string[]): Promise<YoloDetector | null> {
  const model = await fetchModel()
  if (!model) return null
  const { buffer, label } = model

  const ort = await import('onnxruntime-web')
  // Motor propio (public/ort, misma versión que el paquete); si falta, el CDN con la versión exacta
  ort.env.wasm.wasmPaths = (await localOrtAvailable())
    ? '/ort/'
    : `https://cdn.jsdelivr.net/npm/onnxruntime-web@${ort.env.versions.web}/dist/`
  const session = await ort.InferenceSession.create(new Uint8Array(buffer), { executionProviders: providers, graphOptimizationLevel: 'all' })
  const inputName = session.inputNames[0]

  const square = document.createElement('canvas')
  square.width = YOLO_INPUT_SIZE
  square.height = YOLO_INPUT_SIZE
  const context = square.getContext('2d', { willReadFrequently: true })
  if (!context) return null

  const chw = new Float32Array(3 * YOLO_INPUT_SIZE * YOLO_INPUT_SIZE)
  const usingGpu = providers[0] === 'webgpu' && typeof navigator !== 'undefined' && 'gpu' in navigator

  const detector: YoloDetector = {
    name: `${label} (${usingGpu ? 'GPU' : 'CPU'})`,
    fullFrameOnly: !usingGpu,
    minScore: 0.2,
    async detect(input, maxBoxes = 50, minScore = 0.25, classIds) {
      const { width, height } = sourceSize(input)
      if (!width || !height) return []
      const meta = letterboxMeta(width, height)

      context.fillStyle = 'rgb(114,114,114)'
      context.fillRect(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE)
      context.drawImage(input, meta.padX, meta.padY, width * meta.scale, height * meta.scale)
      const pixels = context.getImageData(0, 0, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE).data

      const tensor = new ort.Tensor('float32', rgbaToChw(pixels, YOLO_INPUT_SIZE, chw), [1, 3, YOLO_INPUT_SIZE, YOLO_INPUT_SIZE])
      const results = await session.run({ [inputName]: tensor })
      const output = results[session.outputNames[0]]
      const [, channels, boxes] = output.dims as number[]
      if (!channels || !boxes || channels > boxes) {
        throw new Error(`Salida de YOLO inesperada (${output.dims.join('×')}). Se esperaba [1, 84, 8400].`)
      }
      return decodeYolo(output.data as Float32Array, channels - 4, boxes, meta, {
        confidence: minScore,
        ...(classIds ? { classIds } : {}),
      }).slice(
        0,
        maxBoxes,
      )
    },
  }

  // Pasada de calentamiento: la primera inferencia siempre es la más lenta
  const warm = document.createElement('canvas')
  warm.width = YOLO_INPUT_SIZE
  warm.height = YOLO_INPUT_SIZE
  await detector.detect(warm)
  return detector
}
