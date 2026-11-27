import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '../../utils/cn'

type AlertVariant = 'info' | 'warning' | 'danger' | 'success'

interface AlertProps {
  variant?: AlertVariant
  title?: string
  children: React.ReactNode
  onDismiss?: () => void
  className?: string
}

const variantStyles: Record<AlertVariant, { container: string; icon: string }> = {
  info: {
    container: 'bg-info/8 border-info/25 text-ink',
    icon: 'text-info',
  },
  warning: {
    container: 'bg-warning/8 border-warning/30 text-ink',
    icon: 'text-warning',
  },
  danger: {
    container: 'bg-danger/10 border-danger/20 text-ink',
    icon: 'text-danger',
  },
  success: {
    container: 'bg-success/8 border-success/25 text-ink',
    icon: 'text-success',
  },
}

const icons: Record<AlertVariant, typeof Info> = {
  info: Info,
  warning: AlertTriangle,
  danger: AlertCircle,
  success: CheckCircle2,
}

export function Alert({
  variant = 'info',
  title,
  children,
  onDismiss,
  className,
}: AlertProps) {
  const styles = variantStyles[variant]
  const Icon = icons[variant]

  return (
    <div
      role="alert"
      className={cn(
        'flex items-start gap-3 p-3 rounded-lg border text-sm',
        styles.container,
        className,
      )}
    >
      <Icon className={cn('h-4 w-4 shrink-0 mt-0.5', styles.icon)} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        {title && <p className="font-medium mb-0.5">{title}</p>}
        <div className="text-text-secondary [&>p]:m-0">{children}</div>
      </div>
      {onDismiss && (
        <button
          onClick={onDismiss}
          className="p-1 rounded hover:bg-black/5 text-text-secondary shrink-0"
          aria-label="Cerrar alerta"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  )
}
