import { Clock, MapPin, Navigation } from 'lucide-react'
import { Link } from 'react-router-dom'
import type { Lane } from '../../types'
import { formatCurrency, formatDistance } from '../../utils/cn'
import { LaneStatusBadge } from '../ui/StatusBadge'
import { Card } from '../ui/Card'
import { cn } from '../../utils/cn'

interface LaneCardProps {
  lane: Lane
  distanceKm?: number
  compact?: boolean
  /** En modo compacto: hace que el nombre sea un botón (con teclado) para elegir el carril */
  onSelect?: () => void
  selected?: boolean
}

export function LaneCard({ lane, distanceKm, compact = false, onSelect, selected }: LaneCardProps) {
  const occupancyRate =
    lane.totalSpaces > 0
      ? Math.round((lane.occupiedSpaces / lane.totalSpaces) * 100)
      : 0

  if (compact) {
    return (
      <Card hover={!!onSelect} className={cn('relative', onSelect && 'cursor-pointer', selected && 'ring-2 ring-primary')}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="font-semibold text-ink truncate">
                {onSelect ? (
                  <button
                    type="button"
                    onClick={onSelect}
                    aria-pressed={selected}
                    // El ::after cubre toda la tarjeta: clic en cualquier parte = elegir el carril (un solo control)
                    className="max-w-full truncate rounded text-left hover:text-primary focus-visible:outline-none after:absolute after:inset-0 after:z-10 after:rounded-2xl focus-visible:after:ring-2 focus-visible:after:ring-primary"
                  >
                    {lane.name}
                    <span className="sr-only">: ver en el mapa</span>
                  </button>
                ) : (
                  lane.name
                )}
              </h2>
              <LaneStatusBadge status={lane.status} />
            </div>
            <p className="text-sm text-text-secondary mt-0.5 flex items-center gap-1">
              <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
              <span className="truncate">{lane.address}</span>
            </p>
          </div>
          <div className="text-right shrink-0">
            <p className={`text-lg font-bold ${lane.availableSpaces > 0 ? "text-success" : "text-danger"}`}>{lane.availableSpaces}</p>
            <p className="text-xs text-text-secondary">disponibles</p>
          </div>
        </div>
        <div className="flex items-center justify-between mt-3 pt-3 border-t border-border">
          <span className="text-sm text-text-secondary">
            {formatCurrency(lane.ratePerHour, lane.currency)}/h
          </span>
          {distanceKm !== undefined && (
            <span className="text-sm text-text-secondary flex items-center gap-1">
              <Navigation className="h-3.5 w-3.5" aria-hidden="true" />
              {formatDistance(distanceKm)}
            </span>
          )}
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <div className="flex items-start justify-between gap-4">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-lg font-semibold text-ink">{lane.name}</h2>
            <LaneStatusBadge status={lane.status} />
          </div>
          <p className="text-sm text-text-secondary mt-1 flex items-center gap-1.5">
            <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
            {lane.address}
          </p>
        </div>
        {distanceKm !== undefined && (
          <div className="text-right shrink-0">
            <p className="text-sm font-medium text-ink flex items-center gap-1 justify-end">
              <Navigation className="h-4 w-4 text-primary" aria-hidden="true" />
              {formatDistance(distanceKm)}
            </p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-3 gap-4 mt-4">
        <div>
          <p className="text-2xl font-bold text-success">{lane.availableSpaces}</p>
          <p className="text-xs text-text-secondary">Disponibles</p>
        </div>
        <div>
          <p className="text-2xl font-bold text-occupied">{lane.occupiedSpaces}</p>
          <p className="text-xs text-text-secondary">Ocupados</p>
        </div>
        <div>
          <p className="text-2xl font-bold text-ink">{occupancyRate}%</p>
          <p className="text-xs text-text-secondary">Ocupación</p>
        </div>
      </div>

      <div className="flex items-center justify-between mt-4 pt-4 border-t border-border">
        <div className="flex items-center gap-4 text-sm text-text-secondary">
          <span className="flex items-center gap-1">
            <Clock className="h-4 w-4" aria-hidden="true" />
            {lane.schedules[0]?.open} – {lane.schedules[0]?.close}
          </span>
          <span>{formatCurrency(lane.ratePerHour, lane.currency)}/h</span>
        </div>
        <Link
          to={`/lanes/${lane.id}`}
          className="inline-flex items-center justify-center h-8 px-3 text-xs font-medium rounded-lg border border-border bg-surface text-ink hover:border-primary hover:text-primary transition-colors"
        >
          Ver detalles
        </Link>
      </div>
    </Card>
  )
}
