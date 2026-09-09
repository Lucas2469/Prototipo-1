import { MapContainer, TileLayer, Marker, Popup, CircleMarker, useMap } from 'react-leaflet'
import L from 'leaflet'
import { useEffect } from 'react'
import type { Lane } from '../../types'
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM } from '../../config/app'
import { formatCurrency, getDistanceKm, formatDistance } from '../../utils/cn'
import { LaneStatusBadge } from '../ui/StatusBadge'
import { Button } from '../ui/Button'
import { Link } from 'react-router-dom'

const availableIcon = L.divIcon({
  className: '',
  html: `<div style="background:#00AEEF;width:32px;height:32px;border-radius:50%;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;">
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3 3 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>
  </div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
})

const occupiedIcon = L.divIcon({
  className: '',
  html: `<div style="background:#374151;width:32px;height:32px;border-radius:50%;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;">
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="M19 17h2c.6 0 1-.4 1-1v-3c0-.9-.7-1.7-1.5-1.9C18.7 10.6 16 10 16 10s-1.3-1.4-2.2-2.3c-.5-.4-1.1-.7-1.8-.7H5c-.6 0-1.1.4-1.4.9l-1.4 2.9A3 3 0 0 0 2 12v4c0 .6.4 1 1 1h2"/><circle cx="7" cy="17" r="2"/><path d="M9 17h6"/><circle cx="17" cy="17" r="2"/></svg>
  </div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
})

const problemIcon = L.divIcon({
  className: '',
  html: `<div style="background:#E31B23;width:32px;height:32px;border-radius:50%;border:3px solid white;box-shadow:0 2px 8px rgba(0,0,0,0.3);display:flex;align-items:center;justify-content:center;">
    <svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="white" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/></svg>
  </div>`,
  iconSize: [32, 32],
  iconAnchor: [16, 16],
})

function getLaneIcon(lane: Lane) {
  if (lane.status === 'contingency' || lane.status === 'maintenance') return problemIcon
  if (lane.availableSpaces === 0) return occupiedIcon
  return availableIcon
}

function MapCenterController({
  center,
  zoom,
}: {
  center: [number, number]
  zoom?: number
}) {
  const map = useMap()
  useEffect(() => {
    map.setView(center, zoom ?? map.getZoom())
  }, [map, center, zoom])
  return null
}

interface ParkingMapProps {
  lanes: Lane[]
  userLocation?: { latitude: number; longitude: number } | null
  height?: string
  selectedLaneId?: string
  onLaneSelect?: (lane: Lane) => void
}

export function ParkingMap({
  lanes,
  userLocation,
  height = '500px',
  selectedLaneId,
  onLaneSelect,
}: ParkingMapProps) {
  const center: [number, number] = userLocation
    ? [userLocation.latitude, userLocation.longitude]
    : MAP_DEFAULT_CENTER

  return (
    <div className="rounded-xl overflow-hidden border border-gray-100 shadow-sm" style={{ height }}>
      <MapContainer
        center={center}
        zoom={MAP_DEFAULT_ZOOM}
        style={{ height: '100%', width: '100%' }}
        scrollWheelZoom
      >
        <TileLayer
          attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
          url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
        />
        <MapCenterController center={center} />

        {userLocation && (
          <CircleMarker
            center={[userLocation.latitude, userLocation.longitude]}
            radius={8}
            pathOptions={{ color: '#00AEEF', fillColor: '#00AEEF', fillOpacity: 0.8, weight: 2 }}
          >
            <Popup>Tu ubicación</Popup>
          </CircleMarker>
        )}

        {lanes.map((lane) => {
          const distance =
            userLocation
              ? getDistanceKm(
                  userLocation.latitude,
                  userLocation.longitude,
                  lane.latitude,
                  lane.longitude,
                )
              : undefined

          return (
            <Marker
              key={lane.id}
              position={[lane.latitude, lane.longitude]}
              icon={getLaneIcon(lane)}
              zIndexOffset={selectedLaneId === lane.id ? 1000 : 0}
              eventHandlers={{
                click: () => onLaneSelect?.(lane),
              }}
            >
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
                    <p>{lane.schedules[0]?.open} – {lane.schedules[0]?.close}</p>
                    {distance !== undefined && <p>{formatDistance(distance)} de distancia</p>}
                  </div>
                  <Link to={`/lanes/${lane.id}`}>
                    <Button size="sm" fullWidth>Ver detalles</Button>
                  </Link>
                </div>
              </Popup>
            </Marker>
          )
        })}
      </MapContainer>
    </div>
  )
}
