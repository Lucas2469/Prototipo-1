import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Camera, MapPin, Video, VideoOff, Wifi, Loader2 } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { LoadingState } from '../components/ui/EmptyState'
import { useGeolocation } from '../hooks/useGeolocation'
import { getDistanceKm, formatDistance } from '../utils/cn'
import { lanesService } from '../services/lanes.service'
import type { Lane } from '../types'

// Clases de COCO (el set de objetos que reconoce el modelo coco-ssd)
// que contamos como "vehículo".
const VEHICLE_CLASSES = new Set(['car', 'truck', 'bus', 'motorcycle'])

// Cada cuánto (ms) corremos una nueva detección sobre el frame actual.
const DETECTION_INTERVAL_MS = 700
// Cada cuánto (ms) escribimos el resultado en Firestore, para no saturarlo.
const SYNC_INTERVAL_MS = 3000

type ConnectionMode = 'idle' | 'device' | 'url'

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type CocoSsdModel = any

export function CameraConnectPage() {
  const geo = useGeolocation(true)
  const [lanes, setLanes] = useState<Lane[]>([])
  const [loadingLanes, setLoadingLanes] = useState(true)
  const [selectedLaneId, setSelectedLaneId] = useState<string>('')

  const [mode, setMode] = useState<ConnectionMode>('idle')
  const [streamUrl, setStreamUrl] = useState('')
  const [connectError, setConnectError] = useState('')
  const [loadingModel, setLoadingModel] = useState(false)
  const [vehicleCount, setVehicleCount] = useState<number | null>(null)
  const [syncing, setSyncing] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const imgRef = useRef<HTMLImageElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const modelRef = useRef<CocoSsdModel | null>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const detectionTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const syncTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
  const latestCountRef = useRef(0)

  useEffect(() => {
    lanesService
      .getAll()
      .then((data) => {
        setLanes(data)
        if (data.length > 0) setSelectedLaneId(data[0].id)
      })
      .finally(() => setLoadingLanes(false))
  }, [])

  const sortedLanes = useMemo(() => {
    if (!geo.latitude || !geo.longitude) return lanes
    return [...lanes].sort((a, b) => {
      const distA = getDistanceKm(geo.latitude!, geo.longitude!, a.latitude, a.longitude)
      const distB = getDistanceKm(geo.latitude!, geo.longitude!, b.latitude, b.longitude)
      return distA - distB
    })
  }, [lanes, geo.latitude, geo.longitude])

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

  function drawBoxes(
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    predictions: any[],
    sourceWidth: number,
    sourceHeight: number,
  ) {
    const canvas = canvasRef.current
    if (!canvas) return
    canvas.width = sourceWidth
    canvas.height = sourceHeight
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.lineWidth = 3
    ctx.font = '16px sans-serif'

    for (const pred of predictions) {
      const isVehicle = VEHICLE_CLASSES.has(pred.class)
      ctx.strokeStyle = isVehicle ? '#00aeef' : '#d0161d'
      ctx.fillStyle = isVehicle ? '#00aeef' : '#d0161d'
      const [x, y, w, h] = pred.bbox
      ctx.strokeRect(x, y, w, h)
      const label = `${pred.class} ${Math.round(pred.score * 100)}%`
      const textWidth = ctx.measureText(label).width
      ctx.fillRect(x, y > 20 ? y - 20 : y, textWidth + 8, 20)
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, x + 4, y > 20 ? y - 5 : y + 15)
    }
  }

  async function runDetectionOnVideo(model: CocoSsdModel) {
    const video = videoRef.current
    if (!video || video.readyState < 2) return
    const predictions = await model.detect(video)
    drawBoxes(predictions, video.videoWidth, video.videoHeight)
    const count = predictions.filter((p: { class: string }) => VEHICLE_CLASSES.has(p.class)).length
    latestCountRef.current = count
    setVehicleCount(count)
  }

  async function runDetectionOnImage(model: CocoSsdModel) {
    const img = imgRef.current
    if (!img || !img.complete || img.naturalWidth === 0) return

    const offscreen = document.createElement('canvas')
    offscreen.width = img.naturalWidth
    offscreen.height = img.naturalHeight
    const offCtx = offscreen.getContext('2d')
    if (!offCtx) return
    offCtx.drawImage(img, 0, 0)

    const predictions = await model.detect(offscreen)
    drawBoxes(predictions, img.naturalWidth, img.naturalHeight)
    const count = predictions.filter((p: { class: string }) => VEHICLE_CLASSES.has(p.class)).length
    latestCountRef.current = count
    setVehicleCount(count)
  }

  async function startDeviceCamera() {
    setConnectError('')
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      setMode('device')

      const model = await ensureModelLoaded()
      detectionTimerRef.current = setInterval(() => runDetectionOnVideo(model), DETECTION_INTERVAL_MS)
    } catch (err) {
      setConnectError(
        err instanceof Error
          ? `No se pudo acceder a la cámara de este dispositivo: ${err.message}`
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

    // Damos un momento para que el <img> intente cargar; onError del <img>
    // actualiza connectError si falla (ver JSX más abajo).
    const model = await ensureModelLoaded()
    detectionTimerRef.current = setInterval(() => runDetectionOnImage(model), DETECTION_INTERVAL_MS)
  }

  function disconnect() {
    stopDetectionLoops()
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop())
      streamRef.current = null
    }
    if (videoRef.current) videoRef.current.srcObject = null
    setMode('idle')
    setVehicleCount(null)
    setConnectError('')
    const canvas = canvasRef.current
    if (canvas) {
      const ctx = canvas.getContext('2d')
      ctx?.clearRect(0, 0, canvas.width, canvas.height)
    }
  }

  function toggleAutoSync() {
    if (syncTimerRef.current) {
      clearInterval(syncTimerRef.current)
      syncTimerRef.current = null
      setSyncing(false)
      return
    }
    if (!selectedLaneId) return
    setSyncing(true)
    syncTimerRef.current = setInterval(() => {
      lanesService.applyDetectedOccupancy(selectedLaneId, latestCountRef.current).catch(() => {
        // Si falla una escritura puntual no interrumpimos el ciclo; se reintenta en el siguiente tick.
      })
    }, SYNC_INTERVAL_MS)
  }

  useEffect(() => {
    return () => {
      stopDetectionLoops()
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const selectedLane = lanes.find((l) => l.id === selectedLaneId)

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Conectar cámara"
        description="Conecta una cámara cercana (o la de este dispositivo) para detectar vehículos en tiempo real."
      />

      <Alert variant="info" title="Cómo funciona esto" className="mb-6">
        No existe todavía un directorio público de cámaras de estacionamiento en
        Cochabamba al que este sistema pueda conectarse automáticamente por GPS —
        eso depende de cada municipio o proveedor. Por eso esta pantalla ofrece dos
        caminos: conectar automáticamente la cámara de este dispositivo (sin pasos
        extra), o pegar la URL de una cámara pública/IP específica si el
        estacionamiento la provee (algunas piden pasos adicionales de acceso, como
        usuario/contraseña o estar en su misma red — en ese caso te lo indicamos
        aquí mismo). La detección corre en tu propio navegador con TensorFlow.js,
        sin necesidad del script de Python.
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
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  ref={imgRef}
                  src={streamUrl}
                  alt="Transmisión de cámara externa"
                  className="w-full h-full object-contain"
                  onError={() =>
                    setConnectError(
                      'No se pudo cargar esta cámara directamente. Es probable que requiera pasos adicionales: usuario y contraseña, estar en su misma red local, o que su protocolo (RTSP) no sea compatible con el navegador — en ese caso pide al proveedor del estacionamiento un enlace de video compatible con navegador (MJPEG/HTTP), o usa la opción de cámara de este dispositivo como demostración.',
                    )
                  }
                />
              )}

              <canvas
                ref={canvasRef}
                className="absolute inset-0 w-full h-full pointer-events-none"
              />

              {loadingModel && (
                <div className="absolute inset-0 bg-black/60 flex items-center justify-center text-white gap-2">
                  <Loader2 className="h-5 w-5 animate-spin" /> Cargando modelo de detección…
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 mt-4">
              <Button onClick={startDeviceCamera} disabled={mode !== 'idle'}>
                <Camera className="h-4 w-4" /> Conectar cámara de este dispositivo
              </Button>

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
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Detección" />
            <div className="space-y-3 text-sm">
              <div className="flex items-center justify-between">
                <span className="text-text-secondary">Vehículos detectados</span>
                <span className="text-2xl font-bold text-primary">
                  {vehicleCount === null ? '—' : vehicleCount}
                </span>
              </div>

              <div>
                <label className="text-sm font-medium text-ink block mb-1.5">
                  Carril a sincronizar
                </label>
                <select
                  className="w-full h-10 px-3 rounded-lg border border-border bg-surface text-sm text-ink"
                  value={selectedLaneId}
                  onChange={(e) => setSelectedLaneId(e.target.value)}
                  disabled={syncing}
                >
                  {sortedLanes.map((lane) => {
                    const dist = distanceTo(lane)
                    return (
                      <option key={lane.id} value={lane.id}>
                        {lane.name}
                        {dist !== null ? ` · ${formatDistance(dist)}` : ''}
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
                {syncing ? 'Detener sincronización' : 'Sincronizar con Firestore'}
              </Button>

              {syncing && (
                <p className="text-xs text-text-secondary">
                  Actualizando los espacios de "{selectedLane?.name}" cada{' '}
                  {SYNC_INTERVAL_MS / 1000} segundos con lo detectado.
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
                  const dist = distanceTo(lane)
                  return (
                    <li key={lane.id}>
                      <button
                        onClick={() => setSelectedLaneId(lane.id)}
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
                        {dist !== null && (
                          <Badge variant="neutral">{formatDistance(dist)}</Badge>
                        )}
                      </button>
                    </li>
                  )
                })}
              </ul>
            )}
            <p className="text-xs text-text-secondary mt-3">
              <Link to="/lanes" className="text-primary hover:text-primary-dark">
                Gestionar carriles
              </Link>{' '}
              si tu ubicación real todavía no está registrada aquí.
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
