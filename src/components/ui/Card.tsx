import { useTilt3D } from '../../hooks/useTilt3D'
import { cn } from '../../utils/cn'

interface CardProps {
  children: React.ReactNode
  className?: string
  padding?: 'none' | 'sm' | 'md' | 'lg'
  /** Tarjeta interactiva: se inclina en 3D hacia el puntero y la cruza un destello */
  hover?: boolean
  /**
   * glass (por defecto): vidrio translúcido sobre el fondo de luces del panel.
   * frosted: vidrio más opaco, para formularios sobre fondos con mucho contraste.
   * neu: relieve neumórfico (estilo anterior).
   */
  variant?: 'glass' | 'frosted' | 'neu'
  /** Inclinación máxima en grados (tarjetas grandes: menos) */
  tilt?: number
}

const paddingMap = {
  none: '',
  sm: 'p-4',
  md: 'p-5',
  lg: 'p-6',
}

const variantMap = {
  glass: 'glass-card',
  frosted: 'glass-strong',
  neu: 'bg-surface neu-raised-sm',
}

export function Card({ children, className, padding = 'md', hover = false, variant = 'glass', tilt = 7 }: CardProps) {
  // Solo las tarjetas interactivas pagan el seguimiento del puntero (matchMedia + eventos)
  if (hover) {
    return (
      <TiltCard className={className} padding={padding} variant={variant} tilt={tilt}>
        {children}
      </TiltCard>
    )
  }
  return <div className={cn('rounded-2xl', variantMap[variant], paddingMap[padding], className)}>{children}</div>
}

function TiltCard({
  children,
  className,
  padding,
  variant,
  tilt,
}: Required<Pick<CardProps, 'padding' | 'variant' | 'tilt'>> & Pick<CardProps, 'children' | 'className'>) {
  const { enabled, handlers } = useTilt3D<HTMLDivElement>({ max: tilt })
  return (
    <div
      {...handlers}
      className={cn(
        'rounded-2xl group sheen',
        variantMap[variant],
        paddingMap[padding],
        enabled ? 'tilt-3d' : 'lift',
        variant === 'neu' && 'hover:neu-raised',
        className,
      )}
    >
      <span className="sheen__clip" aria-hidden="true">
        <span className="sheen__band" />
      </span>
      {children}
    </div>
  )
}

export function CardHeader({
  title,
  description,
  action,
  className,
}: {
  title: string
  description?: string
  action?: React.ReactNode
  className?: string
}) {
  return (
    <div className={cn('flex items-start justify-between gap-4 mb-4', className)}>
      <div>
        <h2 className="text-base font-semibold text-ink">{title}</h2>
        {description && (
          <p className="text-sm text-text-secondary mt-0.5">{description}</p>
        )}
      </div>
      {action}
    </div>
  )
}
