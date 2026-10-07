import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import L from 'leaflet'
import {
  CircleMarker,
  MapContainer,
  Marker,
  Polyline,
  Popup,
  TileLayer,
  useMap,
} from 'react-leaflet'
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM } from '../../config/app'
import { availabilityLevel } from '../../core/occupancy'
import type { Lane, LatLng, RouteResult } from '../../types'
import { formatCurrency, formatDistance, getDistanceKm } from '../../utils/cn'
import { Button } from '../ui/Button'
import { LaneStatusBadge } from '../ui/StatusBadge'

const LEVEL_COLORS: Record<string, string> = {
  high: '#00799f',
  low: '#374151',
  full: '#374151',
  unavailable: '#9ca3af',
}

/** Marcador con la cantidad de espacios libres, para leer el mapa de un vistazo */
function laneIcon(lane: Lane, selected: boolean) {
  const level = availabilityLevel(lane)
  const noData = lane.availableSpaces + lane.occupiedSpaces === 0 && level !== 'unavailable'
  const color = lane.status === 'contingency' ? '#d0161d' : noData ? '#9ca3af' : LEVEL_COLORS[level]
  const label = level === 'unavailable' ? '×' : noData ? '?' : String(lane.availableSpaces)
  const size = selected ? 42 : 34
  const ring = selected ? '0 0 0 4px rgba(0,174,239,0.35),' : ''

  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:50%;background:${color};border:3px solid #fff;box-shadow:${ring}0 2px 8px rgba(0,0,0,.35);display:flex;align-items:center;justify-content:center;color:#fff;font:700 ${selected ? 15 : 13}px Inter,system-ui,sans-serif;">${label}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
    popupAnchor: [0, -size / 2],
  })
}

function MapController({
  center,
  route,
  focusLane,
}: {
  center: [number, number]
  route?: RouteResult | null
  focusLane?: Lane
}) {
  const map = useMap()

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
}

export function ParkingMap({
  lanes,
  userLocation,
  height = '500px',
  selectedLaneId,
  onLaneSelect,
  route,
  showPopups = true,
}: ParkingMapProps) {
  const center: [number, number] = userLocation
    ? [userLocation.latitude, userLocation.longitude]
    : MAP_DEFAULT_CENTER
  const focusLane = lanes.find((lane) => lane.id === selectedLaneId)

  return (
    <div className="rounded-xl overflow-hidden border border-border shadow-sm" style={{ height }}>
      <MapContainer center={center} zoom={MAP_DEFAULT_ZOOM} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapController center={center} route={route} focusLane={focusLane} />

        {route && (
          <>
            <Polyline positions={route.coordinates} pathOptions={{ color: '#08090a', weight: 9, opacity: 0.25 }} />
            <Polyline
              positions={route.coordinates}
              pathOptions={{
                color: '#00aeef',
                weight: 6,
                opacity: 0.95,
                dashArray: route.source === 'estimated' ? '10 10' : undefined,
              }}
            />
          </>
        )}

        {userLocation && (
          <>
            <CircleMarker
              center={[userLocation.latitude, userLocation.longitude]}
              radius={16}
              pathOptions={{ color: '#00aeef', fillColor: '#00aeef', fillOpacity: 0.15, weight: 0 }}
            />
            <CircleMarker
              center={[userLocation.latitude, userLocation.longitude]}
              radius={7}
              pathOptions={{ color: '#fff', fillColor: '#00aeef', fillOpacity: 1, weight: 3 }}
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
                    <p className="text-xs text-gray-500 mb-2">{lane.address}</p>
                    <div className="grid grid-cols-2 gap-2 text-xs mb-3">
                      <div>
                        <span className="text-primary font-bold text-base">{lane.availableSpaces}</span>
                        <span className="text-gray-500 block">Disponibles</span>
                      </div>
                      <div>
                        <span className="font-bold text-base">{lane.occupiedSpaces}</span>
                        <span className="text-gray-500 block">Ocupados</span>
                      </div>
                    </div>
                    <div className="text-xs text-gray-500 space-y-1 mb-3">
                      <p>{formatCurrency(lane.ratePerHour, lane.currency)}/hora</p>
                      <p>
                        {lane.schedules[0]?.open} – {lane.schedules[0]?.close}
                      </p>
                      {distance !== undefined && <p>{formatDistance(distance)} de distancia</p>}
                    </div>
                    <Link to={`/lanes/${lane.id}`}>
                      <Button size="sm" fullWidth>Ver detalles</Button>
                    </Link>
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
    { color: LEVEL_COLORS.full, label: 'Lleno' },
    { color: '#d0161d', label: 'Contingencia manual' },
    { color: '#9ca3af', label: 'Sin información' },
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
