import { cn } from '../../utils/cn'
import { useCountUp } from '../../hooks/useCountUp'
import { Card } from './Card'

interface StatCardProps {
  title: string
  value: string | number
  subtitle?: string
  icon?: React.ReactNode
  trend?: { value: number; label: string }
  accent?: 'primary' | 'danger' | 'neutral' | 'success' | 'warning' | 'info'
  /** 0–100: dibuja una barra que se llena al aparecer (p. ej. tasa de ocupación) */
  progress?: number
  className?: string
}

const accentStyles = {
  primary: 'text-primary bg-primary/12',
  success: 'text-success bg-success/14',
  warning: 'text-warning bg-warning/16',
  info: 'text-info bg-info/14',
  danger: 'text-danger bg-danger/12',
  neutral: 'text-text-secondary bg-ink/6',
}

const accentText = {
  primary: 'text-primary',
  success: 'text-success',
  warning: 'text-warning',
  info: 'text-info',
  danger: 'text-danger',
  neutral: 'text-text-secondary',
}

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  trend,
  accent = 'primary',
  progress,
  className,
}: StatCardProps) {
  const animated = useCountUp(typeof value === 'number' ? value : 0)
  const pct = progress === undefined ? undefined : Math.max(0, Math.min(100, progress))
  return (
    // Indicador de solo lectura: sin inclinación ni destello (no promete un clic que no existe)
    <Card className={className}>
      {/* Luz del color del indicador, detrás del contenido */}
      <span className="stat-glow-clip" aria-hidden="true">
        <span className={cn('stat-glow', accentText[accent])} />
      </span>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-text-secondary font-medium">{title}</p>
          <p className="text-2xl font-bold text-ink mt-1 tabular-nums">
            {typeof value === 'number' ? (
              <>
                {/* Lectores de pantalla oyen solo el valor final, no cada paso de la animación */}
                <span className="sr-only">{value}</span>
                <span aria-hidden="true">{animated}</span>
              </>
            ) : (
              value
            )}
          </p>
          {subtitle && (
            <p className="text-xs text-text-secondary mt-1">{subtitle}</p>
          )}
          {trend && (
            <p className="text-xs text-text-secondary mt-1.5">
              <span
                className={cn(
                  'font-medium',
                  trend.value >= 0 ? 'text-success' : 'text-danger',
                )}
              >
                {trend.value >= 0 ? '+' : ''}
                {trend.value}%
              </span>{' '}
              {trend.label}
            </p>
          )}
        </div>
        {icon && (
          <div
            className={cn(
              'flex items-center justify-center h-10 w-10 rounded-xl shrink-0 ring-1 ring-inset ring-current/15',
              accentStyles[accent],
            )}
            aria-hidden="true"
          >
            {icon}
          </div>
        )}
      </div>
      {pct !== undefined && (
        <div className={cn('stat-bar mt-3 h-1.5 rounded-full bg-ink/8', accentText[accent])} aria-hidden="true">
          <span style={{ width: `${pct}%` }} />
        </div>
      )}
    </Card>
  )
}
