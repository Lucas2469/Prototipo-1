import { useMemo, useState } from 'react'
import { AlertCircle, ExternalLink, LocateFixed, Navigation, Route as RouteIcon, Star, X } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { MapLegend, ParkingMap } from '../components/map/ParkingMap'
import { LaneCard } from '../components/parking/LaneCard'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { DEFAULT_LOCATION, formatDuration } from '../core/geo'
import { filterLanes, sortLanesByDistance } from '../core/occupancy'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useGeolocation } from '../hooks/useGeolocation'
import { useHotkeys } from '../hooks/useHotkeys'
import { useLanesState } from '../hooks/useLiveData'
import { externalDirectionsUrl, traceRoute } from '../services/routing.service'
import { usersService } from '../services/users.service'
import type { Place } from '../core/geocoding'
import type { Lane, LatLng, RouteResult } from '../types'
import { cn, formatDistance, getDistanceKm } from '../utils/cn'
import { MapSkeleton } from '../components/ui/PageSkeletons'

export function MapPage() {
  const { user, refreshUser } = useAuth()
  const { toast } = useToast()
  const { lanes, loading } = useLanesState()
  const geo = useGeolocation(true)

  const [selectedLane, setSelectedLane] = useState<Lane | null>(null)
  const [simulated, setSimulated] = useState<LatLng | null>(null)
  const [route, setRoute] = useState<RouteResult | null>(null)
  const [routing, setRouting] = useState(false)
  const [onlyAvailable, setOnlyAvailable] = useState(false)
  const [recenterKey, setRecenterKey] = useState(0)
  const [picking, setPicking] = useState(false)
  // Lugar buscado en el mapa: los carriles se ordenan por su cercanía a él
  const [place, setPlace] = useState<Place | null>(null)

  const goToMe = () => {
    // Si no hay ubicación todavía, vuelve a pedirla (clic = gesto del usuario)
    if (!(geo.latitude && geo.longitude) && !simulated) geo.retry()
    setRecenterKey((n) => n + 1)
  }
  useHotkeys({ u: goToMe, p: () => setPicking((v) => !v) })

  const location = useMemo<LatLng | null>(
    () =>
      simulated ??
      (geo.latitude && geo.longitude ? { latitude: geo.latitude, longitude: geo.longitude } : null),
    [simulated, geo.latitude, geo.longitude],
  )

  const visibleLanes = useMemo(
    () => filterLanes(lanes, { onlyAvailable }),
    [lanes, onlyAvailable],
  )
  const reference = useMemo<LatLng | null>(() => (place ? { latitude: place.latitude, longitude: place.longitude } : location), [place, location])
  const sortedLanes = useMemo(
    () => sortLanesByDistance(visibleLanes, reference),
    [visibleLanes, reference],
  )

  const followed = new Set(user?.followedLaneIds ?? [])

  const startRoute = async (lane: Lane) => {
    let origin = location
    if (!origin) {
      origin = DEFAULT_LOCATION
      setSimulated(DEFAULT_LOCATION)
      toast('Sin ubicación GPS: se usa la Plaza 14 de Septiembre como referencia.', 'info')
    }
    setRouting(true)
    try {
      const result = await traceRoute(origin, lane)
      setRoute(result)
      setSelectedLane(lane)
      if (result.source === 'estimated') {
        toast('El servicio de rutas no respondió: se muestra una ruta estimada.', 'info')
      }
    } finally {
      setRouting(false)
    }
  }

  const toggleFollow = async (lane: Lane) => {
    if (!user) return
    try {
      const nowFollowing = await usersService.toggleFollowLane(user, lane.id)
      await refreshUser()
      toast(
        nowFollowing
          ? `Seguirás ${lane.name}: te avisaremos cuando cambie su disponibilidad.`
          : `Dejaste de seguir ${lane.name}.`,
        'success',
      )
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar el seguimiento.', 'error')
    }
  }

  if (loading) return <MapSkeleton />

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Mapa general"
        description="Carriles del estacionamiento tarifado y su disponibilidad en tiempo real."
        action={<MapLegend className="max-w-md" />}
      />

      {geo.error && !simulated && (
        <div role="alert" className="flex flex-wrap items-center gap-x-3 gap-y-2 p-3 mb-4 rounded-lg bg-surface border border-border text-sm text-ink">
          <AlertCircle className="h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <strong className="font-medium">{geo.error}</strong>{' '}
            <span className="text-text-secondary">{geo.hint}</span>
          </span>
          <Button size="sm" variant="outline" onClick={geo.retry}>Reintentar</Button>
          <Button size="sm" variant="ghost" onClick={() => setSimulated(DEFAULT_LOCATION)}>
            Usar Plaza 14 de Septiembre
          </Button>
        </div>
      )}

      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Button size="sm" variant="outline" onClick={goToMe} loading={geo.loading && !location}>
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          Mi ubicación <kbd className="ml-1 rounded border border-border px-1 text-[11px] text-text-secondary">U</kbd>
        </Button>
        <Button size="sm" variant={picking ? 'primary' : 'outline'} aria-pressed={picking} onClick={() => setPicking((v) => !v)}>
          Fijar posición en el mapa <kbd className="ml-1 rounded border border-border px-1 text-[11px] text-text-secondary">P</kbd>
        </Button>
        {picking && <span className="text-xs text-text-secondary">Haz clic en el mapa para indicar dónde estás.</span>}
        {simulated && !picking && <span className="text-xs text-text-secondary">Usando una posición manual.</span>}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 space-y-3">
          <ParkingMap
            lanes={visibleLanes}
            userLocation={location}
            height="calc(100vh - 260px)"
            selectedLaneId={selectedLane?.id}
            onLaneSelect={(lane) => {
              setSelectedLane(lane)
              setRoute(null)
            }}
            route={route}
            recenterKey={recenterKey}
            onPlaceChange={setPlace}
            onPickLocation={
              picking
                ? (p) => {
                    setSimulated(p)
                    setPicking(false)
                    setRecenterKey((n) => n + 1)
                  }
                : undefined
            }
          />

          {selectedLane && (
            <Card padding="sm">
              <div className="flex flex-wrap items-center gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold text-ink truncate">{selectedLane.name}</p>
                  <p className="text-xs text-text-secondary truncate">
                    {selectedLane.availableSpaces} de {selectedLane.totalSpaces} espacios disponibles
                    {location && ` · ${formatDistance(getDistanceKm(location.latitude, location.longitude, selectedLane.latitude, selectedLane.longitude))}`}
                  </p>
                </div>

                {route ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge variant="primary">
                      <RouteIcon className="h-3 w-3 mr-1 inline" />
                      {formatDistance(route.distanceKm)} · {formatDuration(route.durationMin)}
                      {route.source === 'estimated' ? ' (estimada)' : ''}
                    </Badge>
                    {location && (
                      <a
                        href={externalDirectionsUrl(location, selectedLane)}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-medium text-primary"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Abrir en Google Maps
                      </a>
                    )}
                    <Button size="sm" variant="outline" onClick={() => setRoute(null)}>
                      <X className="h-3.5 w-3.5" />
                      Quitar ruta
                    </Button>
                  </div>
                ) : (
                  <Button size="sm" loading={routing} onClick={() => startRoute(selectedLane)}>
                    <Navigation className="h-3.5 w-3.5" />
                    Cómo llegar
                  </Button>
                )}

                {user?.role === 'conductor' && (
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => toggleFollow(selectedLane)}
                    aria-label={followed.has(selectedLane.id) ? 'Dejar de seguir' : 'Seguir carril'}
                  >
                    <Star className={cn('h-3.5 w-3.5', followed.has(selectedLane.id) && 'fill-current')} />
                    {followed.has(selectedLane.id) ? 'Siguiendo' : 'Seguir'}
                  </Button>
                )}
              </div>
            </Card>
          )}
        </div>

        <div className="space-y-3">
          <Card padding="sm">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-semibold text-ink flex items-center gap-2">
                <Navigation className="h-4 w-4 text-primary" />
                {place ? `Cerca de «${place.label}»` : location ? 'Carriles cercanos' : 'Carriles'}
              </h2>
              <Badge variant="neutral">{sortedLanes.length}</Badge>
            </div>
            <label className="flex items-center gap-2 mt-3 text-sm text-ink cursor-pointer">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={onlyAvailable}
                onChange={(e) => setOnlyAvailable(e.target.checked)}
              />
              Solo con espacios disponibles
            </label>
          </Card>

          <div
            role="region"
            aria-label="Lista de carriles"
            tabIndex={0}
            className="space-y-3 max-h-[calc(100vh-340px)] overflow-y-auto pr-1 rounded-xl focus-visible:outline-2 focus-visible:outline-primary"
          >
            {sortedLanes.map((lane) => {
              const distance = reference
                ? getDistanceKm(reference.latitude, reference.longitude, lane.latitude, lane.longitude)
                : undefined
              return (
                <div
                  key={lane.id}
                  onClick={() => {
                    setSelectedLane(lane)
                    setRoute(null)
                  }}
                  className={cn('cursor-pointer rounded-xl', selectedLane?.id === lane.id && 'ring-2 ring-primary')}
                >
                  <LaneCard
                    lane={lane}
                    distanceKm={distance}
                    compact
                    selected={selectedLane?.id === lane.id}
                    onSelect={() => {
                      setSelectedLane(lane)
                      setRoute(null)
                    }}
                  />
                </div>
              )
            })}
            {sortedLanes.length === 0 && (
              <Card padding="sm">
                <p className="text-sm text-text-secondary text-center py-4">
                  No hay carriles que coincidan con el filtro.
                </p>
              </Card>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}
