import { Camera, Wifi, WifiOff } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { CameraStatusBadge } from '../components/ui/StatusBadge'
import { Card } from '../components/ui/Card'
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
      />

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
                        : 'bg-warning/10 text-warning'
                  }`}
                >
                  <Camera className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-dark text-sm">{camera.name}</h3>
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
            <div className="mt-4 h-32 rounded-lg bg-surface-muted border border-dashed border-gray-200 flex flex-col items-center justify-center text-text-secondary">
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
