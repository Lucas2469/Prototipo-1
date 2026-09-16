import { AlertTriangle } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Badge } from '../components/ui/Badge'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { MOCK_MISPLACED_VEHICLES } from '../mock/data'
import { formatDate } from '../utils/cn'

const statusConfig = {
  pending: { label: 'Pendiente', variant: 'warning' as const },
  reviewed: { label: 'Revisado', variant: 'primary' as const },
  resolved: { label: 'Resuelto', variant: 'neutral' as const },
}

export function MisplacedVehiclesPage() {
  const reports = MOCK_MISPLACED_VEHICLES

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Vehículos mal estacionados"
        description="Reportes informativos generados por el módulo de visión artificial. No constituyen multas ni sanciones oficiales."
      />

      <div className="p-3 mb-4 rounded-lg bg-warning/10 border border-warning/20 text-sm text-dark flex items-start gap-2">
        <AlertTriangle className="h-4 w-4 text-warning shrink-0 mt-0.5" />
        <p>
          Estos reportes son únicamente informativos. No representan infracciones oficiales ni actos administrativos.
        </p>
      </div>

      <div className="space-y-4">
        {reports.map((report) => {
          const status = statusConfig[report.status]
          return (
            <Card key={report.id} hover>
              <div className="flex flex-col sm:flex-row gap-4">
                <div className="h-32 sm:w-48 rounded-lg bg-surface-muted border border-dashed border-gray-200 flex items-center justify-center text-text-secondary shrink-0">
                  <span className="text-xs text-center px-2">
                    Imagen disponible cuando el backend la proporcione
                  </span>
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-start justify-between gap-2 mb-2">
                    <div>
                      <h3 className="font-semibold text-dark">{report.type}</h3>
                      <p className="text-sm text-text-secondary">
                        {report.laneName} · Espacio {report.spaceLabel}
                      </p>
                    </div>
                    <Badge variant={status.variant}>{status.label}</Badge>
                  </div>
                  <dl className="grid sm:grid-cols-2 gap-x-4 gap-y-2 text-sm mt-3">
                    <div>
                      <dt className="text-text-secondary">Fecha y hora</dt>
                      <dd>{formatDate(report.detectedAt)}</dd>
                    </div>
                    <div>
                      <dt className="text-text-secondary">Cámara</dt>
                      <dd className="font-mono text-xs">{report.cameraId}</dd>
                    </div>
                    {report.confidence !== undefined && (
                      <div>
                        <dt className="text-text-secondary">Confianza de detección</dt>
                        <dd>{Math.round(report.confidence * 100)}%</dd>
                      </div>
                    )}
                  </dl>
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {reports.length === 0 && (
        <EmptyState
          icon={<AlertTriangle className="h-7 w-7" />}
          title="Sin reportes"
          description="No hay vehículos mal estacionados detectados."
        />
      )}
    </div>
  )
}
