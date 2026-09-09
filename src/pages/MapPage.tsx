import { useEffect, useState } from 'react'
import { Navigation, AlertCircle } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { ParkingMap } from '../components/map/ParkingMap'
import { LaneCard } from '../components/parking/LaneCard'
import { Card } from '../components/ui/Card'
import { LoadingState, ErrorState } from '../components/ui/EmptyState'
import { Badge } from '../components/ui/Badge'
import { lanesService } from '../services/lanes.service'
import { useGeolocation } from '../hooks/useGeolocation'
import { getDistanceKm } from '../utils/cn'
import type { Lane } from '../types'

export function MapPage() {
  const [lanes, setLanes] = useState<Lane[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [selectedLane, setSelectedLane] = useState<Lane | null>(null)
  const geo = useGeolocation(true)

  useEffect(() => {
    lanesService
      .getAll()
      .then(setLanes)
      .catch(() => setError('No se pudieron cargar los carriles.'))
      .finally(() => setLoading(false))
  }, [])

  const sortedLanes = [...lanes].sort((a, b) => {
    if (!geo.latitude || !geo.longitude) return 0
    const distA = getDistanceKm(geo.latitude, geo.longitude, a.latitude, a.longitude)
    const distB = getDistanceKm(geo.latitude, geo.longitude, b.latitude, b.longitude)
    return distA - distB
  })

  if (loading) return <LoadingState message="Cargando mapa..." />
  if (error) return <ErrorState message={error} onRetry={() => window.location.reload()} />

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Mapa general"
        description="Visualiza carriles de estacionamiento y disponibilidad en tiempo real."
      />

      {geo.error && (
        <div className="flex items-center gap-2 p-3 mb-4 rounded-lg bg-warning/10 border border-warning/20 text-sm text-warning">
          <AlertCircle className="h-4 w-4 shrink-0" />
          {geo.error}
        </div>
      )}

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2">
          <ParkingMap
            lanes={lanes}
            userLocation={
              geo.latitude && geo.longitude
                ? { latitude: geo.latitude, longitude: geo.longitude }
                : null
            }
            height="calc(100vh - 220px)"
            selectedLaneId={selectedLane?.id}
            onLaneSelect={setSelectedLane}
          />
        </div>

        <div className="space-y-4">
          <Card padding="sm">
            <div className="flex items-center justify-between">
              <h3 className="font-semibold text-dark flex items-center gap-2">
                <Navigation className="h-4 w-4 text-primary" />
                Carriles cercanos
              </h3>
              <Badge variant="neutral">{sortedLanes.length}</Badge>
            </div>
          </Card>

          <div className="space-y-3 max-h-[calc(100vh-280px)] overflow-y-auto">
            {sortedLanes.map((lane) => {
              const distance =
                geo.latitude && geo.longitude
                  ? getDistanceKm(geo.latitude, geo.longitude, lane.latitude, lane.longitude)
                  : undefined
              return (
                <div
                  key={lane.id}
                  onClick={() => setSelectedLane(lane)}
                  className="cursor-pointer"
                >
                  <LaneCard lane={lane} distanceKm={distance} compact />
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
