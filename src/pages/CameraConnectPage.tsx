import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Camera, Loader2, MapPin, ScanEye, Video, VideoOff, Wifi } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { LoadingState } from '../components/ui/EmptyState'
import { StatusBadge } from '../components/ui/StatusBadge'
import { BROWSER_MODEL_KEY, getModel } from '../core/models'
import { VEHICLE_CLASSES, normalizeBox } from '../core/vision'
import { useGeolocation } from '../hooks/useGeolocation'
import { useLaneSpaces, useSettings } from '../hooks/useLiveData'
import { camerasService } from '../services/cameras.service'
import { lanesService } from '../services/lanes.service'
import type { Detection, Lane } from '../types'
import { formatDistance, getDistanceKm } from '../utils/cn'

// Cada cuánto (ms) corremos una nueva detección sobre el frame actual.
const DETECTION_INTERVAL_MS = 700
// Cada cuánto (ms) escribimos el resultado en la base de datos.
const SYNC_INTERVAL_MS = 3000

type ConnectionMode = 'idle' | 'device' | 'url'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CocoSsdModel = any

interface Prediction {
  class: string
  score: number
  bbox: [number, number, number, number]
}

/**
 * Detección desde el navegador con TensorFlow.js (coco-ssd), como alternativa
 * al script de Python. Usa el mismo mapeo por espacio que vision/detect.py.
 */
export function CameraConnectPage() {
  const geo = useGeolocation(true)
  const settings = useSettings()

  const [lanes, setLanes] = useState<Lane[]>([])
  const [loadingLanes, setLoadingLanes] = useState(true)
  const [selectedLaneId, setSelectedLaneId] = useState<string>('')

  const [mode, setMode] = useState<ConnectionMode>('idle')
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [deviceId, setDeviceId] = useState('')
  const [streamUrl, setStreamUrl] = useState('')
  const [connectError, setConnectError] = useState('')
  const [loadingModel, setLoadingModel] = useState(false)
  const [vehicleCount, setVehicleCount] = useState<number | null>(null)
  const [syncing, setSyncing] = useState(false)
  const [lastResult, setLastResult] = useState<{ occupied: number; total: number; perSpace: boolean; misplaced: number } | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const modelRef = useRef<CocoSsdModel | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectionTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const latestDetections = useRef<Detection[]>([])
  const cameraIdRef = useRef<string | null>(null)
  const framesRef = useRef(0)
  const lastInferenceMs = useRef(0)

  const spaces = useLaneSpaces(selectedLaneId || undefined)
  const mappedSpaces = spaces.filter((space) => space.roi)

  useEffect(() => {
    lanesService
      .getAll()
      .then((data) => {
        setLanes(data)
        if (data.length > 0) setSelectedLaneId((current) => current || data[0].id)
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

  function distanceTo(lane: Lane): number | null {
    if (!geo.latitude || !geo.longitude) return null
    return getDistanceKm(geo.latitude, geo.longitude, lane.latitude, lane.longitude)
  }

  async function ensureModelLoaded() {
    if (modelRef.current) return modelRef.current
    setLoadingModel(true)
    try {
      await import('@tensorflow/tfjs')
      const cocoSsd = await import('@tensorflow-models/coco-ssd')
      const model = await cocoSsd.load()
      modelRef.current = model
      return model
    } finally {
      setLoadingModel(false)
    }
  }

  function stopDetectionLoops() {
    if (detectionTimerRef.current) clearInterval(detectionTimerRef.current)
    if (syncTimerRef.current) clearInterval(syncTimerRef.current)
    detectionTimerRef.current = null
    syncTimerRef.current = null
  }

  /** Dibuja las cajas detectadas y las regiones de los espacios mapeados */
  function draw(predictions: Prediction[], sourceWidth: number, sourceHeight: number) {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = sourceWidth
    canvas.height = sourceHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)

    // Regiones de los espacios (mapeo geométrico)
    ctx.lineWidth = 2
    ctx.font = '14px sans-serif'
    for (const space of mappedSpaces) {
      const roi = space.roi!
      const occupied = space.status === 'occupied'
      ctx.strokeStyle = occupied ? '#d0161d' : '#00aeef'
      ctx.strokeRect(roi.x * sourceWidth, roi.y * sourceHeight, roi.w * sourceWidth, roi.h * sourceHeight)
      ctx.fillStyle = occupied ? '#d0161d' : '#00aeef'
      ctx.fillText(space.label, roi.x * sourceWidth + 4, roi.y * sourceHeight + 16)
    }

    // Vehículos detectados
    ctx.lineWidth = 3
    ctx.font = '16px sans-serif'
    for (const prediction of predictions) {
      const isVehicle = VEHICLE_CLASSES.has(prediction.class)
      ctx.strokeStyle = isVehicle ? '#22c55e' : '#9ca3af'
      ctx.fillStyle = isVehicle ? '#22c55e' : '#9ca3af'
      const [x, y, w, h] = prediction.bbox
      ctx.strokeRect(x, y, w, h)
      const label = `${prediction.class} ${Math.round(prediction.score * 100)}%`
      const textWidth = ctx.measureText(label).width
      ctx.fillRect(x, y > 20 ? y - 20 : y, textWidth + 8, 20)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, x + 4, y > 20 ? y - 5 : y + 15)
    }
  }

  function handlePredictions(predictions: Prediction[], width: number, height: number) {
    draw(predictions, width, height)
    const detections: Detection[] = predictions
      .filter((p) => VEHICLE_CLASSES.has(p.class))
      .map((p) => ({
        className: p.class,
        confidence: p.score,
        box: normalizeBox({ x: p.bbox[0], y: p.bbox[1], w: p.bbox[2], h: p.bbox[3] }, width, height),
      }))
    latestDetections.current = detections
    setVehicleCount(detections.length)
    framesRef.current += 1
  }

  async function runDetectionOnVideo(model: CocoSsdModel) {
    const video = videoRef.current
    if (!video || video.readyState < 2) return
    const started = performance.now()
    const predictions = (await model.detect(video)) as Prediction[]
    lastInferenceMs.current = performance.now() - started
    handlePredictions(predictions, video.videoWidth, video.videoHeight)
  }

  async function runDetectionOnImage(model: CocoSsdModel) {
    const img = imgRef.current
    if (!img || !img.complete || img.naturalWidth === 0) return

    const offscreen = document.createElement('canvas')
    offscreen.width = img.naturalWidth
    offscreen.height = img.naturalHeight
    const context = offscreen.getContext('2d')
    if (!context) return
    context.drawImage(img, 0, 0)

    const started = performance.now()
    const predictions = (await model.detect(offscreen)) as Prediction[]
    lastInferenceMs.current = performance.now() - started
    handlePredictions(predictions, img.naturalWidth, img.naturalHeight)
  }

  /** Lista las cámaras del equipo para poder elegir cuál se conecta */
  async function refreshDevices() {
    try {
      const all = await navigator.mediaDevices.enumerateDevices()
      setDevices(all.filter((device) => device.kind === 'videoinput'))
    } catch {
      setDevices([])
    }
  }

  async function startDeviceCamera() {
    setConnectError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: deviceId ? { deviceId: { exact: deviceId } } : true,
      })
      void refreshDevices()
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setMode('device')
      const model = await ensureModelLoaded()
      detectionTimerRef.current = setInterval(() => void runDetectionOnVideo(model), DETECTION_INTERVAL_MS)
    } catch (error) {
      setConnectError(
        error instanceof Error
          ? `No se pudo acceder a la cámara de este dispositivo: ${error.message}`
          : 'No se pudo acceder a la cámara de este dispositivo.',
      )
    }
  }

  async function connectByUrl() {
    if (!streamUrl.trim()) {
      setConnectError('Ingresa la URL de la cámara.')
      return
    }
    setConnectError('')
    setMode('url')
    const model = await ensureModelLoaded()
    detectionTimerRef.current = setInterval(() => void runDetectionOnImage(model), DETECTION_INTERVAL_MS)
  }

  function disconnect() {
    stopDetectionLoops()
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
    if (cameraIdRef.current) {
      void camerasService.setStatus(cameraIdRef.current, 'offline', 'Detección del navegador detenida')
      cameraIdRef.current = null
    }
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
    await camerasService.register({
      id: cameraId,
      name: `Navegador · ${lane.name}`,
      laneId: lane.id,
      laneName: lane.name,
      streamUrl: mode === 'device' ? 'device' : streamUrl,
      connectionType: mode === 'device' ? 'device' : 'ip',
      modelKey: BROWSER_MODEL_KEY,
      deviceLabel: devices.find((device) => device.deviceId === deviceId)?.label,
      source: 'browser',
    })
    cameraIdRef.current = cameraId
    return cameraId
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
    if (!selectedLane) return

    const cameraId = await ensureCameraRegistered(selectedLane)
    setSyncing(true)
    framesRef.current = 0
    const startedAt = performance.now()

    syncTimerRef.current = setInterval(async () => {
      try {
        const result = await lanesService.applyDetections({
          laneId: selectedLane.id,
          cameraId,
          laneName: selectedLane.name,
          detections: latestDetections.current,
          options: {
            confidenceThreshold: settings.confidenceThreshold,
            overlapThreshold: settings.overlapThreshold,
            angleToleranceDeg: settings.angleToleranceDeg,
          },
        })
        setLastResult(result)

        const seconds = Math.max(1, (performance.now() - startedAt) / 1000)
        await camerasService.heartbeat(
          cameraId,
          {
            fps: Math.round((framesRef.current / seconds) * 10) / 10,
            inferenceMs: Math.round(lastInferenceMs.current),
            framesProcessed: framesRef.current,
            precision: 0.85,
          },
          result.total,
        )
      } catch (error) {
        console.error('No se pudo sincronizar la detección:', error)
      }
    }, SYNC_INTERVAL_MS)
  }

  useEffect(() => {
    return () => {
      stopDetectionLoops()
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Conectar cámara"
        description="Detecta vehículos desde el navegador y sincroniza la ocupación, sin necesidad de Python."
      />

      <Alert variant="info" title="Cómo funciona esto" className="mb-6">
        No existe todavía un directorio público de cámaras de estacionamiento en Cochabamba al que
        conectarse automáticamente por GPS: eso depende de cada municipio o proveedor. Por eso esta
        pantalla ofrece dos caminos: usar la cámara de este dispositivo, o pegar la URL de una cámara
        pública/IP compatible con el navegador (MJPEG/HTTP). La detección corre aquí mismo con
        TensorFlow.js y escribe en la misma base que el detector de Python.
      </Alert>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-4">
          <Card>
            <CardHeader
              title="Video"
              description={
                mode === 'idle'
                  ? 'Sin conectar todavía.'
                  : mode === 'device'
                    ? 'Cámara de este dispositivo'
                    : `Cámara por URL: ${streamUrl}`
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
                className={mode === 'device' ? 'w-full h-full object-contain' : 'hidden'}
              />

              {mode === 'url' && (
                <img
                  ref={imgRef}
                  src={streamUrl}
                  alt="Transmisión de cámara externa"
                  className="w-full h-full object-contain"
                  onError={() =>
                    setConnectError(
                      'No se pudo cargar esta cámara directamente. Suele requerir usuario y contraseña, estar en la misma red local, o usar RTSP (no compatible con el navegador). Pide al proveedor un enlace MJPEG/HTTP, o usa el script de Python (vision/detect.py) que sí admite RTSP.',
                    )
                  }
                />
              )}

              <canvas ref={canvasRef} className="absolute inset-0 w-full h-full pointer-events-none" />

              {loadingModel && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white gap-2">
                  <Loader2 className="h-5 w-5 animate-spin" /> Cargando modelo de detección…
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 mt-4">
              <Button onClick={startDeviceCamera} disabled={mode !== 'idle'}>
                <Camera className="h-4 w-4" /> Cámara de este dispositivo
              </Button>

              {devices.length > 1 && (
                <select
                  className="h-10 px-3 rounded-lg border border-border bg-surface text-sm text-ink"
                  value={deviceId}
                  onChange={(event) => setDeviceId(event.target.value)}
                  disabled={mode !== 'idle'}
                  aria-label="Cámara del equipo"
                >
                  <option value="">Cámara predeterminada</option>
                  {devices.map((device, index) => (
                    <option key={device.deviceId} value={device.deviceId}>
                      {device.label || `Cámara ${index + 1}`}
                    </option>
                  ))}
                </select>
              )}

              <div className="flex items-center gap-2 flex-1 min-w-[240px]">
                <Input
                  placeholder="https://... (URL de cámara pública/IP)"
                  value={streamUrl}
                  onChange={(e) => setStreamUrl(e.target.value)}
                  disabled={mode !== 'idle'}
                />
                <Button variant="outline" onClick={connectByUrl} disabled={mode !== 'idle'}>
                  <Wifi className="h-4 w-4" /> Conectar por URL
                </Button>
              </div>
            </div>

            {connectError && (
              <Alert variant="danger" className="mt-4">
                {connectError}
              </Alert>
            )}
          </Card>

          {selectedLaneId && (
            <Card>
              <CardHeader
                title="Espacios del carril"
                description={
                  mappedSpaces.length > 0
                    ? `${mappedSpaces.length} de ${spaces.length} espacios con región definida.`
                    : 'Sin regiones definidas: se usará conteo simple de vehículos.'
                }
                action={
                  <Link to={`/cameras/browser-${selectedLaneId}`} className="text-sm text-primary">
                    Definir mapeo
                  </Link>
                }
              />
              <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {spaces.map((space) => (
                  <li
                    key={space.id}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-2.5 py-1.5"
                  >
                    <span className="text-xs font-semibold text-ink">{space.label}</span>
                    <StatusBadge status={space.status} showIcon={false} />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Detección"
              description={`Modelo: ${getModel(BROWSER_MODEL_KEY).label}`}
            />
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-text-secondary">Vehículos detectados</span>
                <span className="text-2xl font-bold text-primary">
                  {vehicleCount === null ? '—' : vehicleCount}
                </span>
              </div>

              {lastResult && (
                <div className="rounded-lg bg-surface-muted p-3 space-y-1 text-xs text-text-secondary">
                  <p className="flex items-center gap-1.5 text-ink font-medium">
                    <ScanEye className="h-3.5 w-3.5" />
                    {lastResult.perSpace ? 'Detección por espacio' : 'Conteo simple'}
                  </p>
                  <p>
                    {lastResult.occupied} ocupados / {lastResult.total - lastResult.occupied} disponibles
                  </p>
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
                onClick={toggleAutoSync}
                disabled={mode === 'idle' || !selectedLaneId}
              >
                {syncing ? 'Detener sincronización' : 'Sincronizar ocupación'}
              </Button>

              {syncing && (
                <p className="text-xs text-text-secondary">
                  Actualizando "{selectedLane?.name}" cada {SYNC_INTERVAL_MS / 1000} segundos con lo
                  detectado.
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
              <Link to="/lanes" className="text-primary hover:text-primary-dark">Gestionar carriles</Link>{' '}
              si el tuyo todavía no está registrado.
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
