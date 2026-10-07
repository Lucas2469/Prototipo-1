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
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { ErrorState } from '../components/ui/EmptyState'
import { CameraStatusBadge, LaneStatusBadge } from '../components/ui/StatusBadge'
import { NO_PAYMENT_NOTICE } from '../config/app'
import { isLaneOpen, laneOccupancyRate } from '../core/occupancy'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useCameras, useLaneSpaces, useLanes } from '../hooks/useLiveData'
import { usersService } from '../services/users.service'
import { cn, formatCurrency, formatPercent, formatRelative } from '../utils/cn'

export function LaneDetailPage() {
  const { id } = useParams<{ id: string }>()
  const { user, refreshUser } = useAuth()
  const { toast } = useToast()
  const lanes = useLanes()
  const spaces = useLaneSpaces(id)
  const cameras = useCameras()
  const [following, setFollowing] = useState(false)

  const lane = useMemo(() => lanes.find((l) => l.id === id), [lanes, id])
  const laneCameras = cameras.filter((c) => c.laneId === id)
  const isAdmin = user?.role === 'admin_carril' || user?.role === 'admin_sistema'
  const isFollowed = (user?.followedLaneIds ?? []).includes(id ?? '')

  if (lanes.length > 0 && !lane) {
    return (
      <ErrorState
        title="Carril no encontrado"
        message="El carril solicitado no existe o fue eliminado."
        onRetry={() => window.history.back()}
      />
    )
  }

  if (!lane) return null

  const rate = laneOccupancyRate(lane)
  const open = isLaneOpen(lane.schedules, new Date())
  const mapped = spaces.filter((s) => s.roi).length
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
    <div className="animate-fade-in">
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
            <Link to="/map">
              <Button>
                <Navigation className="h-4 w-4" />
                Cómo llegar
              </Button>
            </Link>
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
                    : 'Sin mapeo geométrico: el detector usa conteo simple de vehículos.'
              }
            />
            <ParkingSpaceGrid spaces={spaces} />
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
              <div className="h-full bg-primary rounded-full transition-all duration-500" style={{ width: `${rate}%` }} />
            </div>
            <p className="text-xs text-text-secondary mt-3">
              Actualizado {formatRelative(lane.updatedAt)}
            </p>
          </Card>

          <Card>
            <CardHeader title="Información" />
            <dl className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <dt className="text-text-secondary">Ubicación</dt>
                  <dd className="font-medium text-ink">{lane.address}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <DollarSign className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <dt className="text-text-secondary">Tarifa</dt>
                  <dd className="font-medium text-ink">{formatCurrency(lane.ratePerHour, lane.currency)}/hora</dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <dt className="text-text-secondary">
                    Horarios · {open ? 'abierto ahora' : 'fuera de horario'}
                  </dt>
                  {lane.schedules.map((schedule) => (
                    <dd key={`${schedule.day}-${schedule.open}`} className="font-medium text-ink">
                      {schedule.day}: {schedule.open} – {schedule.close}
                    </dd>
                  ))}
                </div>
              </div>
            </dl>
            <p className="text-[11px] text-text-secondary mt-4 pt-3 border-t border-border">
              {NO_PAYMENT_NOTICE}
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
