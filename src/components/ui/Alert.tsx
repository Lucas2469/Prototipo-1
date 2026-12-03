import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react'
import { cn } from '../../utils/cn'

type AlertVariant = 'info' | 'warning' | 'danger' | 'success'

interface AlertProps {
  variant?: AlertVariant
  title?: string
  children: React.ReactNode
  onDismiss?: () => void
  /** Acción principal del aviso (un botón o enlace). Máximo una: el aviso informa, no es un menú. */
  action?: React.ReactNode
  className?: string
}

// Una franja a la izquierda con el color del estado permite clasificar el aviso de un vistazo;
// el icono repite el significado para quien no distingue colores.
const variantStyles: Record<AlertVariant, { container: string; icon: string }> = {
  info: { container: 'bg-info/8 border-info/25 border-l-info', icon: 'text-info' },
  warning: { container: 'bg-warning/8 border-warning/30 border-l-warning', icon: 'text-warning' },
  danger: { container: 'bg-danger/10 border-danger/20 border-l-danger', icon: 'text-danger' },
  success: { container: 'bg-success/8 border-success/25 border-l-success', icon: 'text-success' },
}

const icons: Record<AlertVariant, typeof Info> = {
  info: Info,
  warning: AlertTriangle,
  danger: AlertCircle,
  success: CheckCircle2,
}

export function Alert({ variant = 'info', title, children, onDismiss, action, className }: AlertProps) {
  const styles = variantStyles[variant]
  const Icon = icons[variant]

  return (
    <div
      // "alert" interrumpe al lector de pantalla: solo para peligro o advertencia.
      // La información y las confirmaciones se leen cuando el lector termina ("status").
      role={variant === 'danger' || variant === 'warning' ? 'alert' : 'status'}
      className={cn(
        'flex items-start gap-3 rounded-lg border border-l-4 py-3 pl-3 pr-2 text-sm text-ink',
        styles.container,
        className,
      )}
    >
      <Icon className={cn('h-4 w-4 shrink-0 mt-0.5', styles.icon)} aria-hidden="true" />
      <div className="flex-1 min-w-0">
        {title && <p className="font-semibold mb-0.5">{title}</p>}
        <div className="text-text-secondary [&>p]:m-0">{children}</div>
        {action && <div className="mt-2.5">{action}</div>}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="-my-1 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-ink/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          aria-label="Cerrar aviso"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      )}
    </div>
  )
}
