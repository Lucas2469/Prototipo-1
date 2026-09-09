import { Car, MapPin } from 'lucide-react'
import { APP_NAME } from '../../config/app'
import { cn } from '../../utils/cn'

interface AppLogoProps {
  size?: 'sm' | 'md' | 'lg'
  showText?: boolean
  className?: string
}

const sizeMap = {
  sm: { icon: 'h-7 w-7', text: 'text-sm', container: 'h-8 w-8' },
  md: { icon: 'h-5 w-5', text: 'text-base', container: 'h-10 w-10' },
  lg: { icon: 'h-7 w-7', text: 'text-xl', container: 'h-14 w-14' },
}

export function AppLogo({ size = 'md', showText = true, className }: AppLogoProps) {
  const s = sizeMap[size]

  return (
    <div className={cn('flex items-center gap-2.5', className)}>
      <div
        className={cn(
          'relative flex items-center justify-center rounded-xl bg-dark shrink-0',
          s.container,
        )}
        aria-hidden="true"
      >
        <Car className={cn(s.icon, 'text-primary absolute')} />
        <MapPin
          className={cn(
            size === 'sm' ? 'h-3 w-3' : 'h-4 w-4',
            'text-white absolute -bottom-0.5 -right-0.5',
          )}
        />
      </div>
      {showText && (
        <div>
          <p className={cn('font-bold text-dark leading-tight', s.text)}>{APP_NAME}</p>
          {size === 'lg' && (
            <p className="text-xs text-text-secondary">Estacionamiento inteligente</p>
          )}
        </div>
      )}
    </div>
  )
}
