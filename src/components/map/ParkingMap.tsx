import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
  useMapEvents,
} from 'react-leaflet'
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM } from '../../config/app'
import { availabilityLevel } from '../../core/occupancy'
import type { Lane, LatLng, RouteResult } from '../../types'
import { formatCurrency, formatDistance, getDistanceKm } from '../../utils/cn'
import { ButtonLink } from '../ui/Button'
import { LaneStatusBadge } from '../ui/StatusBadge'
import { PALETTE } from '../../config/palette'
import type { Place } from '../../core/geocoding'
import { MapSearch } from './MapSearch'
import { pinIcon } from './LocationPicker'

const LEVEL_COLORS: Record<string, string> = {
  high: PALETTE.free,
  low: PALETTE.warn,
  full: PALETTE.danger,
  unavailable: PALETTE.muted,
}

/** Marcador con la cantidad de espacios libres, para leer el mapa de un vistazo */
function laneIcon(lane: Lane, selected: boolean) {
  const level = availabilityLevel(lane)
  const noData = lane.availableSpaces + lane.occupiedSpaces === 0 && level !== 'unavailable'
  const color = lane.status === 'contingency' ? PALETTE.info : noData ? PALETTE.muted : LEVEL_COLORS[level]
  const label = level === 'unavailable' ? '×' : noData ? '?' : String(lane.availableSpaces)
  const size = selected ? 42 : 34
  const ring = selected ? `0 0 0 4px ${PALETTE.brandGlow},` : ''

  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid ${PALETTE.warmWhite};box-shadow:${ring}0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:700 ${selected ? 15 : 13}px Inter,system-ui,sans-serif;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  })
}

function MapController({
  center,
  route,
  focusLane,
  hasUser,
  recenterKey,
  onPick,
  place,
  placeKey,
}: {
  place?: Place | null
  placeKey: number
  center: [number, number]
  route?: RouteResult | null
  focusLane?: Lane
  hasUser: boolean
  recenterKey?: number
  onPick?: (p: LatLng) => void
}) {
  const map = useMap()
  const centeredOnUser = useRef(false)

  // Al llegar la ubicación por primera vez, el mapa vuela hasta ella
  useEffect(() => {
    if (hasUser && !centeredOnUser.current) {
      centeredOnUser.current = true
      map.flyTo(center, Math.max(map.getZoom(), 16), { duration: 0.8 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasUser])

  // Botón/atajo "Mi ubicación"
  useEffect(() => {
    if (recenterKey && hasUser) map.flyTo(center, Math.max(map.getZoom(), 16), { duration: 0.6 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recenterKey])

  // Lugar encontrado con el buscador
  useEffect(() => {
    if (place && placeKey > 0) map.flyTo([place.latitude, place.longitude], Math.max(map.getZoom(), 16), { duration: 0.7 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [placeKey])

  useMapEvents({
    click(e) {
      onPick?.({ latitude: e.latlng.lat, longitude: e.latlng.lng })
    },
  })

  useEffect(() => {
    map.setView(center, map.getZoom())
    // Solo al montar: después el usuario controla el mapa
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (route && route.coordinates.length > 1) {
      map.fitBounds(L.latLngBounds(route.coordinates), { padding: [40, 40], maxZoom: 17 })
    }
  }, [map, route])

  useEffect(() => {
    if (focusLane && !route) {
      map.flyTo([focusLane.latitude, focusLane.longitude], Math.max(map.getZoom(), 16), { duration: 0.6 })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map, focusLane?.id])

  useEffect(() => {
    const timer = setTimeout(() => map.invalidateSize(), 150)
    return () => clearTimeout(timer)
  }, [map])

  return null
}

interface ParkingMapProps {
  lanes: Lane[]
  userLocation?: LatLng | null
  height?: string
  selectedLaneId?: string
  onLaneSelect?: (lane: Lane) => void
  /** Ruta trazada hacia el carril elegido (módulo 5.3) */
  route?: RouteResult | null
  showPopups?: boolean
  /** Cambia para centrar el mapa en la ubicación del usuario */
  recenterKey?: number
  /** Si se define, un clic en el mapa fija la posición del usuario */
  onPickLocation?: (p: LatLng) => void
  /** Muestra el buscador de lugares sobre el mapa (por omisión sí) */
  searchable?: boolean
  /** Avisa cuando se elige (o se borra) un lugar con el buscador */
  onPlaceChange?: (place: Place | null) => void
}

export function ParkingMap({
  lanes,
  userLocation,
  height = '500px',
  selectedLaneId,
  onLaneSelect,
  route,
  showPopups = true,
  recenterKey,
  onPickLocation,
  searchable = true,
  onPlaceChange,
}: ParkingMapProps) {
  const [place, setPlace] = useState<Place | null>(null)
  const [placeKey, setPlaceKey] = useState(0)
  const placeIcon = useMemo(() => pinIcon(PALETTE.info), [])
  const center: [number, number] = userLocation
    ? [userLocation.latitude, userLocation.longitude]
    : MAP_DEFAULT_CENTER
  const focusLane = lanes.find((lane) => lane.id === selectedLaneId)

  return (
    <div className="relative rounded-xl overflow-hidden border border-border shadow-sm" style={{ height }}>
      {searchable && (
        <div className="absolute left-14 right-3 top-3 z-[1000] max-w-sm">
          <MapSearch
            lanes={lanes}
            onSelect={(found) => {
              setPlace(found)
              setPlaceKey((n) => n + 1)
              onPlaceChange?.(found)
            }}
            onClear={() => {
              setPlace(null)
              onPlaceChange?.(null)
            }}
          />
        </div>
      )}
      <MapContainer center={center} zoom={MAP_DEFAULT_ZOOM} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapController
          center={center}
          route={route}
          focusLane={focusLane}
          hasUser={!!userLocation}
          recenterKey={recenterKey}
          onPick={onPickLocation}
          place={place}
          placeKey={placeKey}
        />

        {route && (
          <>
            <Polyline positions={route.coordinates} pathOptions={{ color: PALETTE.ink, weight: 9, opacity: 0.25 }} />
            <Polyline
              positions={route.coordinates}
              pathOptions={{
                color: PALETTE.brand,
                weight: 6,
                opacity: 0.95,
                dashArray: route.source === 'estimated' ? '10 10' : undefined,
              }}
            />
          </>
        )}

        {place && place.source !== 'lane' && (
          <Marker position={[place.latitude, place.longitude]} icon={placeIcon} zIndexOffset={900}>
            <Popup>
              <p className="text-sm font-semibold">{place.label}</p>
              {place.detail && place.detail !== place.label && <p className="text-xs text-text-secondary mt-1">{place.detail}</p>}
            </Popup>
          </Marker>
        )}

        {userLocation && (
          <>
            <CircleMarker
              center={[userLocation.latitude, userLocation.longitude]}
              radius={16}
              pathOptions={{ color: PALETTE.brand, fillColor: PALETTE.brand, fillOpacity: 0.15, weight: 0 }}
            />
            <CircleMarker
              center={[userLocation.latitude, userLocation.longitude]}
              radius={7}
              pathOptions={{ color: PALETTE.warmWhite, fillColor: PALETTE.brand, fillOpacity: 1, weight: 3 }}
            >
              <Popup>Tu ubicación</Popup>
            </CircleMarker>
          </>
        )}

        {lanes.map((lane) => {
          const distance = userLocation
            ? getDistanceKm(userLocation.latitude, userLocation.longitude, lane.latitude, lane.longitude)
            : undefined

          return (
            <Marker
              key={lane.id}
              position={[lane.latitude, lane.longitude]}
              icon={laneIcon(lane, selectedLaneId === lane.id)}
              zIndexOffset={selectedLaneId === lane.id ? 1000 : 0}
              eventHandlers={{ click: () => onLaneSelect?.(lane) }}
            >
              {showPopups && (
                <Popup>
                  <div className="min-w-[200px] p-1">
                    <div className="flex items-center gap-2 mb-2">
                      <p className="font-semibold text-sm">{lane.name}</p>
                      <LaneStatusBadge status={lane.status} />
                    </div>
                    <p className="text-xs text-text-secondary mb-2">{lane.address}</p>
                    <div className="grid grid-cols-2 gap-2 text-xs mb-3">
                      <div>
                        <span className={`font-bold text-base ${lane.availableSpaces > 0 ? "text-success" : "text-danger"}`}>{lane.availableSpaces}</span>
                        <span className="text-text-secondary block">Disponibles</span>
                      </div>
                      <div>
                        <span className="font-bold text-base">{lane.occupiedSpaces}</span>
                        <span className="text-text-secondary block">Ocupados</span>
                      </div>
                    </div>
                    <div className="text-xs text-text-secondary space-y-1 mb-3">
                      <p>{formatCurrency(lane.ratePerHour, lane.currency)}/hora</p>
                      <p>
                        {lane.schedules[0]?.open} – {lane.schedules[0]?.close}
                      </p>
                      {distance !== undefined && <p>{formatDistance(distance)} de distancia</p>}
                    </div>
                    <ButtonLink to={`/lanes/${lane.id}`} size="sm" fullWidth>
                      Ver detalles
                    </ButtonLink>
                  </div>
                </Popup>
              )}
            </Marker>
          )
        })}
      </MapContainer>
    </div>
  )
}

export function MapLegend({ className }: { className?: string }) {
  const items = [
    { color: LEVEL_COLORS.high, label: 'Con espacios' },
    { color: LEVEL_COLORS.low, label: 'Pocos espacios' },
    { color: LEVEL_COLORS.full, label: 'Lleno' },
    { color: PALETTE.info, label: 'Contingencia manual' },
    { color: PALETTE.muted, label: 'Sin información' },
  ]
  return (
    <div className={`flex flex-wrap gap-x-3 gap-y-1 text-xs text-text-secondary ${className ?? ''}`}>
      {items.map((item) => (
        <span key={item.label} className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full" style={{ background: item.color }} />
          {item.label}
        </span>
      ))}
    </div>
  )
}
