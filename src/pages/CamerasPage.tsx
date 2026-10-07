import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Activity, Camera, Gauge, Plus, Video, Wifi, WifiOff } from 'lucide-react'
import { AddCameraWizard } from '../components/cameras/AddCameraWizard'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { StatCard } from '../components/ui/StatCard'
import { CameraStatusBadge } from '../components/ui/StatusBadge'
import { displayStreamUrl, getCameraSource, inferConnectionType } from '../core/cameraSources'
import { getModel } from '../core/models'
import { useToast } from '../contexts/ToastContext'
import { useAllSpaces, useCameras, useScopedLanes, useSettings } from '../hooks/useLiveData'
import { camerasService, isCameraStale } from '../services/cameras.service'
import { formatDate, formatRelative } from '../utils/cn'

/** Panel de cámaras y diagnóstico de conexión (perfil, módulo 5.2) */
export function CamerasPage() {
  const lanes = useScopedLanes()
  const cameras = useCameras()
  const spaces = useAllSpaces()
  const settings = useSettings()
  const navigate = useNavigate()
  const { toast } = useToast()
  const [registering, setRegistering] = useState(false)

  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes])
  const scoped = useMemo(
    () => cameras.filter((camera) => laneIds.includes(camera.laneId)),
    [cameras, laneIds],
  )

  // Marca offline las cámaras que dejaron de enviar latidos
  useEffect(() => {
    if (scoped.length === 0) return
    const check = () => void camerasService.checkStale(scoped)
    check()
    const timer = setInterval(check, 45000)
    return () => clearInterval(timer)
  }, [scoped])

  const online = scoped.filter((c) => c.status === 'online')
  const average = (values: number[]) =>
    values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Cámaras"
        description="Estado de conexión y mapeo de las cámaras que alimentan la detección."
        action={
          <>
            <Link to="/cameras/connect">
              <Button variant="outline">
                <Video className="h-4 w-4" />
                Conectar cámara cercana
              </Button>
            </Link>
            <Button onClick={() => setRegistering(true)} disabled={lanes.length === 0}>
              <Plus className="h-4 w-4" />
              Agregar cámara
            </Button>
          </>
        }
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard title="En línea" value={online.length} accent="primary" icon={<Wifi className="h-5 w-5" />} />
        <StatCard
          title="Desconectadas"
          value={scoped.filter((c) => c.status === 'offline').length}
          accent="danger"
          icon={<WifiOff className="h-5 w-5" />}
        />
        <StatCard
          title="FPS promedio"
          value={average(online.map((c) => c.diagnostics?.fps ?? 0)).toFixed(1)}
          icon={<Activity className="h-5 w-5" />}
        />
        <StatCard
          title="Latencia promedio"
          value={`${Math.round(average(online.map((c) => c.diagnostics?.latencyMs ?? 0)))} ms`}
          icon={<Gauge className="h-5 w-5" />}
        />
      </div>

      {scoped.length === 0 ? (
        <EmptyState
          icon={<Camera className="h-7 w-7" />}
          title="No hay cámaras registradas"
          description="Agrega una cámara: webcam del equipo, un teléfono en la misma red Wi-Fi, una cámara IP o un DVR por RTSP. El asistente prueba la conexión antes de guardarla."
          action={lanes.length > 0 ? { label: 'Agregar cámara', onClick: () => setRegistering(true) } : undefined}
        />
      ) : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {scoped.map((camera) => {
            const mapped = spaces.filter((s) => s.cameraId === camera.id && s.roi).length
            const stale = isCameraStale(camera)
            return (
              <Card key={camera.id} hover>
                <div className="flex items-start justify-between gap-3 mb-4">
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-10 w-10 rounded-lg flex items-center justify-center shrink-0 ${
                        camera.status === 'online'
                          ? 'bg-primary/10 text-primary'
                          : camera.status === 'offline'
                            ? 'bg-danger/10 text-danger'
                            : 'bg-surface-muted text-text-secondary'
                      }`}
                    >
                      <Camera className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <h3 className="font-semibold text-ink text-sm truncate">{camera.name}</h3>
                      <p className="text-xs text-text-secondary truncate">{camera.laneName}</p>
                    </div>
                  </div>
                  <CameraStatusBadge status={camera.status} />
                </div>

                <dl className="space-y-2 text-sm">
                  <div className="flex justify-between">
                    <dt className="text-text-secondary">Espacios mapeados</dt>
                    <dd className={mapped === 0 ? 'text-danger' : 'text-ink'}>
                      {mapped === 0 ? 'Sin mapeo' : mapped}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-secondary">Último latido</dt>
                    <dd className="text-xs text-ink">
                      {formatRelative(camera.diagnostics?.lastHeartbeat ?? camera.lastConnection)}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="text-text-secondary">FPS</dt>
                    <dd className="text-ink tabular-nums">{camera.diagnostics?.fps?.toFixed(1) ?? '—'}</dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-secondary">Conexión</dt>
                    <dd className="text-ink text-right text-xs">
                      {getCameraSource(inferConnectionType(camera.streamUrl, camera.connectionType)).label}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-secondary shrink-0">Flujo</dt>
                    <dd className="font-mono text-[11px] text-ink truncate" title={camera.streamUrl}>
                      {displayStreamUrl(camera.streamUrl, camera.username)}
                    </dd>
                  </div>
                  <div className="flex justify-between gap-2">
                    <dt className="text-text-secondary">Modelo</dt>
                    <dd className="text-right">
                      <Badge variant={getModel(camera.modelKey).kind === 'oriented' ? 'success' : 'neutral'}>
                        {camera.modelKey ?? camera.model ?? 'yolov8n'}
                      </Badge>
                    </dd>
                  </div>
                </dl>

                {stale && camera.status !== 'offline' && (
                  <Alert variant="warning" className="mt-3">
                    Sin latidos recientes: se marcará como desconectada.
                  </Alert>
                )}

                <p className="text-[11px] text-text-secondary mt-3">
                  {camera.lastConnection ? `Última conexión: ${formatDate(camera.lastConnection)}` : 'Nunca conectada'}
                </p>

                <Link
                  to={`/cameras/${camera.id}`}
                  className="mt-3 flex h-9 items-center justify-center rounded-lg border border-border text-xs font-medium text-ink hover:border-primary hover:text-primary"
                >
                  Diagnóstico y mapeo de espacios
                </Link>
              </Card>
            )
          })}
        </div>
      )}

      {registering && (
        <AddCameraWizard
          lanes={lanes}
          settings={settings}
          onClose={() => setRegistering(false)}
          onCreated={(camera) => {
            setRegistering(false)
            toast('Cámara registrada. Ahora define el mapeo de sus espacios.', 'success')
            navigate(`/cameras/${camera.id}`)
          }}
        />
      )}
    </div>
  )
}
