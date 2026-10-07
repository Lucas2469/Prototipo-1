import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle, Eye } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { Tabs } from '../components/ui/Tabs'
import { MISPLACED_DISCLAIMER } from '../config/app'
import { MISPLACED_LABELS } from '../core/vision'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useAllSpaces, useMisplacedReports, useScopedLanes } from '../hooks/useLiveData'
import { misplacedService } from '../services/misplaced.service'
import type { MisplacedType, MisplacedVehicleReport, MisplacedVehicleStatus, ParkingSpace } from '../types'
import { formatDate } from '../utils/cn'

const STATUS = {
  pending: { label: 'Pendiente', variant: 'warning' as const },
  reviewed: { label: 'Revisado', variant: 'primary' as const },
  resolved: { label: 'Resuelto', variant: 'neutral' as const },
}

/** Reconstrucción de la captura: regiones del carril + caja del vehículo */
function Snapshot({ report, spaces }: { report: MisplacedVehicleReport; spaces: ParkingSpace[] }) {
  const rois = spaces.filter((s) => s.laneId === report.laneId && s.roi)

  if (!report.box) {
    return (
      <div className="h-full w-full bg-surface-muted flex items-center justify-center text-xs text-text-secondary text-center px-2">
        Captura disponible cuando la detección incluya la posición del vehículo
      </div>
    )
  }

  return (
    <svg viewBox="0 0 160 90" className="h-full w-full bg-[#2f3439]" role="img" aria-label="Posición detectada del vehículo">
      {rois.map((space) => (
        <rect
          key={space.id}
          x={space.roi!.x * 160}
          y={space.roi!.y * 90}
          width={space.roi!.w * 160}
          height={space.roi!.h * 90}
          fill="none"
          stroke="#e5e7eb"
          strokeOpacity={0.5}
          strokeWidth={0.6}
        />
      ))}
      <rect
        x={report.box.x * 160}
        y={report.box.y * 90}
        width={report.box.w * 160}
        height={report.box.h * 90}
        rx={2}
        fill="#d0161d"
        fillOpacity={0.35}
        stroke="#d0161d"
        strokeWidth={1.2}
      />
    </svg>
  )
}

export function MisplacedVehiclesPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const lanes = useScopedLanes()
  const reports = useMisplacedReports()
  const spaces = useAllSpaces()
  const [tab, setTab] = useState('pending')
  const [laneFilter, setLaneFilter] = useState('all')
  const [notes, setNotes] = useState<Record<string, string>>({})

  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes])
  const scoped = useMemo(
    () => reports.filter((r) => laneIds.includes(r.laneId)),
    [reports, laneIds],
  )
  const filtered = scoped.filter(
    (r) => (tab === 'all' || r.status === tab) && (laneFilter === 'all' || r.laneId === laneFilter),
  )

  const update = async (report: MisplacedVehicleReport, status: MisplacedVehicleStatus) => {
    try {
      await misplacedService.setStatus(
        report.id,
        status,
        user?.displayName ?? 'Administrador',
        notes[report.id] ?? report.notes,
      )
      toast(status === 'resolved' ? 'Reporte resuelto.' : 'Reporte marcado como revisado.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar el reporte.', 'error')
    }
  }

  const count = (status: MisplacedVehicleStatus) => scoped.filter((r) => r.status === status).length

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Vehículos mal estacionados"
        description="Detección de uso indebido de los espacios mediante visión artificial."
        action={
          <Select
            value={laneFilter}
            onChange={(e) => setLaneFilter(e.target.value)}
            options={[
              { value: 'all', label: 'Todos los carriles' },
              ...lanes.map((l) => ({ value: l.id, label: l.name })),
            ]}
            aria-label="Filtrar por carril"
          />
        }
      />

      <Alert variant="warning" className="mb-4">{MISPLACED_DISCLAIMER}</Alert>

      <Tabs
        className="mb-4 w-fit"
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: 'pending', label: 'Pendientes', count: count('pending') },
          { id: 'reviewed', label: 'Revisados', count: count('reviewed') },
          { id: 'resolved', label: 'Resueltos', count: count('resolved') },
          { id: 'all', label: 'Todos', count: scoped.length },
        ]}
      />

      <div className="space-y-4">
        {filtered.map((report) => (
          <Card key={report.id} hover>
            <div className="flex flex-col md:flex-row gap-4">
              <div className="h-40 md:w-64 rounded-lg overflow-hidden border border-border shrink-0">
                <Snapshot report={report} spaces={spaces} />
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div>
                    <h3 className="font-semibold text-ink flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-danger" />
                      {MISPLACED_LABELS[report.type as MisplacedType] ?? report.type}
                    </h3>
                    <p className="text-sm text-text-secondary">
                      {report.laneName} · Espacio {report.spaceLabel}
                      {report.angleDeltaDeg
                        ? ` · desviado ${Math.round(report.angleDeltaDeg)}° del cajón`
                        : ''}
                    </p>
                  </div>
                  <Badge variant={STATUS[report.status].variant}>{STATUS[report.status].label}</Badge>
                </div>

                <dl className="grid sm:grid-cols-4 gap-x-4 gap-y-2 text-sm">
                  <div>
                    <dt className="text-text-secondary text-xs">Detectado</dt>
                    <dd className="text-ink">{formatDate(report.detectedAt)}</dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary text-xs">Cámara</dt>
                    <dd className="font-mono text-xs text-ink">{report.cameraId}</dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary text-xs">Confianza</dt>
                    <dd className="text-ink">
                      {report.confidence ? `${Math.round(report.confidence * 100)}%` : '—'}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-text-secondary text-xs">Revisado por</dt>
                    <dd className="text-ink">{report.reviewedBy ?? '—'}</dd>
                  </div>
                </dl>

                {report.status !== 'resolved' ? (
                  <div className="flex flex-col sm:flex-row gap-2 mt-4">
                    <input
                      value={notes[report.id] ?? report.notes ?? ''}
                      onChange={(e) => setNotes((n) => ({ ...n, [report.id]: e.target.value }))}
                      placeholder="Observación para la gestión interna (opcional)"
                      className="flex-1 h-9 px-3 rounded-lg border border-border bg-surface text-ink text-sm focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
                    />
                    {report.status === 'pending' && (
                      <Button size="sm" variant="outline" onClick={() => update(report, 'reviewed')}>
                        <Eye className="h-3.5 w-3.5" />
                        Marcar revisado
                      </Button>
                    )}
                    <Button size="sm" onClick={() => update(report, 'resolved')}>
                      <CheckCircle className="h-3.5 w-3.5" />
                      Resolver
                    </Button>
                  </div>
                ) : (
                  report.notes && (
                    <p className="text-sm text-text-secondary mt-3">Observación: {report.notes}</p>
                  )
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      {filtered.length === 0 && (
        <EmptyState
          icon={<AlertTriangle className="h-7 w-7" />}
          title="Sin reportes"
          description="No hay reportes en esta categoría. Los genera el detector cuando un vehículo invade dos espacios, queda fuera del cajón o se detiene en doble fila."
        />
      )}
    </div>
  )
}
