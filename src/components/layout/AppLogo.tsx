import { Link } from 'react-router-dom'
import { APP_NAME } from '../../config/app'
import { cn } from '../../utils/cn'
import { BrandMark } from '../brand/BrandMark'

interface AppLogoProps {
  size?: 'sm' | 'md' | 'lg'
  showText?: boolean
  className?: string
  /** Usar cuando el logo se renderiza sobre un fondo siempre oscuro
   *  (Sidebar, panel de login, nav de landing) para que el texto sea legible. */
  inverted?: boolean
  /** Destino al pulsar el logo (por defecto, la portada) */
  to?: string
}

// La marca es apaisada, así que la insignia también. El trazo se engrosa en tamaños
// pequeños para que las líneas no desaparezcan.
const sizeMap = {
  sm: { text: 'text-sm', container: 'h-9 w-[4.5rem]', stroke: 6 },
  md: { text: 'text-base', container: 'h-12 w-24', stroke: 5.5 },
  lg: { text: 'text-xl', container: 'h-20 w-40', stroke: 5 },
}

export function AppLogo({ size = 'md', showText = true, className, inverted = false, to = '/' }: AppLogoProps) {
  const s = sizeMap[size]

  return (
    <Link
      to={to}
      aria-label={`${APP_NAME}: ir al inicio`}
      className={cn(
        'group flex w-fit items-center gap-2.5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-bright focus-visible:ring-offset-2 focus-visible:ring-offset-transparent',
        className,
      )}
    >
      <div
        className={cn('relative flex items-center justify-center rounded-xl bg-dark shrink-0 px-1', s.container)}
        aria-hidden="true"
      >
        <BrandMark variant="mark" className="w-full text-primary-bright" strokeWidth={s.stroke} />
      </div>
      {showText && (
        <div>
          <p className={cn('font-bold leading-tight', inverted ? 'text-white' : 'text-ink', s.text)}>{APP_NAME}</p>
          {size === 'lg' && (
            <p className={cn('text-xs', inverted ? 'text-white/70' : 'text-text-secondary')}>Estacionamiento inteligente</p>
          )}
        </div>
      )}
    </Link>
  )
}
