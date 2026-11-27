/**
 * Mapeo automático desde un video aéreo (dron), una cámara que gira o una foto
 * cenital, dentro del navegador: barre la escena, detecta los autos con el modo
 * aéreo, alinea los fotogramas entre sí (la cámara se mueve), arma un mosaico y
 * propone los cajones. Es el equivalente web de `vision/mosaic_map.py`.
 *
 * Cómo barre:
 * - video grabado (en bucle): recorre toda su duración, de la primera a la
 *   última imagen, que es justo cuando el video vuelve a empezar;
 * - cámara en vivo que gira (180°, 360°, patrulla): toma fotogramas mientras se
 *   mueve y se detiene cuando vuelve al primer encuadre (vuelta cerrada), cuando
 *   comprueba que es fija, o a los 90 s;
 * - foto: un solo fotograma.
 *
 * Limitaciones: la alineación es solo de traslación (no corrige giro ni zoom) y
 * el detector es el modelo ONNX del navegador. Es una propuesta que el
 * administrador revisa y confirma.
 */

import { buildAerialMaqueta, estimateLineGeometry, mergeVehicleHits, refineClusters, type FrameHit } from '../core/aerialMap'
import { gradientThumb, makePyramid, registerGlobal } from '../core/frameMotion'
import type { MaquetaData } from '../core/maquetaImport'
import { LOCATE_THUMB_W } from '../core/lotPlan'
import { SweepMonitor } from '../core/sweep'
import { detectPixels, loadScanModel, type ScanSource } from './vehicleScan'

export interface AerialScanOptions {
  /** Fotogramas que se toman de un video grabado (por omisión, según su duración) */
  samples?: number
  /** Mensaje de avance y, si se conoce, fracción completada (0–1) */
  onProgress?: (message: string, fraction?: number) => void
  signal?: AbortSignal
}

export type SweepMode = 'loop' | 'closed' | 'static' | 'timeout' | 'single'

export interface AerialScanResult {
  data: MaquetaData
  /** Mosaico como imagen (URL de objeto: quien la recibe debe liberarla) */
  mosaicUrl: string
  /** Mosaico comprimido (data URL) para guardarlo junto con la maqueta; null si no cupo */
  mosaicDataUrl: string | null
  engine: string
  framesUsed: number
  framesSampled: number
  /** Fotogramas en los que se detectaron autos */
  framesDetected: number
  vehicles: number
  /** La cámara se movió entre fotogramas: el plano no coincide con el encuadre de la cámara */
  moving: boolean
  frameWidth: number
  frameHeight: number
  /** Dirección de las rayas en grados (null si no se pudo medir) */
  angleDeg: number | null
  /** Cómo terminó el barrido */
  sweep: SweepMode
  warnings: string[]
}

const MAX_FRAME_WIDTH = 1280
const MAX_STORED_WIDTH = 1800
const MAX_STORED_CHARS = 680_000
const LIVE_INTERVAL_MS = 250
const LIVE_MAX_MS = 120_000
const LIVE_MAX_FRAMES = 70
/** Un video grabado se muestrea a ~10 fotogramas por segundo (entre 12 y 60): fotogramas casi iguales se alinean con precisión */
const FILE_FPS = 10
const MIN_FILE_FRAMES = 12
const MAX_FILE_FRAMES = 60
/** Miniatura con la que se alinean los fotogramas del barrido (precisión de subpíxel) */
const SCAN_THUMB_W = 320
/** Tiempo que se le da a la detección: si el equipo es lento se detecta en un fotograma de cada 2, 3… */
const DETECT_BUDGET_MS = 150_000

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms))

function checkAbort(signal?: AbortSignal) {
  if (signal?.aborted) throw new Error('Se canceló el mapeo.')
}

function seek(video: HTMLVideoElement, time: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => {
      video.removeEventListener('seeked', done)
      clearTimeout(timer)
      resolve()
    }
    const timer = setTimeout(done, 4000)
    video.addEventListener('seeked', done)
    video.currentTime = time
  })
}

function snapshot(source: CanvasImageSource, width: number, height: number): HTMLCanvasElement {
  const scale = Math.min(1, MAX_FRAME_WIDTH / width)
  const canvas = document.createElement('canvas')
  canvas.width = Math.round(width * scale)
  canvas.height = Math.round(height * scale)
  canvas.getContext('2d')!.drawImage(source, 0, 0, canvas.width, canvas.height)
  return canvas
}

function sizeOf(source: ScanSource): { width: number; height: number } {
  if (source instanceof HTMLVideoElement) return { width: source.videoWidth, height: source.videoHeight }
  if (source instanceof HTMLCanvasElement) return { width: source.width, height: source.height }
  return { width: source.naturalWidth, height: source.naturalHeight }
}

function thumbOf(frame: HTMLCanvasElement, width = LOCATE_THUMB_W) {
  const w = width
  const h = Math.max(8, Math.round((w * frame.height) / frame.width / 2) * 2)
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const context = canvas.getContext('2d', { willReadFrequently: true })!
  context.drawImage(frame, 0, 0, w, h)
  return { pyramid: makePyramid(gradientThumb(context.getImageData(0, 0, w, h).data, w, h)), factor: frame.width / w }
}

interface Captured {
  frames: HTMLCanvasElement[]
  mode: SweepMode
}

/** Video grabado: toda su duración, de la primera imagen a la última (= el punto donde se repite) */
async function captureFile(
  video: HTMLVideoElement,
  samples: number | undefined,
  say: NonNullable<AerialScanOptions['onProgress']>,
  signal?: AbortSignal,
): Promise<Captured> {
  const duration = video.duration
  const total = samples ?? Math.min(MAX_FILE_FRAMES, Math.max(MIN_FILE_FRAMES, Math.ceil(duration * FILE_FPS)))
  const wasPlaying = !video.paused
  const startTime = video.currentTime
  video.pause()
  const frames: HTMLCanvasElement[] = []
  try {
    for (let i = 0; i < total; i += 1) {
      checkAbort(signal)
      await seek(video, (duration * (i + 0.5)) / total)
      frames.push(snapshot(video, video.videoWidth, video.videoHeight))
      say(`Recorriendo el video completo: fotograma ${i + 1} de ${total}…`, 0.02 + (0.23 * (i + 1)) / total)
    }
  } finally {
    video.currentTime = startTime
    if (wasPlaying) void video.play().catch(() => undefined)
  }
  return { frames, mode: 'loop' }
}

/** Cámara en vivo: toma fotogramas mientras se mueve y para al cerrar la vuelta */
async function captureLive(
  source: HTMLVideoElement | HTMLImageElement,
  say: NonNullable<AerialScanOptions['onProgress']>,
  signal?: AbortSignal,
): Promise<Captured> {
  const monitor = new SweepMonitor()
  const frames: HTMLCanvasElement[] = []
  const startedAt = performance.now()
  let lastKept = { x: 0, y: 0 }
  let mode: SweepMode = 'timeout'
  for (;;) {
    checkAbort(signal)
    const { width, height } = sizeOf(source)
    if (!width || !height) {
      await sleep(LIVE_INTERVAL_MS)
      if (performance.now() - startedAt > 10_000) throw new Error('La cámara no está entregando imagen.')
      continue
    }
    const frame = snapshot(source, width, height)
    const thumb = thumbOf(frame)
    const status = monitor.push(thumb.pyramid)
    const moved = Math.hypot(status.offset.x - lastKept.x, status.offset.y - lastKept.y) / thumb.pyramid.fine.w
    if (frames.length === 0 || frames.length < 6 || moved >= 0.05) {
      frames.push(frame)
      lastKept = status.offset
    }
    const elapsed = performance.now() - startedAt
    const fraction = Math.min(0.95, Math.max(elapsed / LIVE_MAX_MS, status.travel))
    say(
      status.travel > 0.05
        ? `Barriendo con la cámara: ${frames.length} vistas, recorrido ${Math.round(status.travel * 100)} %…`
        : 'Mirando la escena con la cámara…',
      0.02 + 0.23 * fraction,
    )
    if (status.state === 'closed') {
      mode = 'closed'
      break
    }
    if (status.state === 'static') {
      mode = 'static'
      break
    }
    if (elapsed > LIVE_MAX_MS || frames.length >= LIVE_MAX_FRAMES) break
    await sleep(LIVE_INTERVAL_MS)
  }
  return { frames, mode }
}

async function capture(
  source: ScanSource,
  samples: number | undefined,
  say: NonNullable<AerialScanOptions['onProgress']>,
  signal?: AbortSignal,
): Promise<Captured> {
  if (source instanceof HTMLCanvasElement) return { frames: [source], mode: 'single' }
  if (source instanceof HTMLImageElement) {
    // Una foto fija: un solo fotograma; una cámara por URL (MJPEG o snapshots): se barre como una cámara en vivo
    return captureLive(source, say, signal)
  }
  const duration = Number.isFinite(source.duration) ? source.duration : 0
  if (duration > 0 && (samples === undefined || samples > 1)) return captureFile(source, samples, say, signal)
  if (duration > 0) return { frames: [snapshot(source, source.videoWidth, source.videoHeight)], mode: 'single' }
  return captureLive(source, say, signal)
}

/** Imagen del mosaico comprimida para guardarla con la maqueta (null si ni así cabe) */
function compressMosaic(mosaic: HTMLCanvasElement): string | null {
  const scale = Math.min(1, MAX_STORED_WIDTH / mosaic.width)
  const out = document.createElement('canvas')
  out.width = Math.max(8, Math.round(mosaic.width * scale))
  out.height = Math.max(8, Math.round(mosaic.height * scale))
  out.getContext('2d')!.drawImage(mosaic, 0, 0, out.width, out.height)
  for (const quality of [0.8, 0.7, 0.6, 0.5, 0.4]) {
    const url = out.toDataURL('image/jpeg', quality)
    if (url.length <= MAX_STORED_CHARS) return url
  }
  return null
}

export async function scanAerial(source: ScanSource, options: AerialScanOptions = {}): Promise<AerialScanResult> {
  const say = options.onProgress ?? (() => undefined)
  const signal = options.signal
  const warnings: string[] = []

  say('Cargando el modelo de detección…', 0)
  const model = await loadScanModel()

  say('Preparando el barrido…', 0.01)
  const { frames, mode } = await capture(source, options.samples, say, signal)
  if (frames.length === 0) throw new Error('No se pudo tomar ningún fotograma.')

  // 1. Detección (modo aéreo, con recortes en equipos con GPU). Si el equipo es lento, se detecta en un
  //    fotograma de cada 2, 3… para que el total no pase de unos minutos; la alineación usa todos.
  const detections: ({ box: [number, number, number, number]; conf: number }[] | null)[] = frames.map(() => null)
  let fullFrame = false
  let stride = 1
  let spent = 0
  let done = 0
  for (let i = 0; i < frames.length; i += stride) {
    checkAbort(signal)
    say(`Detectando autos en la vista ${i + 1} de ${frames.length} con ${model.name}…`, 0.27 + (0.48 * i) / frames.length)
    const started = performance.now()
    const { predictions } = await detectPixels(model, frames[i], true, fullFrame)
    spent += performance.now() - started
    done += 1
    detections[i] = predictions.map((p) => ({ box: [p.bbox[0], p.bbox[1], p.bbox[2], p.bbox[3]], conf: p.score }))
    if (done === 2) {
      let average = spent / done
      // Con GPU los recortes son baratos; si aun así tarda más de 2,5 s por imagen se pasa a la imagen completa
      if (!fullFrame && average > 2500) {
        fullFrame = true
        average /= 4
      }
      stride = Math.max(1, Math.min(4, Math.ceil((average * frames.length) / DETECT_BUDGET_MS)))
    }
    await sleep(0) // deja respirar a la pantalla (la barra de avance)
  }
  const detectedFrames = detections.filter(Boolean).length

  // 2. Alineación de todos los fotogramas: se comparan con los vecinos cercanos y el error se reparte
  //    (así no se acumula deriva y las rayas y los autos no se desdoblan en el mosaico)
  say('Preparando la alineación…', 0.76)
  const thumbs: ReturnType<typeof thumbOf>[] = []
  for (let i = 0; i < frames.length; i += 1) {
    checkAbort(signal)
    thumbs.push(thumbOf(frames[i], SCAN_THUMB_W))
    if (i % 4 === 3) await sleep(0)
  }
  const registration = await registerGlobal(
    thumbs.map((t) => t.pyramid),
    {
      yieldNow: () => sleep(0),
      onProgress: (n, total) => say(`Alineando las vistas (${n} de ${total - 1})…`, 0.78 + (0.1 * n) / total),
    },
  )
  checkAbort(signal)
  let used = registration.reliable.findIndex((ok) => !ok)
  if (used === -1) used = frames.length
  if (used < frames.length) {
    warnings.push(
      `Solo ${used} de ${frames.length} vistas se pudieron alinear (la cámara giró o se acercó demasiado); el resto se descartó.`,
    )
  }
  const offsets = registration.offsets.slice(0, used).map((o, i) => ({ x: o.x * thumbs[i].factor, y: o.y * thumbs[i].factor }))

  // 3. Plano común (mosaico)
  say('Armando el mosaico con todas las vistas…', 0.9)
  const minX = Math.min(...offsets.map((o) => o.x))
  const minY = Math.min(...offsets.map((o) => o.y))
  const placed = offsets.map((o) => ({ x: o.x - minX, y: o.y - minY }))
  const mosaicW = Math.ceil(Math.max(...placed.map((p, i) => p.x + frames[i].width)))
  const mosaicH = Math.ceil(Math.max(...placed.map((p, i) => p.y + frames[i].height)))
  const mosaic = document.createElement('canvas')
  mosaic.width = mosaicW
  mosaic.height = mosaicH
  const mctx = mosaic.getContext('2d', { willReadFrequently: true })!
  const cx = mosaicW / 2
  const cy = mosaicH / 2
  // el fotograma más cercano al centro queda arriba (menos distorsión en los bordes)
  placed
    .map((p, i) => ({ i, d: Math.hypot(p.x + frames[i].width / 2 - cx, p.y + frames[i].height / 2 - cy) }))
    .sort((a, b) => b.d - a.d)
    .forEach(({ i }) => mctx.drawImage(frames[i], Math.round(placed[i].x), Math.round(placed[i].y)))

  // 4. Autos en el plano común
  const hits: FrameHit[] = []
  let usedDetected = 0
  for (let i = 0; i < used; i += 1) {
    const found = detections[i]
    if (!found) continue
    usedDetected += 1
    const { width, height } = frames[i]
    for (const d of found) {
      const [x, y, w, h] = d.box
      const edge = x < 0.01 * width || y < 0.01 * height || x + w > 0.99 * width || y + h > 0.99 * height
      hits.push({ box: [x + placed[i].x, y + placed[i].y, w, h], conf: d.conf, edge })
    }
  }
  // Un auto real se ve en muchos fotogramas; el ruido (sombras, postes) en uno o dos
  const minHits = usedDetected >= 2 ? Math.max(2, Math.round(0.06 * usedDetected)) : 1
  const clusters = refineClusters(mergeVehicleHits(hits, minHits), minHits)
  if (clusters.length === 0) {
    throw new Error('No se detectó ningún vehículo. Prueba con un video donde se vean autos estacionados.')
  }

  // 5. Dirección y separación de las rayas (sobre una copia reducida del mosaico)
  say('Midiendo las rayas pintadas…', 0.95)
  const scale = Math.min(1, 800 / mosaicW)
  const small = document.createElement('canvas')
  small.width = Math.max(8, Math.round(mosaicW * scale))
  small.height = Math.max(8, Math.round(mosaicH * scale))
  const sctx = small.getContext('2d', { willReadFrequently: true })!
  sctx.drawImage(mosaic, 0, 0, small.width, small.height)
  const shorts = clusters.map((k) => Math.min(k.box[2], k.box[3])).sort((a, b) => a - b)
  const geometry = estimateLineGeometry(
    sctx.getImageData(0, 0, small.width, small.height).data,
    small.width,
    small.height,
    clusters.map((k) => k.box),
    scale,
    shorts[Math.floor(shorts.length / 2)],
  )
  if (!geometry) warnings.push('No se pudieron medir las rayas pintadas: la propuesta se basa solo en la posición de los autos.')

  const built = buildAerialMaqueta(clusters, { w: mosaicW, h: mosaicH }, geometry)
  if (!built) throw new Error('No se pudo proponer ningún cajón.')

  // 6. Mosaico como imagen
  const blob: Blob = await new Promise((resolve, reject) =>
    mosaic.toBlob((b) => (b ? resolve(b) : reject(new Error('No se pudo generar la imagen del mosaico.'))), 'image/jpeg', 0.85),
  )
  const mosaicDataUrl = compressMosaic(mosaic)
  if (!mosaicDataUrl) warnings.push('El mosaico es demasiado grande para guardarlo: la maqueta se guardará sin la foto.')
  say('Listo.', 1)

  return {
    data: { w: built.w, h: built.h, stalls: built.stalls, cars: built.cars, lines: built.lines },
    mosaicUrl: URL.createObjectURL(blob),
    mosaicDataUrl,
    engine: model.name,
    framesUsed: used,
    framesSampled: frames.length,
    framesDetected: detectedFrames,
    vehicles: clusters.length,
    moving: mosaicW > frames[0].width * 1.1 || mosaicH > frames[0].height * 1.1,
    frameWidth: frames[0].width,
    frameHeight: frames[0].height,
    angleDeg: geometry ? Math.round(((geometry.theta * 180) / Math.PI) * 10) / 10 : null,
    sweep: mode,
    warnings,
  }
}
