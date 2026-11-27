import { cn } from '../../utils/cn'
import { BrandMark } from './BrandMark'

/**
 * Pantalla de carga: el auto avanza mientras el sistema trabaja.
 * Se anuncia como estado "Cargando…" a lectores de pantalla.
 */
export function AppLoader({
  message = 'Cargando…',
  fullScreen = false,
  className,
}: {
  message?: string
  fullScreen?: boolean
  className?: string
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        'flex flex-col items-center justify-center gap-4 text-primary',
        fullScreen ? 'min-h-dvh bg-surface-muted' : 'py-16',
        className,
      )}
    >
      <BrandMark spinning className="w-56 max-w-[70vw]" />
      <p className="text-sm font-medium text-text-secondary">{message}</p>
    </div>
  )
}
