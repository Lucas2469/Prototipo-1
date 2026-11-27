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
  className?: string
}

const accentStyles = {
  primary: 'text-primary bg-primary/10',
  success: 'text-success bg-success/12',
  warning: 'text-warning bg-warning/15',
  info: 'text-info bg-info/12',
  danger: 'text-danger bg-danger/10',
  neutral: 'text-text-secondary bg-surface-muted',
}

export function StatCard({
  title,
  value,
  subtitle,
  icon,
  trend,
  accent = 'primary',
  className,
}: StatCardProps) {
  const animated = useCountUp(typeof value === 'number' ? value : 0)
  return (
    <Card className={cn('animate-fade-in', className)} hover>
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
              'flex items-center justify-center h-10 w-10 rounded-xl shrink-0 neu-inset-sm',
              accentStyles[accent],
            )}
          >
            {icon}
          </div>
        )}
      </div>
    </Card>
  )
}
