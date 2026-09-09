import { cn } from '../../utils/cn'
import type { SpaceStatus } from '../../types'
import { SPACE_STATUS_CONFIG } from '../../config/navigation'
import { StatusBadge } from '../ui/StatusBadge'

interface ParkingSpaceProps {
  label: string
  status: SpaceStatus
  onClick?: () => void
  size?: 'sm' | 'md'
}

export function ParkingSpace({ label, status, onClick, size = 'md' }: ParkingSpaceProps) {
  const config = SPACE_STATUS_CONFIG[status]
  const Component = onClick ? 'button' : 'div'

  return (
    <Component
      onClick={onClick}
      className={cn(
        'flex flex-col items-center justify-center rounded-lg border-2 font-medium transition-all duration-200',
        config.bgColor,
        config.borderColor,
        config.color,
        size === 'sm' ? 'h-12 w-12 text-xs' : 'h-16 w-16 text-sm',
        onClick && 'cursor-pointer hover:scale-105 hover:shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
      )}
      aria-label={`Espacio ${label}: ${config.label}`}
    >
      <span>{label}</span>
    </Component>
  )
}

export function ParkingSpaceGrid({
  spaces,
  onSpaceClick,
}: {
  spaces: Array<{ id: string; label: string; status: SpaceStatus }>
  onSpaceClick?: (id: string) => void
}) {
  return (
    <div className="flex flex-wrap gap-2">
      {spaces.map((space) => (
        <ParkingSpace
          key={space.id}
          label={space.label}
          status={space.status}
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
    'manual',
  ]

  return (
    <div className="flex flex-wrap gap-2">
      {statuses.map((status) => (
        <StatusBadge key={status} status={status} />
      ))}
    </div>
  )
}
