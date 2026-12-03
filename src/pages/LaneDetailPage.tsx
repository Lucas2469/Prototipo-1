import { useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Camera,
  Clock,
  DollarSign,
  Hand,
  MapPin,
  Navigation,
  Star,
} from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { ParkingMap } from '../components/map/ParkingMap'
import { ParkingSpaceGrid, ParkingSpaceLegend } from '../components/parking/ParkingSpace'
import { Alert } from '../components/ui/Alert'
import { Button, ButtonLink } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { ErrorState } from '../components/ui/EmptyState'
import { CameraStatusBadge, LaneStatusBadge } from '../components/ui/StatusBadge'
import { NO_PAYMENT_NOTICE } from '../config/app'
import { isLaneOpen, laneOccupancyRate } from '../core/occupancy'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useCameras, useLaneSpaces, useLanesState } from '../hooks/useLiveData'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'
import { usersService } from '../services/users.service'
import { cn, formatCurrency, formatPercent, formatRelative } from '../utils/cn'

export function LaneDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user, refreshUser } = useAuth()
  const { toast } = useToast()
  const { lanes, loading } = useLanesState()
  const spaces = useLaneSpaces(id)
  const cameras = useCameras()
  const [following, setFollowing] = useState(false)

  const lane = useMemo(() => lanes.find((l) => l.id === id), [lanes, id])
  const laneCameras = cameras.filter((c) => c.laneId === id)
  const isAdmin = user?.role === 'admin_carril' || user?.role === 'admin_sistema'
  const isFollowed = (user?.followedLaneIds ?? []).includes(id ?? '')

  if (loading) return <ListPageSkeleton label="Cargando carril" rows={3} />

  if (!lane) {
    return (
      <ErrorState
        title="Carril no encontrado"
        message="El carril solicitado no existe o fue eliminado."
        onRetry={() => window.history.back()}
      />
    )
  }


  const rate = laneOccupancyRate(lane)
  const open = isLaneOpen(lane.schedules, new Date())
  const mapped = spaces.filter((s) => s.roi || (s.polygon?.length ?? 0) >= 3 || Object.keys(s.views ?? {}).length > 0).length
  // Cajones agrupados por zona (si se definieron zonas)
  const zones = [...new Set(spaces.map((s) => s.zone?.trim() || ''))].sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b)))
  const manualSpaces = spaces.filter((s) => s.source === 'manual').length

  const toggleFollow = async () => {
    if (!user) return
    setFollowing(true)
    try {
      const nowFollowing = await usersService.toggleFollowLane(user, lane.id)
      await refreshUser()
      toast(nowFollowing ? 'Seguirás este carril.' : 'Dejaste de seguir este carril.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar el seguimiento.', 'error')
    } finally {
      setFollowing(false)
    }
  }

  return (
    <div>
      <Link
        to={isAdmin ? '/lanes' : '/map'}
        className="inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-primary mb-4"
      >
        <ArrowLeft className="h-4 w-4" />
        {isAdmin ? 'Volver a carriles' : 'Volver al mapa'}
      </Link>

      <PageHeader
        title={lane.name}
        description={lane.address}
        action={
          <>
            <LaneStatusBadge status={lane.status} className="self-center" />
            {user?.role === 'conductor' && (
              <Button variant="outline" loading={following} onClick={toggleFollow}>
                <Star className={cn('h-4 w-4', isFollowed && 'fill-current')} />
                {isFollowed ? 'Siguiendo' : 'Seguir'}
              </Button>
            )}
            <ButtonLink to="/map">
                <Navigation className="h-4 w-4" />
                Cómo llegar
              </ButtonLink>
            {isAdmin && (
              <Link to={`/contingency?lane=${lane.id}`}>
                <Button variant="outline">
                  <Hand className="h-4 w-4" />
                  Contingencia
                </Button>
              </Link>
            )}
          </>
        }
      />

      {lane.status === 'contingency' && (
        <Alert variant="warning" title="Actualización manual" className="mb-4">
          Este carril está en modo contingencia: la disponibilidad la registra el administrador a
          mano mientras la detección automática no esté disponible.
        </Alert>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <ParkingMap lanes={[lane]} height="300px" selectedLaneId={lane.id} showPopups={false} />

          <Card>
            <CardHeader
              title="Espacios del carril"
              description={
                lane.status === 'contingency'
                  ? 'Estado registrado manualmente por el administrador.'
                  : mapped > 0
                    ? `Detección por espacio: ${mapped} de ${spaces.length} cajones mapeados.`
                    : 'Sin cajones mapeados: la detección no cambia el estado de los cajones hasta que se mapeen.'
              }
            />
            {zones.length > 1 ? (
              <div className="space-y-4">
                {zones.map((zone) => (
                  <div key={zone || 'sin-zona'}>
                    <p className="text-xs font-semibold text-text-secondary mb-2">{zone || 'Sin zona'}</p>
                    <ParkingSpaceGrid spaces={spaces.filter((s) => (s.zone?.trim() || '') === zone)} />
                  </div>
                ))}
              </div>
            ) : (
              <ParkingSpaceGrid spaces={spaces} />
            )}
            <div className="mt-4 pt-4 border-t border-border">
              <ParkingSpaceLegend />
            </div>
            {manualSpaces > 0 && (
              <p className="text-xs text-text-secondary mt-3">
                {manualSpaces} espacio(s) con estado registrado manualmente.
              </p>
            )}
          </Card>

          {isAdmin && laneCameras.length > 0 && (
            <Card>
              <CardHeader title="Cámaras del carril" />
              <ul className="divide-y divide-border">
                {laneCameras.map((camera) => (
                  <li key={camera.id} className="flex items-center gap-3 py-2.5">
                    <Camera className="h-4 w-4 text-text-secondary shrink-0" />
                    <span className="flex-1 min-w-0">
                      <span className="block text-sm font-medium text-ink truncate">{camera.name}</span>
                      <span className="block text-xs text-text-secondary">
                        Último latido {formatRelative(camera.diagnostics?.lastHeartbeat ?? camera.lastConnection)}
                      </span>
                    </span>
                    <CameraStatusBadge status={camera.status} />
                    <Link to={`/cameras/${camera.id}`} className="text-sm text-primary">Mapeo</Link>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Ocupación" />
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-2xl font-bold text-primary tabular-nums">{lane.availableSpaces}</p>
                <p className="text-xs text-text-secondary">Disponibles</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-occupied tabular-nums">{lane.occupiedSpaces}</p>
                <p className="text-xs text-text-secondary">Ocupados</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-ink tabular-nums">{formatPercent(rate)}</p>
                <p className="text-xs text-text-secondary">Ocupación</p>
              </div>
            </div>
            <div className="mt-4 h-2 rounded-full bg-surface-muted overflow-hidden">
              <div className="h-full w-full origin-left bg-primary rounded-full transition-transform duration-500" style={{ transform: `scaleX(${rate / 100})` }} />
            </div>
            <p className="text-xs text-text-secondary mt-3">
              Actualizado {formatRelative(lane.updatedAt)}
            </p>
          </Card>

          <Card>
            <CardHeader title="Información" />
            <ul className="space-y-3 text-sm">
              <li className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <p className="text-text-secondary">Ubicación</p>
                  <p className="font-medium text-ink">{lane.address}</p>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <DollarSign className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <p className="text-text-secondary">Tarifa</p>
                  <p className="font-medium text-ink">{formatCurrency(lane.ratePerHour, lane.currency)}/hora</p>
                </div>
              </li>
              <li className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <p className="text-text-secondary">
                    Horarios · {open ? 'abierto ahora' : 'fuera de horario'}
                  </p>
                  {lane.schedules.map((schedule) => (
                    <p key={`${schedule.day}-${schedule.open}`} className="font-medium text-ink">
                      {schedule.day}: {schedule.open} – {schedule.close}
                    </p>
                  ))}
                </div>
              </li>
            </ul>
            <p className="text-xs text-text-secondary mt-4 pt-3 border-t border-border">
              {NO_PAYMENT_NOTICE}
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
