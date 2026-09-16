import { Link } from 'react-router-dom'
import { Camera, Wifi, WifiOff, Video } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { CameraStatusBadge } from '../components/ui/StatusBadge'
import { Card } from '../components/ui/Card'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { MOCK_CAMERAS } from '../mock/data'
import { formatDate } from '../utils/cn'

export function CamerasPage() {
  const cameras = MOCK_CAMERAS

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Cámaras"
        description="Monitoreo de cámaras y estado de procesamiento de visión artificial."
        action={
          <Link to="/cameras/connect">
            <Button>
              <Video className="h-4 w-4" /> Conectar cámara cercana
            </Button>
          </Link>
        }
      />

      <Alert variant="info" title="Cómo activar la detección real" className="mb-4">
        Esta pantalla todavía muestra cámaras de demostración. La detección real
        (YOLOv8) corre como un script aparte en <code>vision/detect.py</code>, no
        dentro de esta app web. Para activarla: 1) instala las dependencias con{' '}
        <code>pip install -r vision/requirements.txt</code> dentro de la carpeta{' '}
        <code>vision/</code>, 2) coloca tu clave de cuenta de servicio de Firebase
        como <code>vision/serviceAccountKey.json</code>, y 3) corre{' '}
        <code>python detect.py --source 0 --lane-id lane-001 --display</code> (o
        con <code>--source ruta\video.mp4</code> para usar un video en vez de la
        cámara). Mientras ese script corre, los espacios del carril indicado se
        actualizan en tiempo real — puedes verlo en el Mapa o en el detalle del
        carril. Instrucciones completas en <code>vision/README.md</code>.
      </Alert>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {cameras.map((camera) => (
          <Card key={camera.id} hover>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div
                  className={`h-10 w-10 rounded-lg flex items-center justify-center ${
                    camera.status === 'online'
                      ? 'bg-primary/10 text-primary'
                      : camera.status === 'offline'
                        ? 'bg-danger/10 text-danger'
                        : 'bg-black/5 text-ink'
                  }`}
                >
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-ink text-sm">{camera.name}</h3>
                  <p className="text-xs text-text-secondary">{camera.laneName}</p>
                </div>
              </div>
              <CameraStatusBadge status={camera.status} />
            </div>

            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-text-secondary">ID</dt>
                <dd className="font-mono text-xs">{camera.id}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-secondary">Última conexión</dt>
                <dd className="text-xs">
                  {camera.lastConnection ? formatDate(camera.lastConnection) : '—'}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-secondary">Espacios detectados</dt>
                <dd>{camera.detectedSpaces ?? '—'}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-text-secondary">Procesamiento</dt>
                <dd className="text-xs">{camera.processingStatus ?? '—'}</dd>
              </div>
            </dl>

            {/* Placeholder para frame — no simular imagen real */}
            <div className="mt-4 h-32 rounded-lg bg-surface-muted border border-dashed border-border flex flex-col items-center justify-center text-text-secondary">
              {camera.status === 'online' ? (
                <>
                  <Wifi className="h-5 w-5 mb-1" />
                  <span className="text-xs">Frame disponible cuando el backend lo proporcione</span>
                </>
              ) : (
                <>
                  <WifiOff className="h-5 w-5 mb-1 text-danger" />
                  <span className="text-xs">Sin frame disponible</span>
                </>
              )}
            </div>
          </Card>
        ))}
      </div>

      {cameras.length === 0 && (
        <EmptyState
          icon={<Camera className="h-7 w-7" />}
          title="No hay cámaras registradas"
          description="Las cámaras aparecerán aquí cuando estén configuradas en el sistema."
        />
      )}
    </div>
  )
}
