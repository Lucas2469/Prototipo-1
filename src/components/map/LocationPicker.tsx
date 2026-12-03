import { useEffect, useMemo, useRef, useState } from 'react'
import L from 'leaflet'
import 'leaflet/dist/leaflet.css'
import { CircleMarker, MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet'
import { AlertTriangle, LocateFixed } from 'lucide-react'
import { MAP_DEFAULT_CENTER } from '../../config/app'
import { PALETTE } from '../../config/palette'
import { isWithinCercado } from '../../core/geo'
import type { Place } from '../../core/geocoding'
import { geocodingService } from '../../services/geocoding.service'
import type { LatLng } from '../../types'
import { Button } from '../ui/Button'
import { MapSearch } from './MapSearch'

/** Pin del mapa (no usa las imágenes de Leaflet, que Vite no empaqueta bien) */
export function pinIcon(color: string = PALETTE.brand) {
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:34px;height:42px"><svg width="34" height="42" viewBox="0 0 34 42" xmlns="http://www.w3.org/2000/svg" style="filter:drop-shadow(0 2px 3px rgba(0,0,0,.4))"><path d="M17 41C17 41 3 26 3 16a14 14 0 0 1 28 0c0 10-14 25-14 25z" fill="${color}" stroke="#fff" stroke-width="2.5"/><circle cx="17" cy="16" r="5.5" fill="#fff"/></svg></div>`,
    iconSize: [34, 42],
    iconAnchor: [17, 41],
  })
}

function Controller({ target, flyKey }: { target: LatLng | null; flyKey: number }) {
  const map = useMap()
  useEffect(() => {
    if (target && flyKey > 0) map.flyTo([target.latitude, target.longitude], Math.max(map.getZoom(), 17), { duration: 0.6 })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flyKey])
  // Dentro de un diálogo el mapa se crea antes de que termine la animación: se recalcula su tamaño
  useEffect(() => {
    const timers = [150, 450].map((ms) => window.setTimeout(() => map.invalidateSize(), ms))
    return () => timers.forEach(window.clearTimeout)
  }, [map])
  return null
}

function Clicks({ onPick }: { onPick: (p: LatLng) => void }) {
  useMapEvents({
    click(e) {
      onPick({ latitude: e.latlng.lat, longitude: e.latlng.lng })
    },
  })
  return null
}

interface LocationPickerProps {
  /** Punto elegido (null = todavía no se eligió) */
  value: LatLng | null
  onChange: (point: LatLng, meta?: { address?: string | null; fromSearch?: boolean }) => void
  /** Otros carriles, como referencia en el mapa */
  others?: { id: string; latitude: number; longitude: number; name: string }[]
  height?: string
  /** Si se pide, al mover el pin se averigua la dirección y se entrega en `meta.address` */
  resolveAddress?: boolean
  error?: string
}

/**
 * Elegir una ubicación en un mapa: se busca por nombre o coordenadas, se toca el mapa,
 * se arrastra el pin o se usa «Mi ubicación». Reemplaza a los campos de latitud y longitud.
 */
export function LocationPicker({ value, onChange, others, height = '300px', resolveAddress = true, error }: LocationPickerProps) {
  const [flyKey, setFlyKey] = useState(0)
  const [searchText, setSearchText] = useState<string | undefined>(undefined)
  const [locating, setLocating] = useState(false)
  const [geoError, setGeoError] = useState('')
  const requestRef = useRef(0)

  const center: [number, number] = value ? [value.latitude, value.longitude] : MAP_DEFAULT_CENTER
  const icon = useMemo(() => pinIcon(), [])

  const set = async (point: LatLng, fromSearch: boolean, label?: string) => {
    setGeoError('')
    const request = (requestRef.current += 1)
    onChange(point, { address: label ?? undefined, fromSearch })
    if (!label && resolveAddress) {
      const address = await geocodingService.reverse(point)
      // Si el usuario movió el pin otra vez mientras tanto, esta respuesta ya no vale
      if (address && request === requestRef.current) onChange(point, { address, fromSearch })
    }
  }

  const useMyLocation = () => {
    if (!navigator.geolocation) {
      setGeoError('Este navegador no permite obtener tu ubicación.')
      return
    }
    setLocating(true)
    navigator.geolocation.getCurrentPosition(
      (position) => {
        setLocating(false)
        void set({ latitude: position.coords.latitude, longitude: position.coords.longitude }, false)
        setFlyKey((n) => n + 1)
      },
      () => {
        setLocating(false)
        setGeoError('No se pudo obtener tu ubicación. Busca la calle o toca el mapa.')
      },
      { enableHighAccuracy: true, timeout: 10_000 },
    )
  }

  const choosePlace = (place: Place) => {
    setSearchText(place.label)
    void set({ latitude: place.latitude, longitude: place.longitude }, true, place.source === 'coords' ? undefined : place.label)
    setFlyKey((n) => n + 1)
  }

  const outside = value ? !isWithinCercado(value.latitude, value.longitude) : false

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <MapSearch
          className="min-w-0 flex-1 basis-64"
          onSelect={choosePlace}
          lanes={others}
          value={searchText}
          placeholder="Buscar calle, lugar o coordenadas (-17.39, -66.15)…"
        />
        <Button type="button" size="sm" variant="outline" onClick={useMyLocation} loading={locating}>
          <LocateFixed className="h-4 w-4" aria-hidden="true" />
          Mi ubicación
        </Button>
      </div>

      <div
        className={`relative overflow-hidden rounded-xl border ${error ? 'border-danger' : 'border-border'}`}
        style={{ height }}
      >
        <MapContainer center={center} zoom={value ? 17 : 15} style={{ height: '100%', width: '100%' }} scrollWheelZoom>
          <TileLayer
            attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
            url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png"
          />
          <Controller target={value} flyKey={flyKey} />
          <Clicks onPick={(p) => void set(p, false)} />
          {others?.map((lane) => (
            <CircleMarker
              key={lane.id}
              center={[lane.latitude, lane.longitude]}
              radius={6}
              pathOptions={{ color: '#fff', weight: 2, fillColor: PALETTE.muted, fillOpacity: 0.9 }}
            />
          ))}
          {value && (
            <Marker
              position={[value.latitude, value.longitude]}
              icon={icon}
              draggable
              eventHandlers={{
                dragend: (event) => {
                  const p = (event.target as L.Marker).getLatLng()
                  void set({ latitude: p.lat, longitude: p.lng }, false)
                },
              }}
            />
          )}
        </MapContainer>
        {!value && (
          <div className="pointer-events-none absolute inset-x-0 bottom-3 flex justify-center">
            <span className="rounded-full bg-surface/95 px-3 py-1 text-xs text-ink shadow">Busca una dirección o toca el mapa para poner el pin</span>
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-text-secondary">
        <span>
          {value ? (
            <>
              Ubicación: <span className="font-mono text-ink">{value.latitude.toFixed(6)}, {value.longitude.toFixed(6)}</span> · arrastra el pin para afinarla
            </>
          ) : (
            'Aún no hay ubicación elegida.'
          )}
        </span>
        {outside && (
          <span className="inline-flex items-center gap-1 text-warning">
            <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
            Está fuera del municipio de Cercado
          </span>
        )}
      </div>
      {(error || geoError) && (
        <p role="alert" className="text-xs text-danger">
          {error || geoError}
        </p>
      )}
    </div>
  )
}
