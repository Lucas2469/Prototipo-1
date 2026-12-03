import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle, Eye, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { ConfirmDialog } from '../components/ui/Modal'
import { DEFAULT_RETENTION_DAYS, expiredReports } from '../core/retention'
import { Select } from '../components/ui/Select'
import { Tabs } from '../components/ui/Tabs'
import { MISPLACED_DISCLAIMER } from '../config/app'
import { MISPLACED_LABELS } from '../core/vision'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useScopedLanesState, useMisplacedReportsState, useAllSpacesState } from '../hooks/useLiveData'
import { misplacedService } from '../services/misplaced.service'
import type { MisplacedType, MisplacedVehicleReport, MisplacedVehicleStatus, ParkingSpace } from '../types'
import { formatDate } from '../utils/cn'
import { PALETTE } from '../config/palette'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'

const STATUS = {
  pending: { label: 'Pendiente', variant: 'warning' as const },
  reviewed: { label: 'Revisado', variant: 'primary' as const },
  resolved: { label: 'Resuelto', variant: 'neutral' as const },
}

/** Reconstrucción de la captura: regiones del carril + caja del vehículo */
function Snapshot({ report, spaces }: { report: MisplacedVehicleReport; spaces: ParkingSpace[] }) {
  const rois = spaces.filter((s) => s.laneId === report.laneId && s.roi)

  if (report.imageUrl) {
    return <img src={report.imageUrl} alt="Captura del vehículo reportado" className="h-full w-full object-cover bg-black" />
  }

  if (!report.box) {
    return (
      <div className="h-full w-full bg-surface-muted flex items-center justify-center text-xs text-text-secondary text-center px-2">
        Captura disponible cuando la detección incluya la posición del vehículo
      </div>
    )
  }

  return (
    <svg viewBox="0 0 160 90" className="h-full w-full bg-dark-secondary" role="img" aria-label="Posición detectada del vehículo">
      {rois.map((space) => (
        <rect
          key={space.id}
          x={space.roi!.x * 160}
          y={space.roi!.y * 90}
          width={space.roi!.w * 160}
          height={space.roi!.h * 90}
          fill="none"
          stroke={PALETTE.warmWhite}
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
        fill={PALETTE.danger}
        fillOpacity={0.35}
        stroke={PALETTE.danger}
        strokeWidth={1.2}
      />
    </svg>
  )
}

export function MisplacedVehiclesPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { lanes, loading: lanesLoading } = useScopedLanesState()
  const { reports, loading: reportsLoading } = useMisplacedReportsState()
  const { spaces, loading: spacesLoading } = useAllSpacesState()
  const [tab, setTab] = useState('pending')
  const [laneFilter, setLaneFilter] = useState('all')
  const [notes, setNotes] = useState<Record<string, string>>({})
  const [retentionDays, setRetentionDays] = useState(DEFAULT_RETENTION_DAYS)
  const [toDelete, setToDelete] = useState<string[] | null>(null)
  const [deleting, setDeleting] = useState(false)
  const canDelete = user?.role === 'admin_sistema'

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

  const expired = expiredReports(scoped, retentionDays)

  const confirmDelete = async () => {
    if (!toDelete) return
    setDeleting(true)
    try {
      const n = await misplacedService.remove(toDelete)
      toast(n === 1 ? 'Reporte y captura eliminados.' : `${n} reportes y sus capturas eliminados.`, 'success')
      setToDelete(null)
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudieron eliminar los reportes.', 'error')
    } finally {
      setDeleting(false)
    }
  }

  const count = (status: MisplacedVehicleStatus) => scoped.filter((r) => r.status === status).length

  if (lanesLoading || reportsLoading || spacesLoading) return <ListPageSkeleton />

  return (
    <div>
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

      {canDelete && (
        <Card className="mb-4">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3">
            <div className="flex-1 text-sm">
              <p className="font-medium text-ink">Conservación de capturas</p>
              <p className="text-text-secondary">
                Las capturas pueden mostrar placas y personas. Elimine las que superen el plazo fijado en la política de
                privacidad (el sistema no las borra solo).
              </p>
            </div>
            <label className="text-sm text-text-secondary">
              Más de
              <input
                type="number"
                min={1}
                value={retentionDays}
                onChange={(e) => setRetentionDays(Math.max(1, Number(e.target.value) || 1))}
                className="mx-2 h-9 w-20 px-2 rounded-lg border border-control-border bg-surface text-ink"
                aria-label="Días de conservación"
              />
              días
            </label>
            <Button size="sm" variant="outline" disabled={expired.length === 0} onClick={() => setToDelete(expired.map((r) => r.id))}>
              <Trash2 className="h-3.5 w-3.5" /> Eliminar {expired.length}
            </Button>
          </div>
        </Card>
      )}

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
                    <h2 className="font-semibold text-ink flex items-center gap-2">
                      <AlertTriangle className="h-4 w-4 text-danger" />
                      {MISPLACED_LABELS[report.type as MisplacedType] ?? report.type}
                    </h2>
                    <p className="text-sm text-text-secondary">
                      {report.laneName} · Espacio {report.spaceLabel}
                      {report.angleDeltaDeg
                        ? ` · desviado ${Math.round(report.angleDeltaDeg)}° del cajón`
                        : ''}
                      {report.stationaryMinutes ? ` · quieto ${report.stationaryMinutes} min` : ''}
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
                      placeholder="Observación para la gestión interna (opcional)…"
                      aria-label={`Observación interna del reporte de ${report.laneName}`}
                      autoComplete="off"
                      className="flex-1 h-9 px-3 rounded-lg border border-control-border bg-surface text-ink text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary"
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
                    {canDelete && (
                      <Button size="sm" variant="ghost" onClick={() => setToDelete([report.id])} aria-label="Eliminar reporte">
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-2 mt-3">
                    {report.notes ? <p className="text-sm text-text-secondary">Observación: {report.notes}</p> : <span />}
                    {canDelete && (
                      <Button size="sm" variant="ghost" onClick={() => setToDelete([report.id])} aria-label="Eliminar reporte">
                        <Trash2 className="h-3.5 w-3.5" /> Eliminar
                      </Button>
                    )}
                  </div>
                )}
              </div>
            </div>
          </Card>
        ))}
      </div>

      <ConfirmDialog
        open={!!toDelete}
        onClose={() => setToDelete(null)}
        onConfirm={() => void confirmDelete()}
        title="Eliminar reportes"
        message={`Se eliminarán ${toDelete?.length ?? 0} reporte(s) con su captura. No se puede deshacer.`}
        confirmLabel="Eliminar"
        variant="danger"
        loading={deleting}
      />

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
