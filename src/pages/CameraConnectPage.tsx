import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { Loader2, MapPin, ScanEye, Video, VideoOff, Wifi } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { LanDiscovery } from '../components/cameras/LanDiscovery'
import { Tabs } from '../components/ui/Tabs'
import { LocalCameraForm } from '../components/cameras/LocalCameraForm'
import { parseLaneParam } from '../core/safeLinks'
import { cameraUrlOf, isAgentUrl } from '../services/agent.service'
import { LoadingState } from '../components/ui/EmptyState'
import { BROWSER_MODEL_KEY, getModel } from '../core/models'
import { VEHICLE_CLASSES, normalizeBox } from '../core/vision'
import { isStillUrl, maskCredentials, stripCredentials } from '../core/cameraUrls'
import { useGeolocation } from '../hooks/useGeolocation'
import { useLaneSpaces, useSettings } from '../hooks/useLiveData'
import { camerasService } from '../services/cameras.service'
import { lanesService, resetLaneStabilizer } from '../services/lanes.service'
import { loadYolo } from '../services/yoloModel'
import { scanVehicles } from '../services/vehicleScan'
import { scanAerial } from '../services/aerialScan'
import { assignStalls } from '../core/maquetaImport'
import { LotMapPanel, type LotEvent } from '../components/vision/LotMapPanel'
import {
  liveToPlan,
  planBoxToCanvas,
  stallSpaceMap,
  touchesEdge,
  visibleStallIds,
  type LotPlan,
  type Offset,
  type PixelBox,
} from '../core/lotPlan'
import { ParkingTracker, diffStatuses, type Track } from '../core/parkingTracker'
import { MISPLACED_LABELS, type MisplacedFinding } from '../core/vision'
import { PlanLocalizer, type Placement } from '../services/planLocalizer'
import { lotPlanService, type LotPlanBundle } from '../services/lotPlan.service'
import { misplacedService } from '../services/misplaced.service'
import { useToast } from '../contexts/ToastContext'
import { autoMapSpaces, stableVehicles } from '../core/autoMap'
import { FrameGuard, buildTiles, filterDetections, isImplausibleCount, mergePredictions } from '../core/stability'
import type { Detection, Lane } from '../types'
import { formatDistance, getDistanceKm } from '../utils/cn'
import { OVERLAY } from '../config/palette'

// Primera espera (ms) antes de empezar a detectar; luego el bucle va casi seguido (ver loopDelayMs).
const DETECTION_INTERVAL_MS = 60

/** Pausa entre detecciones: corta para que las cajas sigan al video, proporcional a lo que tarda el equipo */
function loopDelayMs(inferenceMs: number): number {
  if (!Number.isFinite(inferenceMs) || inferenceMs <= 0) return 80
  return Math.min(1000, Math.max(40, Math.round(inferenceMs * 0.2)))
}
// Cada cuánto (ms) escribimos el resultado en la base de datos.
const SYNC_INTERVAL_MS = 3000

/** 'video' = video de prueba subido; 'url' = cámara IP por HTTP/MJPEG (o el asistente local) */
type ConnectionMode = 'idle' | 'video' | 'url'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CocoSsdModel = any

interface Prediction {
  class: string
  score: number
  bbox: [number, number, number, number]
}

/**
 * Detección desde el navegador con YOLO26 (ONNX Runtime Web), como alternativa
 * al script de Python. Usa el mismo mapeo por espacio que vision/detect.py.
 */
export function CameraConnectPage() {
  const geo = useGeolocation(true)
  const settings = useSettings()
  const [searchParams] = useSearchParams()
  const laneFromLink = useMemo(() => parseLaneParam(searchParams.toString()), [searchParams])

  const [lanes, setLanes] = useState<Lane[]>([])
  const [loadingLanes, setLoadingLanes] = useState(true)
  const [method, setMethod] = useState('url')
  const [selectedLaneId, setSelectedLaneId] = useState<string>('')

  const [mode, setMode] = useState<ConnectionMode>('idle')
  const [streamUrl, setStreamUrl] = useState('')
  const [connectError, setConnectError] = useState('')
  const [qualityIssue, setQualityIssue] = useState('')
  const [engine, setEngine] = useState('')
  const [autoMap, setAutoMap] = useState<{ busy: boolean; message: string }>({ busy: false, message: '' })
  const { toast } = useToast()
  /** Maqueta guardada del carril (propuesta o confirmada) */
  const [lotBundle, setLotBundle] = useState<LotPlanBundle | null>(null)
  const [planLoaded, setPlanLoaded] = useState(false)
  const [mapProgress, setMapProgress] = useState<{ pct: number; message: string } | null>(null)
  const [events, setEvents] = useState<LotEvent[]>([])
  const [placement, setPlacement] = useState<{ offset: Offset } | null>(null)
  const [liveCars, setLiveCars] = useState<PixelBox[] | null>(null)
  const [confirming, setConfirming] = useState(false)
  const [analysis, setAnalysis] = useState<{ frames: number; objects: number; ms: number } | null>(null)
  const [loadingModel, setLoadingModel] = useState(false)
  const [vehicleCount, setVehicleCount] = useState<number | null>(null)
  const [syncing, setSyncing] = useState(false)
  // El usuario pausó la sincronización a mano: no se reinicia sola hasta que desconecte
  const [syncPaused, setSyncPaused] = useState(false)
  const [lastResult, setLastResult] = useState<{ occupied: number; available: number; unknown: number; total: number; perSpace: boolean; misplaced: number } | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const modelRef = useRef<CocoSsdModel | null>(null)
  const detectionTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const uiTickRef = useRef(0)
  const startingSyncRef = useRef(false)
  const latestDetections = useRef<Detection[]>([])
  const cameraIdRef = useRef<string | null>(null)
  const framesRef = useRef(0)
  const lastInferenceMs = useRef(0)
  const busyRef = useRef(false)
  const offscreenRef = useRef<HTMLCanvasElement | null>(null)
  const failuresRef = useRef(0)
  const guardRef = useRef(new FrameGuard())
  const thumbRef = useRef<HTMLCanvasElement | null>(null)
  const loopActiveRef = useRef(false)
  const fileUrlRef = useRef<string | null>(null)
  /** Nombre del video de prueba (se registra como cámara de tipo «archivo») */
  const fileNameRef = useRef('')
  const tileCanvasRef = useRef<HTMLCanvasElement | null>(null)
  const localizerRef = useRef<PlanLocalizer | null>(null)
  const trackerRef = useRef(new ParkingTracker())
  const visibleRef = useRef<ReadonlySet<string> | null>(null)
  const mapAbortRef = useRef<AbortController | null>(null)
  const mappingRef = useRef(false)
  const autoMappedRef = useRef(false)
  const prevStatusRef = useRef<Record<string, string>>({})
  const eventIdRef = useRef(1)

  const spaces = useLaneSpaces(selectedLaneId || undefined)
  const mappedSpaces = spaces.filter((space) => space.roi)
  const selectedLaneForLive = lanes.find((lane) => lane.id === selectedLaneId)

  // Los bucles de detección y el sincronizador se crean una sola vez y viven mucho:
  // leen siempre lo último desde aquí en vez de quedarse con valores viejos.
  const live = useRef({ spaces, mappedSpaces, lotBundle, settings, selectedLane: selectedLaneForLive, mode, streamUrl, fileName: fileNameRef.current })
  live.current = { spaces, mappedSpaces, lotBundle, settings, selectedLane: selectedLaneForLive, mode, streamUrl, fileName: fileNameRef.current }

  useEffect(() => {
    lanesService
      .getAll()
      .then((data) => {
        setLanes(data)
        const wanted = laneFromLink && data.some((l) => l.id === laneFromLink) ? laneFromLink : null
        if (data.length > 0) setSelectedLaneId((current) => current || wanted || data[0].id)
      })
      .finally(() => setLoadingLanes(false))
  }, [])

  const sortedLanes = useMemo(() => {
    if (!geo.latitude || !geo.longitude) return lanes
    return [...lanes].sort(
      (a, b) =>
        getDistanceKm(geo.latitude!, geo.longitude!, a.latitude, a.longitude) -
        getDistanceKm(geo.latitude!, geo.longitude!, b.latitude, b.longitude),
    )
  }, [lanes, geo.latitude, geo.longitude])

  const selectedLane = lanes.find((lane) => lane.id === selectedLaneId)

  // Precarga del modelo: así ya está listo cuando se conecta la cámara o el video
  useEffect(() => {
    const timer = window.setTimeout(() => void loadYolo().catch(() => null), 300)
    return () => window.clearTimeout(timer)
  }, [])

  // Maqueta guardada del carril elegido
  useEffect(() => {
    let cancelled = false
    setPlanLoaded(false)
    setLotBundle(null)
    setEvents([])
    prevStatusRef.current = {}
    trackerRef.current.reset()
    if (!selectedLaneId) return
    lotPlanService
      .get(selectedLaneId)
      .then((bundle) => {
        if (!cancelled) setLotBundle(bundle)
      })
      .catch((error) => console.warn('No se pudo leer la maqueta guardada:', error))
      .finally(() => {
        if (!cancelled) setPlanLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [selectedLaneId])

  // Con la maqueta confirmada, cada fotograma se ubica dentro del plano
  const confirmedPlan = lotBundle?.plan.status === 'confirmed' ? lotBundle : null
  useEffect(() => {
    localizerRef.current = null
    trackerRef.current.reset()
    if (!confirmedPlan?.imageUrl) return
    let cancelled = false
    PlanLocalizer.create(confirmedPlan.plan, confirmedPlan.imageUrl)
      .then((localizer) => {
        if (!cancelled) localizerRef.current = localizer
      })
      .catch((error) => console.warn('No se pudo preparar la ubicación en el plano:', error))
    return () => {
      cancelled = true
      localizerRef.current = null
    }
  }, [confirmedPlan?.plan.updatedAt, confirmedPlan?.plan.laneId, confirmedPlan?.imageUrl])

  function pushEvent(kind: LotEvent['kind'], text: string) {
    const id = eventIdRef.current++
    setEvents((previous) => [{ id, at: Date.now(), kind, text }, ...previous].slice(0, 30))
  }

  // Eventos: espacios que se ocupan o se liberan mientras el sistema vigila
  useEffect(() => {
    const changes = diffStatuses(prevStatusRef.current, spaces)
    prevStatusRef.current = Object.fromEntries(spaces.map((space) => [space.id, space.status]))
    if (!syncing) return
    for (const change of changes) {
      pushEvent(change.to === 'occupied' ? 'occupied' : 'available', `Espacio ${change.label}: ${change.to === 'occupied' ? 'ocupado' : 'liberado'}`)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [spaces])

  function distanceTo(lane: Lane): number | null {
    if (!geo.latitude || !geo.longitude) return null
    return getDistanceKm(geo.latitude, geo.longitude, lane.latitude, lane.longitude)
  }

  async function ensureModelLoaded() {
    if (modelRef.current) return modelRef.current
    setLoadingModel(true)
    try {
      const yolo = await loadYolo()
      if (!yolo) throw new Error('No se pudo cargar el modelo YOLO26 (faltan los archivos de public/models).')
      modelRef.current = yolo
      setEngine(yolo.name)
      return yolo
    } finally {
      setLoadingModel(false)
    }
  }

  function stopDetectionLoops() {
    loopActiveRef.current = false
    if (selectedLaneId) resetLaneStabilizer(selectedLaneId)
    if (detectionTimerRef.current) clearTimeout(detectionTimerRef.current)
    if (syncTimerRef.current) clearInterval(syncTimerRef.current)
    detectionTimerRef.current = null
    syncTimerRef.current = null
  }

  /** Dibuja las cajas detectadas y los cajones (los del plano si hay maqueta confirmada) */
  function draw(predictions: Prediction[], sourceWidth: number, sourceHeight: number, placed: Placement | null) {
    const canvas = canvasRef.current
    if (!canvas) return
    // El lienzo no pasa de 1280 px de ancho: repintar uno de 4K en cada cuadro es lo que hacía lento el video
    const k = Math.min(1, 1280 / sourceWidth)
    const cw = Math.round(sourceWidth * k)
    const ch = Math.round(sourceHeight * k)
    if (canvas.width !== cw) canvas.width = cw
    if (canvas.height !== ch) canvas.height = ch
    const ctx = canvas.getContext('2d')
    if (!ctx) return
    const u = 1 / k // 1 «píxel de pantalla» medido en píxeles del video
    ctx.setTransform(k, 0, 0, k, 0, 0)
    ctx.clearRect(0, 0, sourceWidth, sourceHeight)

    const { lotBundle: bundle, mappedSpaces: mapped, spaces: laneSpaces } = live.current
    const plan = bundle?.plan.status === 'confirmed' ? bundle.plan : null

    ctx.lineWidth = 2 * u
    ctx.font = `${14 * u}px sans-serif`
    if (plan) {
      // Cajones del plano vistos desde la cámara, con el estado actual de cada espacio
      if (placed) {
        const byStall = stallSpaceMap(plan.stalls, laneSpaces)
        const statusById = new Map(laneSpaces.map((space) => [space.id, space.status]))
        const s = sourceWidth / plan.frameW
        for (const stall of plan.stalls) {
          const status = statusById.get(byStall[stall.id] ?? '')
          const color = status === 'occupied' ? OVERLAY.occupied : status === 'available' ? OVERLAY.free : OVERLAY.other
          ctx.beginPath()
          stall.poly.forEach(([px, py], i) => {
            const x = (px - placed.offset.x) * s
            const y = (py - placed.offset.y) * s
            if (i === 0) ctx.moveTo(x, y)
            else ctx.lineTo(x, y)
          })
          ctx.closePath()
          ctx.globalAlpha = 0.22
          ctx.fillStyle = color
          ctx.fill()
          ctx.globalAlpha = 1
          ctx.strokeStyle = color
          ctx.stroke()
        }
      }
    } else {
      // Mapeo clásico (cámara fija): regiones en coordenadas del fotograma
      for (const space of mapped) {
        const roi = space.roi!
        const occupied = space.status === 'occupied'
        const color = occupied ? OVERLAY.occupied : OVERLAY.free
        ctx.strokeStyle = color
        ctx.strokeRect(roi.x * sourceWidth, roi.y * sourceHeight, roi.w * sourceWidth, roi.h * sourceHeight)
        // El estado también va escrito: el color solo no basta (daltonismo)
        const tag = `${space.label} · ${occupied ? 'Ocupado' : 'Libre'}`
        const tagWidth = ctx.measureText(tag).width
        const tx = roi.x * sourceWidth
        const ty = roi.y * sourceHeight
        ctx.fillStyle = color
        ctx.fillRect(tx, ty, tagWidth + 10 * u, 20 * u)
        ctx.fillStyle = OVERLAY.text
        ctx.fillText(tag, tx + 5 * u, ty + 15 * u)
      }
    }

    // Vehículos detectados
    ctx.lineWidth = 3 * u
    ctx.font = `${16 * u}px sans-serif`
    for (const prediction of predictions) {
      const isVehicle = VEHICLE_CLASSES.has(prediction.class)
      ctx.strokeStyle = isVehicle ? OVERLAY.vehicle : OVERLAY.other
      ctx.fillStyle = isVehicle ? OVERLAY.vehicle : OVERLAY.other
      const [x, y, w, h] = prediction.bbox
      ctx.strokeRect(x, y, w, h)
      const label = `${prediction.class} ${Math.round(prediction.score * 100)}%`
      const textWidth = ctx.measureText(label).width
      const top = y > 20 * u ? y - 20 * u : y
      ctx.fillRect(x, top, textWidth + 8 * u, 20 * u)
      // Texto oscuro sobre la etiqueta clara (antes quedaba del mismo color y no se leía)
      ctx.fillStyle = OVERLAY.text
      ctx.fillText(label, x + 4 * u, y > 20 * u ? y - 5 * u : y + 15 * u)
    }
  }

  /** Recorte del vehículo (con algo de entorno) como evidencia del reporte */
  function captureEvidence(box: PixelBox | null): string | undefined {
    try {
      const source = live.current.mode === 'url' ? imgRef.current : videoRef.current
      if (!source || !box) return undefined
      const width = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth
      const height = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight
      if (!width || !height) return undefined
      const padX = box[2] * 0.6
      const padY = box[3] * 0.6
      const sx = Math.max(0, box[0] - padX)
      const sy = Math.max(0, box[1] - padY)
      const sw = Math.min(width - sx, box[2] + padX * 2)
      const sh = Math.min(height - sy, box[3] + padY * 2)
      const scale = Math.min(1, 520 / sw)
      const out = document.createElement('canvas')
      out.width = Math.max(1, Math.round(sw * scale))
      out.height = Math.max(1, Math.round(sh * scale))
      const context = out.getContext('2d')
      if (!context) return undefined
      context.drawImage(source, sx, sy, sw, sh, 0, 0, out.width, out.height)
      context.strokeStyle = OVERLAY.occupied
      context.lineWidth = 2
      context.strokeRect((box[0] - sx) * scale, (box[1] - sy) * scale, box[2] * scale, box[3] * scale)
      return out.toDataURL('image/jpeg', 0.72)
    } catch {
      return undefined
    }
  }

  /** Reporta un auto que lleva minutos quieto y mal puesto (una sola vez por auto) */
  async function reportMisplaced(track: Track, finding: MisplacedFinding) {
    const { selectedLane: lane, mappedSpaces: mapped } = live.current
    const cameraId = cameraIdRef.current
    if (!lane || !cameraId) return
    const minutes = Math.max(0.5, Math.round((track.stationaryMs / 60_000) * 10) / 10)
    const label = mapped.find((space) => space.id === finding.spaceId)?.label ?? '—'
    const imageUrl = captureEvidence((track.payload as PixelBox | null) ?? null)
    try {
      await misplacedService.reportFindings({
        laneId: lane.id,
        laneName: lane.name,
        cameraId,
        findings: [finding],
        spaceLabels: Object.fromEntries(mapped.map((space) => [space.id, space.label])),
        evidence: { [finding.spaceId]: { imageUrl, stationaryMinutes: minutes } },
      })
      pushEvent('misplaced', `Posible mal estacionado cerca del espacio ${label}: ${MISPLACED_LABELS[finding.type]} (quieto ${minutes} min).`)
    } catch (error) {
      console.warn('No se pudo registrar el reporte:', error)
    }
  }

  /** Revisa los autos quietos el tiempo pedido; solo con el mapa confirmado y sincronizando */
  function checkMisplaced() {
    const { mappedSpaces: mapped, settings: current, lotBundle: bundle } = live.current
    if (!syncTimerRef.current || !cameraIdRef.current) return
    if (bundle && bundle.plan.status !== 'confirmed') return
    if (mapped.length === 0 || mapped.some((space) => space.mappingStatus !== 'confirmed')) return
    const dwellMs = Math.max(0.5, current.misplacedDwellMinutes ?? 3) * 60_000
    const found = trackerRef.current.collectMisplaced(
      mapped.map((space) => ({ spaceId: space.id, roi: space.roi! })),
      dwellMs,
      {
        confidenceThreshold: current.confidenceThreshold,
        overlapThreshold: current.overlapThreshold,
        angleToleranceDeg: current.angleToleranceDeg,
      },
    )
    for (const { track, finding } of found) void reportMisplaced(track, finding)
  }

  function handlePredictions(predictions: Prediction[], width: number, height: number, placed: Placement | null) {
    const { lotBundle: bundle, mappedSpaces: mapped, spaces: laneSpaces } = live.current
    const plan: LotPlan | null = bundle?.plan.status === 'confirmed' ? bundle.plan : null
    draw(predictions, width, height, placed)
    // Las cajas se dibujan en cada ciclo, pero la pantalla (React) se refresca como mucho 4 veces por segundo:
    // re-renderizar toda la página en cada fotograma era la causa principal del lag
    const nowMs = performance.now()
    const uiDue = nowMs - uiTickRef.current >= 250
    if (uiDue) {
      uiTickRef.current = nowMs
      setAnalysis({ frames: framesRef.current + 1, objects: predictions.length, ms: Math.round(lastInferenceMs.current) })
    }

    // Con maqueta confirmada hace falta saber dónde está la cámara en el plano
    if (plan && (!localizerRef.current || !placed)) {
      visibleRef.current = new Set()
      setPlacement(null)
      return
    }

    const vehicles = predictions.filter((p) => VEHICLE_CLASSES.has(p.class))
    const pixelBoxes = new Map<Detection, PixelBox>()
    const edges = new Map<Detection, boolean>()
    let detections: Detection[]
    if (plan && placed) {
      detections = vehicles.map((p) => {
        const detection: Detection = {
          className: p.class,
          confidence: p.score,
          box: planBoxToCanvas(liveToPlan(p.bbox, width, plan, placed.offset), plan),
        }
        pixelBoxes.set(detection, p.bbox)
        edges.set(detection, touchesEdge(p.bbox, width, height))
        return detection
      })
      visibleRef.current = visibleStallIds(plan.stalls, plan, placed.offset)
      if (uiDue) {
        setPlacement({ offset: placed.offset })
        setLiveCars(vehicles.map((p) => liveToPlan(p.bbox, width, plan, placed.offset)))
      }
    } else {
      detections = vehicles.map((p) => {
        const detection: Detection = {
          className: p.class,
          confidence: p.score,
          box: normalizeBox({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3] }, width, height),
        }
        pixelBoxes.set(detection, p.bbox)
        edges.set(detection, touchesEdge(p.bbox, width, height))
        return detection
      })
      visibleRef.current = null
    }

    const { kept } = filterDetections(detections)
    // Más vehículos que cajones posibles = lectura dudosa: se conserva la anterior
    if (isImplausibleCount(kept.length, mapped.length || laneSpaces.length)) return
    latestDetections.current = kept
    setVehicleCount(kept.length)
    framesRef.current += 1

    // Seguimiento en el tiempo: base del aviso de «mal estacionado»
    let observed: (box: { x: number; y: number; w: number; h: number }) => boolean = () => true
    if (plan && placed) {
      const view = planBoxToCanvas([placed.offset.x, placed.offset.y, plan.frameW, plan.frameH], plan)
      observed = (box) => {
        const cx = box.x + box.w / 2
        const cy = box.y + box.h / 2
        return cx > view.x && cx < view.x + view.w && cy > view.y && cy < view.y + view.h
      }
    }
    trackerRef.current.update(
      Date.now(),
      kept.map((detection) => ({
        box: detection.box,
        confidence: detection.confidence,
        edge: edges.get(detection) ?? false,
        payload: pixelBoxes.get(detection) ?? null,
      })),
      observed,
    )
    checkMisplaced()
  }

  /**
   * Analiza la imagen completa y además recortes ampliados, y une los resultados.
   * Con un solo paso, los autos vistos desde arriba o lejos quedan demasiado pequeños
   * y el modelo los ignora.
   */
  async function detectTiled(
    model: CocoSsdModel,
    source: CanvasImageSource,
    width: number,
    height: number,
  ): Promise<Prediction[]> {
    const tileCanvas = (tileCanvasRef.current ??= document.createElement('canvas'))
    const all: Prediction[] = []
    // En vivo: una sola pasada sobre la imagen completa (con recortes eran 5 inferencias por ciclo y las cajas iban atrasadas).
    // Los recortes se usan solo al armar el mapa (scanAerial).
    for (const tile of buildTiles(width, height, 1, 0.25)) {
      let input: CanvasImageSource = source
      if (tile.sw !== width || tile.sh !== height) {
        tileCanvas.width = Math.round(tile.sw)
        tileCanvas.height = Math.round(tile.sh)
        const context = tileCanvas.getContext('2d')
        if (!context) continue
        context.drawImage(source, tile.sx, tile.sy, tile.sw, tile.sh, 0, 0, tileCanvas.width, tileCanvas.height)
        input = tileCanvas
      }
      const found = (await model.detect(input, 40, (model as { minScore?: number }).minScore ?? 0.3)) as Prediction[]
      for (const p of found) {
        all.push({ ...p, bbox: [p.bbox[0] + tile.sx, p.bbox[1] + tile.sy, p.bbox[2], p.bbox[3]] })
      }
    }
    return mergePredictions(all) as Prediction[]
  }

  /** ¿La imagen se puede interpretar? (no oscura, no quemada, no congelada) */
  function frameIsUsable(source: CanvasImageSource): boolean {
    try {
      const thumb = (thumbRef.current ??= document.createElement('canvas'))
      thumb.width = 32
      thumb.height = 18
      const context = thumb.getContext('2d', { willReadFrequently: true })
      if (!context) return true
      context.drawImage(source, 0, 0, 32, 18)
      const verdict = guardRef.current.check(context.getImageData(0, 0, 32, 18).data)
      setQualityIssue(verdict.ok ? '' : verdict.reason)
      return verdict.ok
    } catch {
      return true // sin acceso a los píxeles (otro origen): no se puede juzgar
    }
  }

  /** Bucle que se adapta a la velocidad del equipo (en vez de un intervalo fijo) */
  function startDetectionLoop(runOnce: () => Promise<void>) {
    loopActiveRef.current = true
    const tick = async () => {
      if (!loopActiveRef.current) return
      await runOnce()
      if (!loopActiveRef.current) return
      detectionTimerRef.current = setTimeout(() => void tick(), loopDelayMs(lastInferenceMs.current))
    }
    detectionTimerRef.current = setTimeout(() => void tick(), DETECTION_INTERVAL_MS)
  }

  /**
   * Ejecuta una detección protegida: no se acumulan inferencias si el equipo va lento,
   * se pausa con la pestaña oculta y los errores no tumban el bucle.
   */
  async function guardedDetect(task: () => Promise<void>) {
    if (busyRef.current || mappingRef.current || document.hidden) return
    busyRef.current = true
    try {
      await task()
      failuresRef.current = 0
    } catch (error) {
      failuresRef.current += 1
      if (failuresRef.current === 3) {
        console.error('La detección falló repetidamente:', error)
        setConnectError(
          'No se pudo analizar la imagen. Si es una cámara por URL, puede que el servidor no permita leer sus imágenes: usa el asistente de cámaras o el proxy de desarrollo.',
        )
      }
    } finally {
      busyRef.current = false
    }
  }

  function runDetectionOnVideo(model: CocoSsdModel) {
    return guardedDetect(async () => {
      const video = videoRef.current
      if (!video || video.readyState < 2) return
      if (!frameIsUsable(video)) return
      const started = performance.now()
      const predictions = (await detectTiled(model, video, video.videoWidth, video.videoHeight)) as Prediction[]
      lastInferenceMs.current = performance.now() - started
      const placed = localizerRef.current ? localizerRef.current.locate(video) : null
      handlePredictions(predictions, video.videoWidth, video.videoHeight, placed)
    })
  }

  function runDetectionOnImage(model: CocoSsdModel) {
    return guardedDetect(async () => {
      const img = imgRef.current
      if (!img || !img.complete || img.naturalWidth === 0) return
      // Un solo lienzo reutilizado: crear uno nuevo cada ciclo llena la memoria
      const offscreen = (offscreenRef.current ??= document.createElement('canvas'))
      if (offscreen.width !== img.naturalWidth) offscreen.width = img.naturalWidth
      if (offscreen.height !== img.naturalHeight) offscreen.height = img.naturalHeight
      const context = offscreen.getContext('2d')
      if (!context) return
      context.drawImage(img, 0, 0)
      if (!frameIsUsable(offscreen)) return
      const started = performance.now()
      const predictions = (await detectTiled(model, offscreen, offscreen.width, offscreen.height)) as Prediction[]
      lastInferenceMs.current = performance.now() - started
      const placed = localizerRef.current ? localizerRef.current.locate(offscreen) : null
      handlePredictions(predictions, img.naturalWidth, img.naturalHeight, placed)
    })
  }

  // En desarrollo la imagen pasa por el proxy local (evita el bloqueo CORS al leer los píxeles);
  // las fotos fijas (.jpg) se vuelven a pedir cada pocos segundos para que parezcan video.
  const imgErrors = useRef(0)
  const [retryKey, setRetryKey] = useState(0)
  const [snapshotTick, setSnapshotTick] = useState(0)
  const isStill = isStillUrl(streamUrl)
  useEffect(() => {
    if (mode !== 'url' || !isStill) return
    const timer = setInterval(() => setSnapshotTick((n) => n + 1), 2000)
    return () => clearInterval(timer)
  }, [mode, isStill])
  const remote = /^https?:\/\//i.test(streamUrl.trim())
  const fresh = isStill ? `${streamUrl}${streamUrl.includes('?') ? '&' : '?'}_t=${snapshotTick}` : streamUrl
  const viaAgent = isAgentUrl(streamUrl)
  const withRetry = retryKey > 0 ? `${fresh}${fresh.includes('?') ? '&' : '?'}_r=${retryKey}` : fresh
  // En desarrollo, las cámaras externas pasan por el proxy de Vite; las del asistente ya traen CORS
  const proxiedSrc = remote && import.meta.env.DEV && !viaAgent ? `/camera-proxy?url=${encodeURIComponent(withRetry)}` : withRetry

  async function connectByUrl(overrideUrl?: string) {
    const url = (overrideUrl ?? streamUrl).trim()
    if (!url) {
      setConnectError('Ingresa la URL de la cámara.')
      return
    }
    setConnectError('')
    setStreamUrl(url)
    imgErrors.current = 0
    setRetryKey(0)
    setMode('url')
    try {
      const model = await ensureModelLoaded()
      startDetectionLoop(() => runDetectionOnImage(model))
    } catch {
      setMode('idle')
      setConnectError(
        'No se pudo descargar el modelo de detección (se necesita internet la primera vez). Revisa tu conexión e inténtalo otra vez.',
      )
    }
  }

  /** Prueba sin cámara: analiza un video grabado (útil para demostrar el sistema). */
  async function startVideoFile(file: File | undefined) {
    if (!file) return
    setConnectError('')
    if (!file.type.startsWith('video/')) {
      setConnectError('Ese archivo no es un video. Usa un .mp4, .webm o .mov.')
      return
    }
    if (file.size > 300 * 1024 * 1024) {
      setConnectError('El video pesa más de 300 MB. Usa uno más corto para la prueba.')
      return
    }
    const video = videoRef.current
    if (!video) return
    try {
      fileNameRef.current = file.name
      setMode('video')
      // El video empieza a verse enseguida; el modelo (decenas de MB) se carga mientras tanto
      if (fileUrlRef.current) URL.revokeObjectURL(fileUrlRef.current)
      fileUrlRef.current = URL.createObjectURL(file)
      video.srcObject = null
      video.preload = 'auto'
      video.src = fileUrlRef.current
      video.loop = true
      video.muted = true
      await video.play()
      const model = await ensureModelLoaded()
      startDetectionLoop(() => runDetectionOnVideo(model))
    } catch {
      setMode('idle')
      setConnectError('No se pudo abrir el video. Prueba con otro archivo o formato (.mp4 suele funcionar mejor).')
    }
  }

  function disconnect() {
    stopDetectionLoops()
    if (fileUrlRef.current) {
      URL.revokeObjectURL(fileUrlRef.current)
      fileUrlRef.current = null
      if (videoRef.current) videoRef.current.removeAttribute('src')
    }
    if (cameraIdRef.current) {
      void camerasService.setStatus(cameraIdRef.current, 'offline', 'Detección del navegador detenida')
      cameraIdRef.current = null
    }
    mapAbortRef.current?.abort()
    autoMappedRef.current = false
    localizerRef.current?.reset()
    trackerRef.current.reset()
    visibleRef.current = null
    setPlacement(null)
    setLiveCars(null)
    setMode('idle')
    setVehicleCount(null)
    setSyncing(false)
    setLastResult(null)
    setConnectError('')
    const canvas = canvasRef.current
    const context = canvas?.getContext('2d')
    if (canvas && context) context.clearRect(0, 0, canvas.width, canvas.height)
  }

  /** Registra (o reutiliza) la cámara del navegador para este carril */
  async function ensureCameraRegistered(lane: Lane): Promise<string> {
    const cameraId = `browser-${lane.id}`
    const { mode: currentMode, streamUrl: currentUrl, fileName } = live.current
    const isVideo = currentMode === 'video'
    await camerasService.register({
      id: cameraId,
      name: `Navegador · ${lane.name}`,
      laneId: lane.id,
      laneName: lane.name,
      // El video de prueba se registra por su nombre; la cámara por URL, sin usuario ni contraseña
      streamUrl: isVideo ? (/\.(mp4|avi|mov|mkv|webm)$/i.test(fileName) ? fileName : 'video-de-prueba.mp4') : stripCredentials(cameraUrlOf(currentUrl)),
      connectionType: isVideo ? 'file' : 'ip',
      modelKey: BROWSER_MODEL_KEY,
      source: 'browser',
    })
    cameraIdRef.current = cameraId
    return cameraId
  }

  /**
   * Mapeo automático. Primero mira la escena como una cámara fija a nivel de calle; si no ve
   * autos así (vista aérea, dron, cámara que gira) hace un barrido completo: recorre el video
   * hasta que se repite (o gira con la cámara hasta volver al inicio), junta todo en un plano
   * y propone los cajones. Mientras tanto el panel muestra la pantalla de carga.
   */
  async function runAutoMap(): Promise<boolean> {
    const { selectedLane: lane, mode: currentMode, spaces: laneSpaces } = live.current
    const source = currentMode === 'url' ? imgRef.current : videoRef.current
    if (!lane || !source || currentMode === 'idle') {
      setAutoMap({ busy: false, message: 'Conecta primero una cámara, un video o una foto.' })
      return false
    }
    if (laneSpaces.length === 0) {
      setAutoMap({ busy: false, message: 'Este carril no tiene espacios registrados.' })
      return false
    }
    const controller = new AbortController()
    mapAbortRef.current = controller
    mappingRef.current = true
    const progress = (message: string, fraction?: number) =>
      setMapProgress((previous) => ({ pct: Math.max(previous?.pct ?? 0, fraction ?? previous?.pct ?? 0), message }))
    setMapProgress({ pct: 0, message: 'Preparando…' })
    setAutoMap({ busy: true, message: '' })
    try {
      // El registro de la cámara solo hace falta para guardar; si falla no debe impedir ver el mapa
      let registerError = ''
      let cameraId = `browser-${lane.id}`
      try {
        cameraId = await ensureCameraRegistered(lane)
      } catch (error) {
        registerError = error instanceof Error ? error.message : String(error)
        console.warn('No se pudo registrar la cámara:', error)
      }
      const targets = [...laneSpaces]
        .sort((a, b) => a.number - b.number)
        .filter((space) => !space.cameraId || space.cameraId === cameraId)

      // Siempre se intenta primero el barrido completo (video entero / giro de la cámara): junta todas las
      // vistas y es mucho más preciso que mirar unos pocos fotogramas. El modo simple queda de respaldo.
      progress('Preparando el barrido completo…', 0.01)
      let aerial: Awaited<ReturnType<typeof scanAerial>> | null = null
      let aerialError = ''
      try {
        aerial = await scanAerial(source, { signal: controller.signal, onProgress: progress })
      } catch (error) {
        if (controller.signal.aborted) throw error
        aerialError = error instanceof Error ? error.message : String(error)
        console.warn('El barrido completo falló, pruebo el modo simple:', error)
      }

      if (aerial) {
        const now = new Date().toISOString()
        const plan: LotPlan = {
          laneId: lane.id,
          status: 'proposed',
          w: aerial.data.w,
          h: aerial.data.h,
          frameW: aerial.frameWidth,
          frameH: aerial.frameHeight,
          stalls: aerial.data.stalls,
          cars: aerial.data.cars,
          lines: aerial.data.lines,
          source: currentMode === 'video' ? 'video' : 'camera',
          closed: aerial.sweep === 'closed' || aerial.sweep === 'loop',
          frames: aerial.framesUsed,
          createdAt: now,
          updatedAt: now,
        }
        const imageUrl = aerial.mosaicDataUrl ?? aerial.mosaicUrl
        if (aerial.mosaicDataUrl) URL.revokeObjectURL(aerial.mosaicUrl)
        let saveNote = ''
        try {
          await lotPlanService.save(plan, aerial.mosaicDataUrl)
        } catch (error) {
          console.warn('No se pudo guardar la maqueta:', error)
          saveNote = ' (no se pudo guardar en la nube; se mantiene solo en esta pantalla)'
        }
        setLotBundle({ plan, imageUrl })
        resetLaneStabilizer(lane.id)
        const how =
          aerial.sweep === 'loop'
            ? 'Recorrí el video completo, hasta donde se repite'
            : aerial.sweep === 'closed'
              ? 'La cámara dio la vuelta completa y volvió al inicio'
              : aerial.sweep === 'static'
                ? 'La cámara es fija: usé una sola vista'
                : aerial.sweep === 'timeout'
                  ? 'Barrí durante 2 minutos sin volver al inicio (la maqueta puede quedar incompleta)'
                  : 'Usé una sola imagen'
        // Barrido completo y limpio: la maqueta se confirma sola (se puede apagar en Configuración)
        const autoConfirm =
          aerial.sweep !== 'timeout' &&
          aerial.warnings.length === 0 &&
          aerial.framesUsed === aerial.framesSampled &&
          plan.stalls.length >= 3 &&
          live.current.settings.autoConfirmMap !== false
        setAutoMap({
          busy: false,
          message: `${how}. Vi ${aerial.vehicles} auto(s) y propuse ${plan.stalls.length} cajones con ${aerial.engine}${saveNote}. ${aerial.warnings.join(' ')} ${autoConfirm ? 'Confirmando la maqueta…' : 'Revisa la maqueta y pulsa «Confirmar maqueta».'}`.replace(/\s+/g, ' ').trim(),
        })
        if (autoConfirm) await confirmMap({ plan, imageUrl })
        return true
      }

      progress('Probando el modo simple (cámara a nivel de calle)…', 0.05)
      const { frames, engine: usedEngine } = await scanVehicles(source, {
        samples: 4,
        intervalMs: 500,
        signal: controller.signal,
        onProgress: (done, total) => progress(`Mirando la escena (${done}/${total})…`, 0.05 + 0.2 * (done / total)),
      })
      const result = autoMapSpaces(stableVehicles(frames), targets.length)
      if (result.method !== 'vehiculos') throw new Error(aerialError || 'No se vieron vehículos en la imagen.')

      if (registerError) throw new Error(`No se pudo registrar la cámara: ${registerError}`)
      await lanesService.saveSpaceMapping(
        cameraId,
        targets.map((space, index) => ({ spaceId: space.id, roi: result.rois[index] ?? null, proposed: true })),
      )
      // Un mapeo clásico reemplaza a cualquier maqueta anterior del carril
      if (live.current.lotBundle) {
        await lotPlanService.remove(lane.id).catch(() => undefined)
        setLotBundle(null)
      }
      resetLaneStabilizer(lane.id)
      setAutoMap({
        busy: false,
        message: `Mapeo automático guardado con ${usedEngine}: ${result.detected} vehículo(s) vistos y ${result.inferred} cajón(es) deducidos. Revísalo y confírmalo.`,
      })
      return true
    } catch (error) {
      console.error('Mapeo automático falló:', error)
      const text = error instanceof Error ? error.message : String(error)
      setAutoMap({
        busy: false,
        message: controller.signal.aborted
          ? 'Mapeo cancelado.'
          : `No se pudo mapear automáticamente (${text}). Puedes hacerlo a mano en «Editar mapeo».`,
      })
      return false
    } finally {
      mappingRef.current = false
      mapAbortRef.current = null
      setMapProgress(null)
    }
  }

  /** Confirma la maqueta: de aquí en adelante el sistema solo vigila eventos */
  async function confirmMap(override?: LotPlanBundle) {
    const { selectedLane: lane, lotBundle: current, spaces: laneSpaces, mappedSpaces: mapped } = live.current
    const bundle = override ?? current
    if (!lane) return
    setConfirming(true)
    try {
      const cameraId = await ensureCameraRegistered(lane)
      if (bundle) {
        // El carril necesita un espacio por cada cajón de la maqueta: se crean los que falten
        const list = [...laneSpaces].sort((a, b) => a.number - b.number)
        let nextNumber = (list[list.length - 1]?.number ?? 0) + 1
        while (list.length < bundle.plan.stalls.length) {
          const created = await lanesService.createSpace({ laneId: lane.id, label: String(nextNumber).padStart(2, '0'), number: nextNumber })
          list.push(created)
          nextNumber += 1
        }
        const { rois } = assignStalls(
          { w: bundle.plan.w, h: bundle.plan.h, stalls: bundle.plan.stalls, cars: bundle.plan.cars, lines: bundle.plan.lines },
          list.length,
        )
        await lanesService.saveSpaceMapping(
          cameraId,
          list.map((space, index) => ({ spaceId: space.id, roi: rois[index] ?? null, proposed: false })),
        )
        const confirmed: LotPlan = { ...bundle.plan, status: 'confirmed', updatedAt: new Date().toISOString() }
        await lotPlanService.save(confirmed, bundle.imageUrl?.startsWith('data:') ? bundle.imageUrl : null).catch((error) => {
          console.warn('No se pudo guardar la confirmación en la nube:', error)
        })
        setLotBundle({ plan: confirmed, imageUrl: bundle.imageUrl })
        toast(`Maqueta confirmada con ${bundle.plan.stalls.length} cajones. Ahora el sistema vigila los eventos.`, 'success')
      } else {
        await lanesService.saveSpaceMapping(
          cameraId,
          mapped.map((space) => ({ spaceId: space.id, roi: space.roi!, keepPolygon: !!space.polygon, proposed: false })),
        )
        toast('Mapa confirmado. Ahora el sistema vigila los eventos.', 'success')
      }
      resetLaneStabilizer(lane.id)
      setAutoMap({ busy: false, message: '' })
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo confirmar la maqueta.', 'error')
    } finally {
      setConfirming(false)
    }
  }

  async function toggleAutoSync() {
    if (syncTimerRef.current) {
      clearInterval(syncTimerRef.current)
      syncTimerRef.current = null
      setSyncing(false)
      if (cameraIdRef.current) {
        await camerasService.setStatus(cameraIdRef.current, 'offline', 'Detección del navegador detenida')
      }
      return
    }
    if (!selectedLane || startingSyncRef.current) return
    startingSyncRef.current = true

    let cameraId: string
    try {
      cameraId = await ensureCameraRegistered(selectedLane)
    } catch (error) {
      startingSyncRef.current = false
      throw error
    }
    setSyncing(true)
    startingSyncRef.current = false
    framesRef.current = 0
    const startedAt = performance.now()

    syncTimerRef.current = setInterval(async () => {
      try {
        if (mappingRef.current) return
        const { lotBundle: bundle, settings: current, spaces: laneSpaces, mappedSpaces: mapped } = live.current
        // Con una maqueta sin confirmar no se escribe nada: primero se revisa y se confirma
        if (bundle && bundle.plan.status !== 'confirmed') return
        // Con maqueta confirmada hace falta ubicar la cámara en el plano
        if (bundle && (!localizerRef.current || !visibleRef.current)) return
        let visibleSpaceIds: Set<string> | undefined
        if (bundle && visibleRef.current) {
          const bySpace = stallSpaceMap(bundle.plan.stalls, laneSpaces)
          visibleSpaceIds = new Set([...visibleRef.current].map((id) => bySpace[id]).filter((id): id is string => !!id))
        }
        const result = await lanesService.applyDetections({
          laneId: selectedLane.id,
          cameraId,
          laneName: selectedLane.name,
          detections: latestDetections.current,
          visibleSpaceIds,
          // Con maqueta del lote la vista es cenital: la huella es toda la caja y no hay oclusión
          topDown: !!bundle,
          // El aviso de «mal estacionado» lo decide el seguimiento en el tiempo (minutos quieto), no cada lectura
          skipMisplaced: true,
          options: {
            confidenceThreshold: current.confidenceThreshold,
            overlapThreshold: current.overlapThreshold,
            angleToleranceDeg: current.angleToleranceDeg,
          },
        })
        if (result.total > 0) setLastResult(result)

        const seconds = Math.max(1, (performance.now() - startedAt) / 1000)
        await camerasService.heartbeat(
          cameraId,
          {
            fps: Math.round((framesRef.current / seconds) * 10) / 10,
            inferenceMs: Math.round(lastInferenceMs.current),
            framesProcessed: framesRef.current,
          },
          result.total || mapped.length,
        )
      } catch (error) {
        console.error('No se pudo sincronizar la detección:', error)
      }
    }, SYNC_INTERVAL_MS)
  }

  // La sincronización arranca sola al conectar (no hace falta pulsar nada); mientras no haya maqueta
  // confirmada el bucle no escribe en la base de datos, solo espera.
  useEffect(() => {
    if (mode === 'idle') {
      setSyncPaused(false)
      return
    }
    if (syncing || syncPaused || !planLoaded || !selectedLaneId || spaces.length === 0) return
    const timer = window.setTimeout(() => {
      if (!syncTimerRef.current) void toggleAutoSync()
    }, 1200)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, syncing, syncPaused, planLoaded, selectedLaneId, spaces.length])

  // Al conectar una cámara o un video en un carril sin mapa, el mapeo arranca solo (con pantalla de carga en el panel)
  useEffect(() => {
    if (mode === 'idle') {
      autoMappedRef.current = false
      return
    }
    if (autoMappedRef.current || !planLoaded || autoMap.busy || !selectedLaneId) return
    if (lotBundle || mappedSpaces.length > 0 || spaces.length === 0) return
    autoMappedRef.current = true
    const timer = window.setTimeout(() => void runAutoMap(), 1500)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mode, planLoaded, lotBundle, mappedSpaces.length, spaces.length, selectedLaneId])

  useEffect(() => {
    return () => {
      stopDetectionLoops()
    }
  }, [])

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Conectar cámara"
        description="Detecta vehículos desde el navegador y sincroniza la ocupación, sin necesidad de Python."
      />

      <Alert variant="info" title="Elige cómo conectar" className="mb-6">
        Para cámaras de seguridad (IP, DVR/NVR) use «Buscar cámaras en mi red» o escriba su dirección. Las cámaras RTSP las
        procesa el detector de Python («Cámaras → Agregar cámara»). La detección del navegador escribe en la misma base que el
        detector. Webcam y celular no se admiten como cámara.
      </Alert>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader
              title="Video"
              description={
                mode === 'idle'
                  ? 'Sin conectar todavía.'
                  : mode === 'video'
                    ? 'Video de prueba'
                    : `Cámara por URL: ${maskCredentials(streamUrl)}`
              }
              action={
                mode !== 'idle' && (
                  <Button variant="outline" size="sm" onClick={disconnect}>
                    <VideoOff className="h-4 w-4" /> Desconectar
                  </Button>
                )
              }
            />

            <div className="relative rounded-lg overflow-hidden bg-black aspect-video flex items-center justify-center">
              {mode === 'idle' && (
                <div className="text-white/50 flex flex-col items-center gap-2">
                  <Video className="h-10 w-10" />
                  <span className="text-sm">Conecta una cámara para ver el video aquí</span>
                </div>
              )}

              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video
                ref={videoRef}
                muted
                playsInline
                className={mode === 'video' ? 'w-full h-full object-contain' : 'hidden'}
              />

              {mode === 'url' && (
                <img
                  ref={imgRef}
                  src={proxiedSrc}
                  crossOrigin={viaAgent ? 'anonymous' : undefined}
                  alt="Transmisión de cámara externa"
                  className="w-full h-full object-contain"
                  onLoad={() => (imgErrors.current = 0)}
                  onError={() => {
                    // Una foto fija puede fallar un instante: solo avisa tras 3 fallos seguidos
                    imgErrors.current += 1
                    if (isStill && imgErrors.current < 3) return
                    // Video continuo que se cortó (Wi‑Fi, reinicio de la cámara): reintenta solo, con espera creciente
                    if (!isStill && imgErrors.current <= 5) {
                      const attempt = imgErrors.current
                      setTimeout(() => setRetryKey((n) => n + 1), 1500 * attempt)
                      return
                    }
                    setConnectError(
                      'No se pudo cargar esta cámara directamente. Suele requerir usuario y contraseña, estar en la misma red local, o usar RTSP (no compatible con el navegador). Pide al proveedor un enlace MJPEG/HTTP, o usa el script de Python (vision/detect.py) que sí admite RTSP.',
                    )
                  }}
                />
              )}

              <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

              {loadingModel && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white gap-2">
                  <Loader2 className="h-5 w-5 animate-spin" /> Cargando modelo de detección…
                </div>
              )}
            </div>

            {/* Leyenda de colores de lo que se dibuja sobre el video */}
            <ul className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-xs text-text-secondary" aria-label="Significado de los colores">
              {[
                { color: OVERLAY.vehicle, label: 'Vehículo detectado' },
                { color: OVERLAY.free, label: 'Espacio libre' },
                { color: OVERLAY.occupied, label: 'Espacio ocupado' },
                { color: OVERLAY.other, label: 'Otro objeto' },
              ].map((item) => (
                <li key={item.label} className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-sm" style={{ background: item.color }} aria-hidden="true" />
                  {item.label}
                </li>
              ))}
            </ul>

            <>
                <LanDiscovery disabled={mode !== 'idle'} onUse={(url) => void connectByUrl(url)} />

                {/* Ley de Hick: una sola forma de conectar a la vista; las demás, a un clic */}
                <div className="mt-4">
                  <Tabs
                    label="Cómo conectar la cámara"
                    idPrefix="conexion"
                    activeTab={method}
                    onChange={setMethod}
                    tabs={[
                      { id: 'url', label: 'Dirección' },
                      { id: 'file', label: 'Video de prueba' },
                    ]}
                  />
                  <div
                    role="tabpanel"
                    id={`conexion-panel-${method}`}
                    aria-labelledby={`conexion-tab-${method}`}
                    tabIndex={0}
                    className="mt-4 rounded-2xl neu-inset-sm p-4 animate-fade-in"
                  >
                    {method === 'file' && (
                      <div className="space-y-2">
                        <p className="text-sm text-text-secondary">
                          Sin cámara: sube un video del carril y el sistema lo analiza igual que una cámara real. Ideal para probar
                          y para la defensa.
                        </p>
                        <input
                          type="file"
                          accept="video/*"
                          aria-label="Seleccionar video de prueba"
                          disabled={mode !== 'idle'}
                          onChange={(e) => {
                            void startVideoFile(e.target.files?.[0])
                            e.target.value = ''
                          }}
                          className="block w-full text-sm text-text-secondary file:mr-3 file:rounded-xl file:border-0 file:bg-primary file:px-4 file:py-2 file:text-sm file:font-medium file:text-white"
                        />
                      </div>
                    )}
                    {method === 'url' && (
                      <>
                  <div className="flex items-center gap-2 flex-wrap">
                    <div className="flex-1 min-w-[240px]">
                      <Input
                        placeholder="https://... (URL de cámara pública/IP)"
                        aria-label="URL de la cámara"
                        value={streamUrl}
                        onChange={(e) => setStreamUrl(e.target.value)}
                        disabled={mode !== 'idle'}
                      />
                    </div>
                    <Button variant="outline" onClick={() => void connectByUrl()} disabled={mode !== 'idle'}>
                      <Wifi className="h-4 w-4" /> Conectar por URL
                    </Button>
                  </div>
                        <LocalCameraForm disabled={mode !== 'idle'} onUse={(url) => setStreamUrl(url)} />
                      </>
                    )}
                  </div>
                </div>
            </>

            {qualityIssue && mode !== 'idle' && (
              <Alert variant="warning" className="mt-4">
                Se pausó el análisis: {qualityIssue}. Se conserva el último estado confiable y se reanuda solo cuando la imagen vuelva a ser clara.
              </Alert>
            )}

            {connectError && (
              <Alert variant="danger" className="mt-4">
                {connectError}
              </Alert>
            )}
          </Card>

          {selectedLaneId && (
            <LotMapPanel
              scanning={autoMap.busy ? (mapProgress ?? { pct: 0, message: 'Preparando…' }) : null}
              onCancelScan={() => mapAbortRef.current?.abort()}
              plan={lotBundle?.plan ?? null}
              imageUrl={lotBundle?.imageUrl ?? null}
              spaces={spaces}
              placement={mode !== 'idle' ? placement : null}
              liveCars={mode !== 'idle' ? liveCars : null}
              events={events}
              watching={mode !== 'idle'}
              legacyProposed={mappedSpaces.some((space) => space.mappingStatus === 'proposed')}
              canScan={mode !== 'idle'}
              busy={autoMap.busy || confirming}
              dwellMinutes={settings.misplacedDwellMinutes ?? 3}
              onScan={() => void runAutoMap()}
              onConfirm={() => void confirmMap()}
              message={autoMap.message}
              editHref={`/cameras/browser-${selectedLaneId}`}
            />
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Detección"
              description={engine ? `Modelo: ${engine} · detección desde el navegador` : `Modelo: ${getModel(BROWSER_MODEL_KEY).label}`}
            />
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-text-secondary">Vehículos detectados</span>
                <span className="text-2xl font-bold text-primary">
                  {vehicleCount === null ? '—' : vehicleCount}
                </span>
              </div>

              {mode !== 'idle' && (
                <p className="text-xs text-text-secondary" aria-live="polite">
                  {engine && `${engine} · `}
                  {analysis
                    ? `Analizando: ${analysis.frames} fotogramas · ${analysis.objects} objeto(s) en el último · ${analysis.ms} ms`
                    : 'Esperando el primer análisis…'}
                </p>
              )}

              {lastResult && (
                <div className="rounded-lg bg-surface-muted p-3 space-y-1 text-xs text-text-secondary">
                  <p className="flex items-center gap-1.5 text-ink font-medium">
                    <ScanEye className="h-3.5 w-3.5" />
                    Detección por espacio
                  </p>
                  <p>
                    {lastResult.occupied} ocupados · {lastResult.available} libres · {lastResult.unknown} indeterminados
                  </p>
                  {lastResult.unknown > 0 && (
                    <p>Indeterminado = la cámara no puede verificar ese cajón (tapado o a medias): no se muestra como libre.</p>
                  )}
                  {lastResult.misplaced > 0 && (
                    <p className="text-danger">
                      {lastResult.misplaced} reporte(s) de vehículo mal estacionado
                    </p>
                  )}
                </div>
              )}

              <div>
                <label className="text-sm font-medium text-ink block mb-1.5" htmlFor="lane-select">
                  Carril a sincronizar
                </label>
                <select
                  id="lane-select"
                  className="w-full h-10 px-3 rounded-lg border border-border bg-surface text-sm text-ink"
                  value={selectedLaneId}
                  onChange={(e) => setSelectedLaneId(e.target.value)}
                  disabled={syncing}
                >
                  {sortedLanes.map((lane) => {
                    const distance = distanceTo(lane)
                    return (
                      <option key={lane.id} value={lane.id}>
                        {lane.name}
                        {distance !== null ? ` · ${formatDistance(distance)}` : ''}
                      </option>
                    )
                  })}
                </select>
              </div>

              <Button
                fullWidth
                variant={syncing ? 'danger' : 'primary'}
                onClick={() => {
                  setSyncPaused(syncing)
                  void toggleAutoSync()
                }}
                disabled={mode === 'idle' || !selectedLaneId}
              >
                {syncing ? 'Pausar sincronización' : syncPaused ? 'Reanudar sincronización' : 'Sincronizar ocupación'}
              </Button>

              {syncing && (
                <p className="text-xs text-text-secondary">
                  Sincronización automática: actualizando "{selectedLane?.name}" cada {SYNC_INTERVAL_MS / 1000} segundos
                  con lo detectado (con la maqueta confirmada).
                </p>
              )}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Carriles cercanos"
              description={
                geo.error
                  ? 'Ubicación no disponible'
                  : geo.loading
                    ? 'Obteniendo tu ubicación…'
                    : 'Ordenados por distancia a ti'
              }
            />
            {loadingLanes ? (
              <LoadingState message="Cargando carriles..." />
            ) : (
              <ul className="space-y-2">
                {sortedLanes.map((lane) => {
                  const distance = distanceTo(lane)
                  return (
                    <li key={lane.id}>
                      <button
                        onClick={() => setSelectedLaneId(lane.id)}
                        disabled={syncing}
                        className={`w-full text-left px-3 py-2 rounded-lg text-sm transition-colors flex items-center justify-between gap-2 ${
                          selectedLaneId === lane.id
                            ? 'bg-primary/10 text-primary'
                            : 'hover:bg-surface-muted text-ink'
                        }`}
                      >
                        <span className="flex items-center gap-1.5 min-w-0">
                          <MapPin className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{lane.name}</span>
                        </span>
                        {distance !== null && <Badge variant="neutral">{formatDistance(distance)}</Badge>}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="text-xs text-text-secondary mt-3">
              <Link to="/lanes" className="text-primary underline underline-offset-2 hover:text-primary-dark">Gestionar carriles</Link>{' '}
              si el tuyo todavía no está registrado.
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
