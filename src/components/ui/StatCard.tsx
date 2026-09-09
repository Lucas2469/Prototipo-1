import { cn } from '../../utils/cn'
import { Card } from './Card'

interface StatCardProps {
  title: string
  value: string | number
  subtitle?: string
  icon?: React.ReactNode
  trend?: { value: number; label: string }
  accent?: 'primary' | 'danger' | 'neutral'
  className?: string
}

const accentStyles = {
  primary: 'text-primary bg-primary/10',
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
  return (
    <Card className={cn('animate-fade-in', className)} hover>
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <p className="text-sm text-text-secondary font-medium">{title}</p>
          <p className="text-2xl font-bold text-dark mt-1 tabular-nums">{value}</p>
          {subtitle && (
            <p className="text-xs text-text-secondary mt-1">{subtitle}</p>
          )}
          {trend && (
            <p className="text-xs text-text-secondary mt-1.5">
              <span
                className={cn(
                  'font-medium',
                  trend.value >= 0 ? 'text-primary' : 'text-danger',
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
              'flex items-center justify-center h-10 w-10 rounded-lg shrink-0',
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
