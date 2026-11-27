import { useEffect, useMemo, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Car, CheckSquare, Hand, RotateCcw, ScanEye, Square } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { ParkingSpaceGrid, ParkingSpaceLegend } from '../components/parking/ParkingSpace'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { ConfirmDialog } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { CameraStatusBadge, LaneStatusBadge } from '../components/ui/StatusBadge'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useCameras, useLaneSpaces, useScopedLanesState } from '../hooks/useLiveData'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'
import { auditService } from '../services/audit.service'
import { lanesService } from '../services/lanes.service'
import type { AuditEntry } from '../types'
import { formatRelative } from '../utils/cn'

/** Panel de administración manual de contingencia (perfil, módulo 5.4) */
export function ContingencyPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const [params, setParams] = useSearchParams()
  const { lanes, loading } = useScopedLanesState()
  const cameras = useCameras()

  const laneId = useMemo(() => {
    const requested = params.get('lane')
    if (requested && lanes.some((l) => l.id === requested)) return requested
    return lanes[0]?.id
  }, [params, lanes])

  const lane = lanes.find((l) => l.id === laneId)
  const spaces = useLaneSpaces(laneId)
  const laneCameras = cameras.filter((c) => c.laneId === laneId)

  const [selected, setSelected] = useState<string[]>([])
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [confirmRestore, setConfirmRestore] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    if (!laneId) return
    auditService.getByLane(laneId).then(setAudit).catch(() => setAudit([]))
  }, [laneId, busy])

  if (loading) return <ListPageSkeleton label="Cargando carriles" />

  if (!lane || !user) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="Contingencia manual" description="Actualización manual de la disponibilidad." />
        <EmptyState
          icon={<Hand className="h-7 w-7" />}
          title="Sin carriles asignados"
          description="No tienes carriles bajo tu responsabilidad."
        />
      </div>
    )
  }

  const onlineCamera = laneCameras.some((c) => c.status !== 'offline')
  const inContingency = lane.status === 'contingency'
  const editable = inContingency || !onlineCamera
  const discrepancies = inContingency
    ? spaces.filter(
        (s) =>
          s.detectedStatus &&
          onlineCamera &&
          (s.status === 'available' || s.status === 'occupied') &&
          s.status !== s.detectedStatus,
      )
    : []

  const toggle = (id: string) =>
    setSelected((current) => (current.includes(id) ? current.filter((s) => s !== id) : [...current, id]))

  const mark = async (status: 'available' | 'occupied') => {
    setBusy(true)
    try {
      await lanesService.setManualStatus(selected, status, user.displayName)
      toast(
        `${selected.length} espacio(s) marcados como ${status === 'available' ? 'disponibles' : 'ocupados'}.`,
        'success',
      )
      setSelected([])
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const activate = async () => {
    setBusy(true)
    try {
      await lanesService.activateContingency(lane.id, user.displayName)
      toast('Modo contingencia activado.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo activar la contingencia.', 'error')
    } finally {
      setBusy(false)
    }
  }

  const restore = async () => {
    setBusy(true)
    try {
      await lanesService.restoreAutomatic(lane.id, user.displayName)
      toast('Detección automática restablecida.', 'success')
      setSelected([])
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo restablecer.', 'error')
    } finally {
      setBusy(false)
      setConfirmRestore(false)
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Contingencia manual"
        description="Actualiza la disponibilidad a mano cuando el reconocimiento automático no está disponible."
        action={
          <Select
            value={lane.id}
            onChange={(e) => {
              setSelected([])
              setParams({ lane: e.target.value }, { replace: true })
            }}
            options={lanes.map((l) => ({
              value: l.id,
              label: `${l.name}${l.status === 'contingency' ? ' (contingencia)' : ''}`,
            }))}
            className="min-w-64"
            aria-label="Carril"
          />
        }
      />

      {inContingency ? (
        <Alert variant="warning" title="Modo contingencia activo" className="mb-4">
          La detección automática no modifica los espacios de este carril. Los conductores ven la
          disponibilidad que registres aquí.
        </Alert>
      ) : !onlineCamera ? (
        <Alert
          variant={laneCameras.length ? 'danger' : 'info'}
          title={laneCameras.length ? 'Cámara desconectada' : 'Carril sin cámara'}
          className="mb-4"
        >
          {laneCameras.length
            ? 'El reconocimiento automático no está disponible. Puedes informar la disponibilidad manualmente.'
            : 'Este carril no tiene cámara registrada: su disponibilidad se administra manualmente.'}
        </Alert>
      ) : (
        <Alert variant="success" title="Detección automática activa" className="mb-4">
          Los espacios se actualizan por visión artificial. Activa la contingencia solo si la
          detección falla.
        </Alert>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <Card>
            <CardHeader
              title={lane.name}
              description={`${lane.availableSpaces} disponibles · ${lane.occupiedSpaces} ocupados · ${lane.totalSpaces} espacios`}
              action={
                <div className="flex flex-wrap gap-2">
                  <LaneStatusBadge status={lane.status} />
                  {inContingency ? (
                    <Button size="sm" variant="outline" onClick={() => setConfirmRestore(true)} loading={busy}>
                      <RotateCcw className="h-3.5 w-3.5" />
                      Restablecer automático
                    </Button>
                  ) : (
                    <Button size="sm" variant="secondary" onClick={activate} loading={busy}>
                      <Hand className="h-3.5 w-3.5" />
                      Activar contingencia
                    </Button>
                  )}
                </div>
              }
            />

            <ParkingSpaceGrid
              spaces={spaces}
              selectedIds={selected}
              onSpaceClick={editable ? toggle : undefined}
            />

            <div className="mt-4 pt-4 border-t border-border space-y-3">
              {editable ? (
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setSelected(selected.length === spaces.length ? [] : spaces.map((s) => s.id))}
                  >
                    {selected.length === spaces.length ? (
                      <Square className="h-3.5 w-3.5" />
                    ) : (
                      <CheckSquare className="h-3.5 w-3.5" />
                    )}
                    {selected.length === spaces.length ? 'Quitar selección' : 'Seleccionar todos'}
                  </Button>
                  <span className="text-xs text-text-secondary">{selected.length} seleccionado(s)</span>
                  <div className="flex gap-2 ml-auto">
                    <Button size="sm" disabled={!selected.length} loading={busy} onClick={() => mark('available')}>
                      <Car className="h-3.5 w-3.5" />
                      Marcar disponible
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      disabled={!selected.length}
                      loading={busy}
                      onClick={() => mark('occupied')}
                    >
                      <Car className="h-3.5 w-3.5" />
                      Marcar ocupado
                    </Button>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-text-secondary">
                  Activa el modo contingencia para editar los espacios a mano.
                </p>
              )}
              <ParkingSpaceLegend />
            </div>
          </Card>

          {inContingency && onlineCamera && (
            <Card>
              <CardHeader
                title="Comparación con la cámara"
                description="La cámara sigue analizando en segundo plano; úsala como referencia antes de restablecer."
              />
              {discrepancies.length === 0 ? (
                <p className="text-sm text-text-secondary flex items-center gap-2">
                  <ScanEye className="h-4 w-4 text-primary" />
                  El registro manual coincide con lo que detecta la cámara.
                </p>
              ) : (
                <ul className="flex flex-wrap gap-2">
                  {discrepancies.map((space) => (
                    <li key={space.id} className="text-xs px-2.5 py-1.5 rounded-lg bg-surface-muted text-ink">
                      Espacio <strong>{space.label}</strong>: manual{' '}
                      {space.status === 'available' ? 'disponible' : 'ocupado'} · cámara{' '}
                      {space.detectedStatus === 'available' ? 'disponible' : 'ocupado'}
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Cámaras del carril" />
            {laneCameras.length === 0 ? (
              <p className="text-sm text-text-secondary">Sin cámaras registradas.</p>
            ) : (
              <ul className="space-y-2">
                {laneCameras.map((camera) => (
                  <li key={camera.id} className="flex items-center justify-between gap-2 text-sm">
                    <span className="font-medium text-ink truncate">{camera.name}</span>
                    <CameraStatusBadge status={camera.status} />
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <CardHeader title="Registro de cambios manuales" />
            {audit.length === 0 ? (
              <p className="text-sm text-text-secondary">Sin cambios registrados todavía.</p>
            ) : (
              <ul className="space-y-3">
                {audit.map((entry) => (
                  <li key={entry.id} className="text-sm">
                    <p className="text-ink">{entry.action}</p>
                    <p className="text-xs text-text-secondary">
                      {entry.userName} · {formatRelative(entry.at)}
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </div>

      <ConfirmDialog
        open={confirmRestore}
        onClose={() => setConfirmRestore(false)}
        onConfirm={restore}
        title="Restablecer detección automática"
        message="Los espacios volverán a actualizarse con lo que detecte la cámara y se descartará el estado manual."
        confirmLabel="Restablecer"
        variant="primary"
        loading={busy}
      />
    </div>
  )
}
