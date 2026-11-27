import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { ArrowLeft, Download, Plug, RefreshCw, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { ErrorState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { StatCard } from '../components/ui/StatCard'
import { CameraStatusBadge, StatusBadge } from '../components/ui/StatusBadge'
import { RoiEditor } from '../components/vision/RoiEditor'
import {
  detectorCommand,
  displayStreamUrl,
  getCameraSource,
  inferConnectionType,
} from '../core/cameraSources'
import { getModel, modelsFor } from '../core/models'
import { viewFor } from '../core/spaceViews'
import { stripCredentials } from '../core/cameraUrls'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useCameras, useLaneSpaces, useLanes, useSettings } from '../hooks/useLiveData'
import { camerasService } from '../services/cameras.service'
import { lanesService } from '../services/lanes.service'
import { downloadFile, formatDate, formatRelative } from '../utils/cn'

/** Diagnóstico y mapeo de espacios de una cámara (perfil, módulos 5.2 y 5.4) */
export function CameraMappingPage() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { user } = useAuth()
  const { toast } = useToast()
  const cameras = useCameras()
  const lanes = useLanes()
  const settings = useSettings()

  const camera = cameras.find((c) => c.id === id)
  const lane = lanes.find((l) => l.id === camera?.laneId)
  const spaces = useLaneSpaces(camera?.laneId)
  const cameraNames = useMemo(
    () => Object.fromEntries(cameras.map((c) => [c.id, c.name])),
    [cameras],
  )

  if (!camera) {
    return (
      <ErrorState
        title="Cámara no encontrada"
        message="La cámara no existe o fue eliminada."
        onRetry={() => navigate('/cameras')}
      />
    )
  }

  // Cajones que ve esta cámara (como dueña o con una vista adicional)
  const mapped = spaces.filter((s) => (s.cameraId === camera.id || !!s.views?.[camera.id]) && !!viewFor(s, camera.id))
  const diagnostics = camera.diagnostics ?? {}
  const model = getModel(camera.modelKey)
  const connection = getCameraSource(inferConnectionType(camera.streamUrl, camera.connectionType))

  const exportDetectorConfig = () => {
    const config = {
      camera_id: camera.id,
      lane_id: camera.laneId,
      // Sin usuario ni contraseña: el detector los lee de la PC con --camera-id
      stream_url: stripCredentials(camera.streamUrl ?? '') || camera.streamUrl || '',
      connection_type: camera.connectionType ?? 'ip',
      model: model.weights,
      model_kind: model.kind,
      interval_seconds: settings.refreshIntervalSeconds,
      confidence_threshold: settings.confidenceThreshold,
      overlap_threshold: settings.overlapThreshold,
      angle_tolerance_deg: settings.angleToleranceDeg,
      spaces: mapped
        .sort((a, b) => a.number - b.number)
        .map((space) => ({ space_id: space.id, label: space.label, roi: viewFor(space, camera.id)?.roi, polygon: viewFor(space, camera.id)?.polygon })),
    }
    downloadFile(
      `detector-${camera.id}.json`,
      JSON.stringify(config, null, 2),
      'application/json;charset=utf-8',
    )
    toast('Configuración exportada para vision/detect.py', 'success')
  }

  return (
    <div className="animate-fade-in">
      <Link to="/cameras" className="inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-primary mb-4">
        <ArrowLeft className="h-4 w-4" />
        Volver a cámaras
      </Link>

      <PageHeader
        title={camera.name}
        description={`${camera.laneName} · ${camera.processingStatus ?? 'Sin actividad reciente'}`}
        action={<CameraStatusBadge status={camera.status} className="self-center" />}
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Espacios mapeados"
          value={`${mapped.length}/${spaces.length}`}
          subtitle={mapped.length === 0 ? 'Sin mapeo: la detección no escribe estados' : 'Detección por espacio'}
          accent={mapped.length === 0 ? 'danger' : 'primary'}
        />
        <StatCard title="FPS de procesamiento" value={diagnostics.fps?.toFixed(1) ?? '—'} />
        <StatCard title="Tiempo de inferencia" value={diagnostics.inferenceMs ? `${diagnostics.inferenceMs} ms` : '—'} />
        <StatCard title="Último latido" value={formatRelative(diagnostics.lastHeartbeat ?? camera.lastConnection)} />
      </div>

      {mapped.length === 0 && (
        <Alert variant="warning" title="Este carril aún no tiene regiones definidas" className="mb-4">
          Mientras no las definas, el detector cuenta vehículos totales y marca los primeros espacios
          como ocupados. Al mapearlos, cada cajón se evalúa por separado y se pueden detectar vehículos
          mal estacionados.
        </Alert>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <Card>
            <CardHeader
              title="Mapeo de espacios"
              description={`Define qué región del encuadre ocupa cada espacio de ${lane?.name ?? 'este carril'}.`}
              action={
                <Button size="sm" variant="outline" onClick={exportDetectorConfig} disabled={mapped.length === 0}>
                  <Download className="h-3.5 w-3.5" />
                  Exportar configuración
                </Button>
              }
            />
            <RoiEditor
              key={camera.id}
              cameraId={camera.id}
              spaces={spaces}
              cameraNames={cameraNames}
              showAngle={model.kind === 'oriented'}
              onSave={async (mapping) => {
                try {
                  await lanesService.saveSpaceMapping(camera.id, mapping, user?.displayName)
                  await camerasService.update(camera.id, {
                    detectedSpaces: mapping.filter((m) => m.roi).length,
                  })
                  toast('Mapeo guardado. El detector lo usará en su próximo ciclo.', 'success')
                } catch (error) {
                  toast(error instanceof Error ? error.message : 'No se pudo guardar el mapeo.', 'error')
                }
              }}
            />
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Conexión" />
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-2">
                <dt className="text-text-secondary">Tipo</dt>
                <dd className="text-ink text-right text-xs">{connection.label}</dd>
              </div>
              <div>
                <dt className="text-text-secondary text-xs">Flujo de video</dt>
                <dd className="font-mono text-xs break-all text-ink">
                  {displayStreamUrl(camera.streamUrl, camera.username)}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-secondary">Origen</dt>
                <dd className="text-ink">{camera.source === 'browser' ? 'Navegador' : 'Python'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-secondary">Última conexión</dt>
                <dd className="text-ink">{camera.lastConnection ? formatDate(camera.lastConnection) : '—'}</dd>
              </div>
              {camera.offlineSince && (
                <div className="flex justify-between text-danger">
                  <dt>Sin conexión desde</dt>
                  <dd>{formatRelative(camera.offlineSince)}</dd>
                </div>
              )}
            </dl>

            {camera.source !== 'browser' && (
              <div className="mt-4 space-y-2">
                <Select
                  label="Modelo de detección"
                  value={model.key}
                  options={modelsFor('python', camera.modelKey).map((m) => ({ value: m.key, label: m.label }))}
                  onChange={async (event) => {
                    const next = getModel(event.target.value)
                    await camerasService.update(camera.id, {
                      modelKey: next.key,
                      model: next.label,
                    })
                    toast(
                      next.kind === 'oriented'
                        ? 'Modelo orientado activado: el detector avisará cuando un vehículo quede torcido.'
                        : 'Modelo actualizado. Reinicia el detector para que lo cargue.',
                      'success',
                    )
                  }}
                />
                <div className="flex items-center gap-2 flex-wrap">
                  <Badge variant={model.kind === 'oriented' ? 'success' : 'neutral'}>
                    {model.kind === 'oriented'
                      ? 'Detecta vehículos torcidos'
                      : model.kind === 'occupancy'
                        ? 'Cajón libre / ocupado'
                        : 'Detecta vehículos'}
                  </Badge>
                  <span className="text-xs text-text-secondary">{model.trainedOn}</span>
                </div>
                <p className="text-xs text-text-secondary">{model.description}</p>
                {!model.autoDownload && (
                  <Alert variant="warning">
                    Estos pesos no se descargan solos: consíguelos y pásalos con{' '}
                    <code className="font-mono">--model</code> (ver manual técnico).
                  </Alert>
                )}
              </div>
            )}

            <div className="grid gap-2 mt-5">
              <Button
                variant="outline"
                onClick={async () => {
                  await camerasService.setStatus(camera.id, 'processing', 'Esperando al detector…')
                  toast('Estado reiniciado: esperando el próximo latido del detector.', 'info')
                }}
              >
                <RefreshCw className="h-4 w-4" />
                Reiniciar estado
              </Button>
              <Button
                variant="ghost"
                className="text-danger"
                onClick={async () => {
                  await camerasService.remove(camera.id)
                  toast('Cámara eliminada.', 'success')
                  navigate('/cameras')
                }}
              >
                <Trash2 className="h-4 w-4" />
                Eliminar cámara
              </Button>
            </div>
          </Card>

          <Card>
            <CardHeader title="Cómo conectar el detector" />
            <p className="text-xs text-text-secondary mb-2">
              Desde la carpeta <code className="font-mono">vision/</code> del proyecto:
            </p>
            <pre className="p-2 rounded-lg bg-surface-muted text-xs overflow-x-auto text-ink">
{detectorCommand({
  streamUrl: camera.streamUrl,
  connectionType: camera.connectionType,
  laneId: camera.laneId,
  cameraId: camera.id,
  username: camera.username,
  requiresPassword: camera.requiresPassword,
  modelWeights: model.weights,
  confidenceThreshold: settings.confidenceThreshold,
  overlapThreshold: settings.overlapThreshold,
  angleToleranceDeg: model.kind === 'oriented' ? settings.angleToleranceDeg : undefined,
})}
            </pre>
            {camera.requiresPassword && (
              <p className="text-xs text-text-secondary mt-2">
                La contraseña no va en el comando ni en la base de datos: el detector la lee de esta PC. Se guarda
                al probar la conexión con el asistente de cámaras abierto («Agregar cámara»).
              </p>
            )}
            <p className="text-xs text-text-secondary mt-2 flex items-start gap-1.5">
              <Plug className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              También puedes usar la detección del navegador desde{' '}
              <Link to="/cameras/connect" className="text-primary">Conectar cámara</Link>.
            </p>
          </Card>

          <Card>
            <CardHeader title="Estado por espacio" />
            <ul className="grid grid-cols-2 gap-2 max-h-64 overflow-y-auto">
              {spaces.map((space) => (
                <li
                  key={space.id}
                  className="flex items-center justify-between gap-2 rounded-lg bg-surface-muted px-2.5 py-1.5"
                >
                  <span className="text-xs font-semibold text-ink">{space.label}</span>
                  <span className="flex items-center gap-1.5">
                    <StatusBadge status={space.status} showIcon={false} />
                    {space.confidence !== undefined && (
                      <span className="text-xs text-text-secondary tabular-nums">
                        {Math.round(space.confidence * 100)}%
                      </span>
                    )}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </div>
    </div>
  )
}
