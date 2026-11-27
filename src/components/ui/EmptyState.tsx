import { AlertCircle, Inbox, RefreshCw } from 'lucide-react'
import { cn } from '../../utils/cn'
import { Button } from './Button'

interface EmptyStateProps {
  icon?: React.ReactNode
  title: string
  description?: string
  action?: { label: string; onClick: () => void }
  className?: string
}

export function EmptyState({
  icon,
  title,
  description,
  action,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center text-center py-12 px-6',
        className,
      )}
    >
      <div className="flex items-center justify-center h-14 w-14 rounded-2xl bg-surface-muted text-text-secondary mb-4">
        {icon || <Inbox className="h-7 w-7" />}
      </div>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {description && (
        <p className="text-sm text-text-secondary mt-1 max-w-sm">{description}</p>
      )}
      {action && (
        <Button className="mt-4" onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  )
}

export function LoadingState({ message = 'Cargando...' }: { message?: string }) {
  return (
    <div role="status" aria-live="polite" className="flex flex-col items-center justify-center py-12 gap-3">
      <RefreshCw className="h-8 w-8 text-primary animate-spin" aria-hidden="true" />
      <p className="text-sm text-text-secondary">{message}</p>
    </div>
  )
}

export function ErrorState({
  title = 'Error al cargar',
  message,
  onRetry,
}: {
  title?: string
  message?: string
  onRetry?: () => void
}) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center text-center py-12 px-6">
      <div className="flex items-center justify-center h-14 w-14 rounded-2xl bg-danger/10 text-danger mb-4">
        <AlertCircle className="h-7 w-7" aria-hidden="true" />
      </div>
      <h2 className="text-base font-semibold text-ink">{title}</h2>
      {message && (
        <p className="text-sm text-text-secondary mt-1 max-w-sm">{message}</p>
      )}
      {onRetry && (
        <Button className="mt-4" variant="outline" onClick={onRetry}>
          Reintentar
        </Button>
      )}
    </div>
  )
}

export { Skeleton, SkeletonCard } from './Skeleton'
