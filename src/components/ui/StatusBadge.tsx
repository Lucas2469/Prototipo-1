import {
  AlertTriangle,
  Camera,
  Car,
  HelpCircle,
  Loader2,
  RefreshCw,
  Wrench,
} from 'lucide-react'
import type { SpaceStatus } from '../../types'
import { SPACE_STATUS_CONFIG } from '../../config/navigation'
import { cn } from '../../utils/cn'
import { Badge } from './Badge'

interface StatusBadgeProps {
  status: SpaceStatus
  showIcon?: boolean
  className?: string
}

const statusIcons: Record<SpaceStatus, React.ElementType> = {
  available: Car,
  occupied: Car,
  unknown: HelpCircle,
  camera_offline: Camera,
  updating: Loader2,
  manual: Wrench,
}

export function StatusBadge({ status, showIcon = true, className }: StatusBadgeProps) {
  const config = SPACE_STATUS_CONFIG[status]
  const Icon = statusIcons[status]

  const variantMap: Record<SpaceStatus, 'success' | 'neutral' | 'danger' | 'warning' | 'info'> = {
    available: 'success',
    occupied: 'danger',
    unknown: 'neutral',
    camera_offline: 'warning',
    updating: 'info',
    manual: 'info',
  }

  return (
    <Badge variant={variantMap[status]} className={cn('gap-1', className)}>
      {showIcon && (
        <Icon
          className={cn('h-3 w-3', status === 'updating' && 'animate-spin')}
          aria-hidden="true"
        />
      )}
      {config.label}
    </Badge>
  )
}

export function CameraStatusBadge({
  status,
  className,
}: {
  status: 'online' | 'offline' | 'processing' | 'unknown'
  className?: string
}) {
  const config = {
    online: { label: 'En línea', variant: 'primary' as const, icon: Camera },
    offline: { label: 'Desconectada', variant: 'danger' as const, icon: AlertTriangle },
    processing: { label: 'Procesando', variant: 'warning' as const, icon: RefreshCw },
    unknown: { label: 'Sin información', variant: 'neutral' as const, icon: HelpCircle },
  }[status]

  const Icon = config.icon

  return (
    <Badge variant={config.variant} className={cn('gap-1', className)}>
      <Icon
        className={cn('h-3 w-3', status === 'processing' && 'animate-spin')}
        aria-hidden="true"
      />
      {config.label}
    </Badge>
  )
}

export function LaneStatusBadge({
  status,
  className,
}: {
  status: 'active' | 'inactive' | 'maintenance' | 'contingency'
  className?: string
}) {
  const config = {
    active: { label: 'Activo', variant: 'primary' as const },
    inactive: { label: 'Inactivo', variant: 'neutral' as const },
    maintenance: { label: 'Mantenimiento', variant: 'warning' as const },
    contingency: { label: 'Contingencia', variant: 'warning' as const },
  }[status]

  return (
    <Badge variant={config.variant} className={className}>
      {config.label}
    </Badge>
  )
}

export function AlertBadge({ count, className }: { count: number; className?: string }) {
  if (count === 0) return null
  return (
    <span
      className={cn(
        'inline-flex items-center justify-center min-w-[1.25rem] h-5 px-1.5',
        'rounded-full bg-danger text-on-danger text-xs font-semibold',
        className,
      )}
      aria-label={`${count} alertas pendientes`}
    >
      {count > 99 ? '99+' : count}
    </span>
  )
}
