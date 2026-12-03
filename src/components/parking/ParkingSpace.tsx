import { cn } from '../../utils/cn'
import type { SpaceStatus } from '../../types'
import { SPACE_STATUS_CONFIG } from '../../config/navigation'
import { StatusBadge } from '../ui/StatusBadge'

interface ParkingSpaceProps {
  label: string
  status: SpaceStatus
  /** Marca el espacio como actualizado a mano (contingencia) */
  manual?: boolean
  /** Por qué la visión eligió ese estado (p. ej. «tapado por un vehículo de adelante») */
  reason?: string
  selected?: boolean
  onClick?: () => void
  size?: 'sm' | 'md'
}

export function ParkingSpace({
  label,
  status,
  manual,
  reason,
  selected,
  onClick,
  size = 'md',
}: ParkingSpaceProps) {
  const config = SPACE_STATUS_CONFIG[status]
  const Component = onClick ? 'button' : 'div'

  return (
    <Component
      onClick={onClick}
      className={cn(
        'relative flex flex-col items-center justify-center rounded-lg border-2 font-medium transition-[transform,box-shadow] duration-200',
        config.bgColor,
        config.borderColor,
        config.color,
        status === 'occupied' ? 'neu-inset-sm' : 'neu-raised-xs',
        size === 'sm' ? 'h-12 w-12 text-xs' : 'h-16 w-16 text-sm',
        selected && 'ring-2 ring-primary ring-offset-2 ring-offset-surface',
        onClick &&
          'cursor-pointer hover:scale-105 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
      )}
      aria-label={`Espacio ${label}: ${config.label}${reason ? ` (${reason})` : ''}${manual ? ' (actualizado manualmente)' : ''}`}
      title={`${config.label}${reason ? ` · ${reason}` : ''}${manual ? ' · actualización manual' : ''}`}
    >
      <span>{label}</span>
      {manual && <span className="absolute top-0.5 right-1 text-xs font-bold">M</span>}
    </Component>
  )
}

export function ParkingSpaceGrid({
  spaces,
  onSpaceClick,
  selectedIds,
  size = 'md',
}: {
  spaces: Array<{
    id: string
    label: string
    status: SpaceStatus
    source?: 'vision' | 'manual'
    statusReason?: string
  }>
  onSpaceClick?: (id: string) => void
  selectedIds?: string[]
  size?: 'sm' | 'md'
}) {
  const selected = new Set(selectedIds)
  return (
    <div className="flex flex-wrap gap-2">
      {spaces.map((space) => (
        <ParkingSpace
          key={space.id}
          label={space.label}
          status={space.status}
          manual={space.source === 'manual'}
          reason={space.source === 'manual' ? undefined : space.statusReason}
          selected={selected.has(space.id)}
          size={size}
          onClick={onSpaceClick ? () => onSpaceClick(space.id) : undefined}
        />
      ))}
    </div>
  )
}

export function ParkingSpaceLegend() {
  const statuses: SpaceStatus[] = [
    'available',
    'occupied',
    'unknown',
    'camera_offline',
    'updating',
  ]

  return (
    <div className="flex flex-wrap gap-2 items-center">
      {statuses.map((status) => (
        <StatusBadge key={status} status={status} />
      ))}
      <span className="text-xs text-text-secondary">
        <span className="font-bold text-ink">M</span> = actualización manual
      </span>
    </div>
  )
}
