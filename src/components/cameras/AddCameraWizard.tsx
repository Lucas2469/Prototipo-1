import { useEffect, useRef, useState } from 'react'
import {
  Camera as CameraIcon,
  Check,
  Film,
  Loader2,
  Monitor,
  Radio,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react'
import {
  CAMERA_SOURCES,
  DEFAULT_PATHS,
  DEFAULT_PORTS,
  EMPTY_DRAFT,
  buildStreamUrl,
  detectorCommand,
  getCameraSource,
  validateCameraSource,
  type CameraSourceDraft,
} from '../../core/cameraSources'
import { DEFAULT_MODEL_KEY, getModel, modelsFor } from '../../core/models'
import { camerasService } from '../../services/cameras.service'
import type { Camera, CameraConnectionType, Lane, SystemSettings } from '../../types'
import { cn } from '../../utils/cn'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'

/** Tiempo máximo que esperamos a que responda una cámara por HTTP */
const TEST_TIMEOUT_MS = 8000

const SOURCE_ICONS: Record<CameraConnectionType, typeof CameraIcon> = {
  device: Monitor,
  phone: Smartphone,
  ip: Wifi,
  rtsp: Radio,
  file: Film,
}

type TestState = 'idle' | 'testing' | 'ok' | 'error'

interface AddCameraWizardProps {
  lanes: Lane[]
  settings: SystemSettings
  onClose: () => void
  onCreated: (camera: Camera) => void
}

/**
 * Asistente para dar de alta una cámara: elige cómo se conecta, prueba la
 * conexión de verdad y recién entonces la registra (perfil, módulo 5.2).
 *
 * Lo que se puede probar desde aquí depende de la tecnología: el navegador
 * abre webcams y flujos HTTP/MJPEG, pero no RTSP. En ese caso el asistente
 * entrega el comando del detector de Python, que sí lo admite.
 */
export function AddCameraWizard({ lanes, settings, onClose, onCreated }: AddCameraWizardProps) {
  const [step, setStep] = useState(0)
  const [draft, setDraft] = useState<CameraSourceDraft>(EMPTY_DRAFT)
  const [name, setName] = useState('')
  const [laneId, setLaneId] = useState(lanes[0]?.id ?? '')
  const [modelKey, setModelKey] = useState(settings.defaultModelKey || DEFAULT_MODEL_KEY)
  const [resolution, setResolution] = useState('1280x720')

  const [devices, setDevices] = useState<MediaDeviceInfo[]>([])
  const [testState, setTestState] = useState<TestState>('idle')
  const [testMessage, setTestMessage] = useState('')
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const [previewUrl, setPreviewUrl] = useState('')

  const source = getCameraSource(draft.connectionType)
  const streamUrl = buildStreamUrl(draft)
  const model = getModel(modelKey)

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    if (videoRef.current) videoRef.current.srcObject = null
  }

  useEffect(() => stopStream, [])

  const chooseType = (type: CameraConnectionType) => {
    stopStream()
    setDraft({
      ...EMPTY_DRAFT,
      connectionType: type,
      port: DEFAULT_PORTS[type],
      path: DEFAULT_PATHS[type],
    })
    setTestState('idle')
    setTestMessage('')
    setPreviewUrl('')
    setStep(1)
    // Los nombres de las cámaras solo se pueden leer con permiso concedido:
    // si ya lo está, la lista aparece llena desde el inicio.
    if (type === 'device') void listDevices()
  }

  /** Pide permiso una vez para poder leer los nombres de las cámaras */
  const listDevices = async () => {
    try {
      const permission = await navigator.mediaDevices.getUserMedia({ video: true })
      permission.getTracks().forEach((track) => track.stop())
      const all = await navigator.mediaDevices.enumerateDevices()
      setDevices(all.filter((device) => device.kind === 'videoinput'))
    } catch {
      setDevices([])
    }
  }

  const testDeviceCamera = async () => {
    const index = Number(draft.deviceIndex || '0')
    const device = devices[index]
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: device ? { deviceId: { exact: device.deviceId } } : true,
      })
      stopStream()
      streamRef.current = stream
      if (videoRef.current) {
        videoRef.current.srcObject = stream
        await videoRef.current.play()
      }
      const track = stream.getVideoTracks()[0]
      const size = track.getSettings()
      if (size.width && size.height) setResolution(`${size.width}x${size.height}`)
      setTestState('ok')
      setTestMessage(
        `Conectada: ${track.label || 'cámara local'}${
          size.width ? ` · ${size.width}×${size.height}` : ''
        }`,
      )
    } catch (err) {
      setTestState('error')
      setTestMessage(
        err instanceof Error
          ? `No se pudo abrir la cámara: ${err.message}`
          : 'No se pudo abrir la cámara de este equipo.',
      )
    }
  }

  /** Carga el flujo en una imagen: funciona con MJPEG y con capturas JPEG */
  const testHttpStream = () =>
    new Promise<void>((resolve, reject) => {
      const image = new Image()
      const started = performance.now()
      const timer = setTimeout(() => {
        image.src = ''
        reject(new Error('La cámara no respondió en 8 segundos.'))
      }, TEST_TIMEOUT_MS)

      image.onload = () => {
        clearTimeout(timer)
        if (image.naturalWidth) setResolution(`${image.naturalWidth}x${image.naturalHeight}`)
        setTestMessage(
          `Respondió en ${Math.round(performance.now() - started)} ms` +
            (image.naturalWidth ? ` · ${image.naturalWidth}×${image.naturalHeight}` : ''),
        )
        resolve()
      }
      image.onerror = () => {
        clearTimeout(timer)
        reject(
          new Error(
            'No se pudo cargar el video. Revisa la IP, que el equipo esté en la misma red y que la cámara no exija usuario y contraseña en el navegador.',
          ),
        )
      }
      image.src = streamUrl
    })

  const runTest = async () => {
    const invalid = validateCameraSource(draft)
    if (invalid) {
      setTestState('error')
      setTestMessage(invalid)
      return
    }

    setTestState('testing')
    setTestMessage('')
    setPreviewUrl('')

    if (draft.connectionType === 'device') {
      await testDeviceCamera()
      return
    }

    if (!source.browserPreview) {
      // RTSP y archivos de video no los abre el navegador: se verifican
      // corriendo el detector. Lo decimos en vez de fingir una prueba.
      setTestState('ok')
      setTestMessage(
        draft.connectionType === 'rtsp'
          ? 'Guardada para el detector de Python. El navegador no abre RTSP, así que la conexión se confirma cuando corras el comando del último paso.'
          : 'Archivo de video registrado. El detector lo abrirá al ejecutarse.',
      )
      return
    }

    try {
      await testHttpStream()
      setPreviewUrl(streamUrl)
      setTestState('ok')
    } catch (err) {
      setTestState('error')
      setTestMessage(err instanceof Error ? err.message : 'No se pudo conectar con la cámara.')
    }
  }

  const submit = async () => {
    setError('')
    setSaving(true)
    try {
      const lane = lanes.find((l) => l.id === laneId)
      const camera = await camerasService.register({
        name: name.trim() || `${source.label} · ${lane?.name ?? ''}`,
        laneId,
        laneName: lane?.name ?? '',
        streamUrl,
        resolution,
        connectionType: draft.connectionType,
        modelKey,
        username: draft.username || undefined,
        requiresPassword: !!draft.password || (!!draft.username && draft.connectionType === 'rtsp'),
        deviceLabel: devices[Number(draft.deviceIndex || '0')]?.label,
        source: 'python',
      })
      stopStream()
      onCreated(camera)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la cámara.')
    } finally {
      setSaving(false)
    }
  }

  const stepTitles = ['¿Cómo se conecta la cámara?', 'Datos de conexión', 'Carril y modelo']

  return (
    <Modal
      open
      onClose={() => {
        stopStream()
        onClose()
      }}
      title="Agregar cámara"
      description={`Paso ${step + 1} de 3 — ${stepTitles[step]}`}
      size="lg"
    >
      <div className="flex gap-1.5 mb-5" aria-hidden>
        {stepTitles.map((title, index) => (
          <span
            key={title}
            className={cn('h-1 flex-1 rounded-full', index <= step ? 'bg-primary' : 'bg-border')}
          />
        ))}
      </div>

      {/* Paso 1 — tipo de conexión */}
      {step === 0 && (
        <div className="space-y-2">
          {CAMERA_SOURCES.map((option) => {
            const Icon = SOURCE_ICONS[option.type]
            return (
              <button
                key={option.type}
                type="button"
                onClick={() => chooseType(option.type)}
                className="w-full flex items-start gap-3 p-3 rounded-lg border border-border text-left hover:border-primary hover:bg-primary/5 transition-colors"
              >
                <span className="h-9 w-9 rounded-lg bg-surface-muted text-primary flex items-center justify-center shrink-0">
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0">
                  <span className="flex items-center gap-2 flex-wrap">
                    <span className="font-medium text-ink text-sm">{option.label}</span>
                    <Badge variant={option.browserPreview ? 'success' : 'neutral'}>
                      {option.browserPreview ? 'Se prueba aquí' : 'Solo con Python'}
                    </Badge>
                  </span>
                  <span className="block text-xs text-text-secondary mt-0.5">
                    {option.description}
                  </span>
                  <span className="block text-[11px] text-text-secondary/80 font-mono mt-1">
                    {option.example}
                  </span>
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Paso 2 — datos y prueba de conexión */}
      {step === 1 && (
        <div className="space-y-4">
          {source.note && <Alert variant="info">{source.note}</Alert>}

          {draft.connectionType === 'device' && (
            <>
              <Select
                label="Cámara del equipo"
                value={draft.deviceIndex}
                onChange={(e) => setDraft({ ...draft, deviceIndex: e.target.value })}
                options={
                  devices.length > 0
                    ? devices.map((device, index) => ({
                        value: String(index),
                        label: `${index} · ${device.label || `Cámara ${index + 1}`}`,
                      }))
                    : [{ value: '0', label: '0 · primera cámara' }]
                }
                hint="El detector de Python usa este mismo número en --source."
              />
              {devices.length === 0 && (
                <p className="text-xs text-text-secondary">
                  Si la lista sale vacía, el navegador todavía no tiene permiso para ver tus
                  cámaras. Pulsa "Probar conexión" y acepta el permiso.
                </p>
              )}
            </>
          )}

          {draft.connectionType === 'file' && (
            <Input
              label="Ruta del archivo de video"
              value={draft.filePath}
              onChange={(e) => setDraft({ ...draft, filePath: e.target.value })}
              placeholder="parking_test.mp4"
              hint="Relativa a la carpeta vision/, o una ruta completa."
            />
          )}

          {(draft.connectionType === 'ip' ||
            draft.connectionType === 'phone' ||
            draft.connectionType === 'rtsp') && (
            <>
              <div className="grid sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <Input
                    label="Dirección IP o host"
                    value={draft.host}
                    onChange={(e) => setDraft({ ...draft, host: e.target.value })}
                    placeholder="192.168.1.50"
                  />
                </div>
                <Input
                  label="Puerto"
                  value={draft.port}
                  onChange={(e) => setDraft({ ...draft, port: e.target.value })}
                  placeholder={DEFAULT_PORTS[draft.connectionType]}
                />
              </div>
              <Input
                label="Ruta del flujo"
                value={draft.path}
                onChange={(e) => setDraft({ ...draft, path: e.target.value })}
                placeholder={DEFAULT_PATHS[draft.connectionType]}
                hint="Cada marca usa la suya; viene en el manual de la cámara."
              />
              <div className="grid sm:grid-cols-2 gap-3">
                <Input
                  label="Usuario (opcional)"
                  value={draft.username}
                  onChange={(e) => setDraft({ ...draft, username: e.target.value })}
                  placeholder="admin"
                />
                <Input
                  label="Contraseña (opcional)"
                  type="password"
                  value={draft.password}
                  onChange={(e) => setDraft({ ...draft, password: e.target.value })}
                  hint="No se guarda en la base de datos."
                />
              </div>
            </>
          )}

          <div className="rounded-lg bg-surface-muted p-3">
            <p className="text-[11px] text-text-secondary mb-1">Flujo que se va a registrar</p>
            <p className="font-mono text-xs text-ink break-all">{streamUrl || '—'}</p>
          </div>

          {(draft.connectionType === 'device' || previewUrl) && (
            <div className="relative rounded-lg overflow-hidden bg-black aspect-video">
              {/* eslint-disable-next-line jsx-a11y/media-has-caption */}
              <video
                ref={videoRef}
                muted
                playsInline
                className={cn(
                  'w-full h-full object-contain',
                  draft.connectionType === 'device' ? '' : 'hidden',
                )}
              />
              {previewUrl && (
                <img src={previewUrl} alt="Vista previa de la cámara" className="w-full h-full object-contain" />
              )}
            </div>
          )}

          {testState !== 'idle' && (
            <Alert
              variant={testState === 'ok' ? 'success' : testState === 'error' ? 'danger' : 'info'}
            >
              {testState === 'testing' ? 'Probando la conexión…' : testMessage}
            </Alert>
          )}

          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(0)}>
              Atrás
            </Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={runTest} loading={testState === 'testing'}>
                {testState === 'ok' ? <Check className="h-4 w-4" /> : <Wifi className="h-4 w-4" />}
                Probar conexión
              </Button>
              <Button onClick={() => setStep(2)} disabled={testState !== 'ok'}>
                Continuar
              </Button>
            </div>
          </div>

          {testState === 'error' && draft.connectionType !== 'device' && (
            <p className="text-xs text-text-secondary">
              Si la cámara solo publica RTSP, vuelve atrás y elige "Cámara IP o DVR (RTSP)": el
              detector de Python sí puede abrirla aunque el navegador no.
            </p>
          )}
        </div>
      )}

      {/* Paso 3 — carril, nombre y modelo */}
      {step === 2 && (
        <div className="space-y-4">
          <Input
            label="Nombre de la cámara"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Cámara Heroínas Norte"
          />
          <Select
            label="Carril que monitorea"
            value={laneId}
            onChange={(e) => setLaneId(e.target.value)}
            options={lanes.map((lane) => ({ value: lane.id, label: lane.name }))}
          />
          <Select
            label="Modelo de detección"
            value={modelKey}
            onChange={(e) => setModelKey(e.target.value)}
            options={modelsFor('python').map((m) => ({ value: m.key, label: m.label }))}
          />

          <div className="rounded-lg border border-border p-3 space-y-1.5">
            <div className="flex items-center gap-2 flex-wrap">
              <Badge variant={model.kind === 'oriented' ? 'success' : 'neutral'}>
                {model.kind === 'oriented'
                  ? 'Detecta vehículos torcidos'
                  : model.kind === 'occupancy'
                    ? 'Cajón libre / ocupado'
                    : 'Detecta vehículos'}
              </Badge>
              {model.size && <span className="text-[11px] text-text-secondary">{model.size}</span>}
            </div>
            <p className="text-xs text-text-secondary">{model.description}</p>
            <p className="text-[11px] text-text-secondary">Entrenado con: {model.trainedOn}</p>
            {!model.autoDownload && (
              <Alert variant="warning">
                Estos pesos no vienen con el proyecto: descárgalos y pásalos con{' '}
                <code className="font-mono">--model ruta/al/archivo.pt</code>. El procedimiento está
                en el manual técnico.
              </Alert>
            )}
          </div>

          <div>
            <p className="text-xs text-text-secondary mb-1">
              Comando para poner en marcha esta cámara:
            </p>
            <pre className="p-2 rounded-lg bg-surface-muted text-[11px] overflow-x-auto text-ink">
{detectorCommand({
  streamUrl,
  connectionType: draft.connectionType,
  laneId,
  cameraId: '(se asigna al guardar)',
  username: draft.username || undefined,
  requiresPassword: !!draft.password,
  modelWeights: model.weights,
  confidenceThreshold: settings.confidenceThreshold,
  overlapThreshold: settings.overlapThreshold,
  angleToleranceDeg: model.kind === 'oriented' ? settings.angleToleranceDeg : undefined,
})}
            </pre>
          </div>

          {error && (
            <Alert variant="danger">
              <span className="flex items-center gap-2">
                <X className="h-4 w-4" /> {error}
              </span>
            </Alert>
          )}

          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(1)}>
              Atrás
            </Button>
            <Button onClick={submit} loading={saving} disabled={!laneId}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CameraIcon className="h-4 w-4" />}
              Registrar cámara
            </Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
