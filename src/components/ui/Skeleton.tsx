import { cn } from '../../utils/cn'
import { BrandMark } from '../brand/BrandMark'

/**
 * Esqueletos de carga.
 *
 * Reservan el mismo espacio que el contenido real para que la pantalla no "salte"
 * al llegar los datos. Cada grupo se anuncia una sola vez a lector de pantalla
 * (role="status" + texto oculto); las piezas sueltas se ocultan con aria-hidden.
 */

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn('skeleton rounded-lg', className)} aria-hidden="true" />
}

/** Contenedor que anuncia "Cargando…" y marca la región como ocupada */
export function SkeletonRegion({
  label = 'Cargando contenido',
  className,
  children,
}: {
  label?: string
  className?: string
  children: React.ReactNode
}) {
  return (
    <div role="status" aria-busy="true" aria-live="polite" className={className}>
      <span className="sr-only">{label}…</span>
      {children}
      {/* Sello de carga: flota abajo para no mover el contenido cuando llegan los datos */}
      <div
        className="pointer-events-none fixed bottom-24 lg:bottom-5 left-1/2 -translate-x-1/2 z-(--z-toast) flex items-center gap-2.5 rounded-full bg-dark/95 pl-3 pr-4 py-2 shadow-lg animate-fade-in"
        aria-hidden="true"
      >
        <BrandMark variant="mark" spinning className="w-14 text-primary-bright" strokeWidth={5} />
        <span className="text-xs font-medium text-white">{label}…</span>
      </div>
    </div>
  )
}

export function SkeletonText({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div className={cn('space-y-2', className)} aria-hidden="true">
      {Array.from({ length: lines }, (_, i) => (
        <Skeleton key={i} className={cn('h-3', i === lines - 1 ? 'w-2/3' : 'w-full')} />
      ))}
    </div>
  )
}

export function SkeletonCard({ className }: { className?: string }) {
  return (
    <div className={cn('bg-surface rounded-2xl neu-raised-sm p-5 space-y-3', className)} aria-hidden="true">
      <Skeleton className="h-4 w-1/3" />
      <Skeleton className="h-8 w-1/2" />
      <Skeleton className="h-3 w-2/3" />
    </div>
  )
}

/** Cabecera de página: título, descripción y botón de acción */
export function SkeletonPageHeader({ withAction = false }: { withAction?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-4 mb-6" aria-hidden="true">
      <div className="space-y-2 flex-1">
        <Skeleton className="h-7 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
      </div>
      {withAction && <Skeleton className="h-10 w-36" />}
    </div>
  )
}

export function SkeletonStatGrid({ count = 4 }: { count?: number }) {
  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4" aria-hidden="true">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  )
}

export function SkeletonTable({ rows = 5, columns = 5, className }: { rows?: number; columns?: number; className?: string }) {
  return (
    <div className={cn('bg-surface rounded-2xl neu-raised-sm overflow-hidden', className)} aria-hidden="true">
      <div className="flex gap-4 px-5 py-3.5 border-b border-border">
        {Array.from({ length: columns }, (_, i) => (
          <Skeleton key={i} className="h-3 flex-1" />
        ))}
      </div>
      {Array.from({ length: rows }, (_, r) => (
        <div key={r} className="flex items-center gap-4 px-5 py-4 border-b border-border last:border-0">
          {Array.from({ length: columns }, (_, c) => (
            <Skeleton key={c} className={cn('h-4 flex-1', c === 0 && 'h-9')} />
          ))}
        </div>
      ))}
    </div>
  )
}

export function SkeletonChart({ className }: { className?: string }) {
  return (
    <div className={cn('bg-surface rounded-2xl neu-raised-sm p-5 space-y-4', className)} aria-hidden="true">
      <Skeleton className="h-5 w-40" />
      <Skeleton className="h-3 w-64 max-w-full" />
      <Skeleton className="h-56 w-full" />
    </div>
  )
}

export function SkeletonList({ rows = 4 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-hidden="true">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="bg-surface rounded-2xl neu-raised-sm p-4 flex items-center gap-4">
          <Skeleton className="h-10 w-10 rounded-full shrink-0" />
          <div className="flex-1 space-y-2">
            <Skeleton className="h-4 w-1/3" />
            <Skeleton className="h-3 w-2/3" />
          </div>
          <Skeleton className="h-6 w-16" />
        </div>
      ))}
    </div>
  )
}

/** Esqueleto genérico de página completa (se usa mientras carga el código de la ruta) */
export function PageSkeleton({ label = 'Cargando página' }: { label?: string }) {
  return (
    <SkeletonRegion label={label}>
      <SkeletonPageHeader withAction />
      <SkeletonStatGrid />
      <div className="mt-6">
        <SkeletonTable rows={4} />
      </div>
    </SkeletonRegion>
  )
}
