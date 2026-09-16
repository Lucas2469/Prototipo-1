import { useEffect, useState } from 'react'
import { useParams, Link } from 'react-router-dom'
import { ArrowLeft, Clock, MapPin, DollarSign } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { ParkingMap } from '../components/map/ParkingMap'
import { ParkingSpaceGrid, ParkingSpaceLegend } from '../components/parking/ParkingSpace'
import { Card, CardHeader } from '../components/ui/Card'
import { LoadingState, ErrorState } from '../components/ui/EmptyState'
import { LaneStatusBadge } from '../components/ui/StatusBadge'
import { lanesService } from '../services/lanes.service'
import { formatCurrency, formatPercent } from '../utils/cn'
import type { Lane, ParkingSpace } from '../types'

export function LaneDetailPage() {
  const { id } = useParams<{ id: string }>()
  const [lane, setLane] = useState<Lane | null>(null)
  const [spaces, setSpaces] = useState<ParkingSpace[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!id) return
    Promise.all([lanesService.getById(id), lanesService.getSpaces(id)])
      .then(([laneData, spacesData]) => {
        if (!laneData) {
          setError('Carril no encontrado.')
          return
        }
        setLane(laneData)
        setSpaces(spacesData)
      })
      .catch(() => setError('Error al cargar el carril.'))
      .finally(() => setLoading(false))
  }, [id])

  if (loading) return <LoadingState message="Cargando carril..." />
  if (error || !lane) {
    return (
      <ErrorState
        title="Carril no encontrado"
        message={error ?? 'El carril solicitado no existe.'}
        onRetry={() => window.history.back()}
      />
    )
  }

  const occupancyRate =
    lane.totalSpaces > 0
      ? Math.round((lane.occupiedSpaces / lane.totalSpaces) * 100)
      : 0

  return (
    <div className="animate-fade-in">
      <Link
        to="/lanes"
        className="inline-flex items-center gap-1.5 text-sm text-text-secondary hover:text-primary transition-colors mb-4"
      >
        <ArrowLeft className="h-4 w-4" />
        Volver a carriles
      </Link>

      <PageHeader
        title={lane.name}
        description={lane.address}
        action={<LaneStatusBadge status={lane.status} />}
      />

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-6">
          <ParkingMap lanes={[lane]} height="300px" />

          <Card>
            <CardHeader title="Espacios del carril" description="Estado visual de cada espacio." />
            <ParkingSpaceGrid spaces={spaces} />
            <div className="mt-4 pt-4 border-t border-gray-100">
              <ParkingSpaceLegend />
            </div>
          </Card>
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Información" />
            <dl className="space-y-3 text-sm">
              <div className="flex items-start gap-2">
                <MapPin className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <dt className="text-text-secondary">Ubicación</dt>
                  <dd className="font-medium">{lane.address}</dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <DollarSign className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <dt className="text-text-secondary">Tarifa</dt>
                  <dd className="font-medium">
                    {formatCurrency(lane.ratePerHour, lane.currency)}/hora
                  </dd>
                </div>
              </div>
              <div className="flex items-start gap-2">
                <Clock className="h-4 w-4 text-text-secondary mt-0.5 shrink-0" />
                <div>
                  <dt className="text-text-secondary">Horarios</dt>
                  {lane.schedules.map((s) => (
                    <dd key={s.day} className="font-medium">
                      {s.day}: {s.open} – {s.close}
                    </dd>
                  ))}
                </div>
              </div>
            </dl>
          </Card>

          <Card>
            <CardHeader title="Ocupación" />
            <div className="grid grid-cols-3 gap-3 text-center">
              <div>
                <p className="text-2xl font-bold text-primary">{lane.availableSpaces}</p>
                <p className="text-xs text-text-secondary">Disponibles</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-occupied">{lane.occupiedSpaces}</p>
                <p className="text-xs text-text-secondary">Ocupados</p>
              </div>
              <div>
                <p className="text-2xl font-bold text-dark">{formatPercent(occupancyRate)}</p>
                <p className="text-xs text-text-secondary">Ocupación</p>
              </div>
            </div>
            <div className="mt-4 h-2 rounded-full bg-gray-100 overflow-hidden">
              <div
                className="h-full bg-primary rounded-full transition-all duration-500"
                style={{ width: `${occupancyRate}%` }}
              />
            </div>
          </Card>
        </div>
      </div>
    </div>
  )
}
