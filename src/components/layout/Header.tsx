import { Bell, Moon, Sun } from 'lucide-react'
import { Link } from 'react-router-dom'
import { cn } from '../../utils/cn'
import { useTheme } from '../../contexts/ThemeContext'
import { AlertBadge } from '../ui/StatusBadge'
import { IconButton } from '../ui/IconButton'
import { AppLogo } from './AppLogo'

interface HeaderProps {
  /** Notificaciones sin leer (AppShell mantiene la única suscripción) */
  unreadCount: number
  title?: string
  className?: string
}

export function Header({ unreadCount, title, className }: HeaderProps) {
  const { theme, toggleTheme } = useTheme()

  return (
    <header
      className={cn(
        'sticky top-0 z-(--z-header) flex items-center justify-between gap-4',
        // Vidrio: el contenido se ve difuminado al pasar por debajo de la barra
        'h-16 px-4 lg:px-6 glass-bar',
        className,
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        {/* En el celular el logo ocupa el lugar del botón de menú: el menú está en la barra inferior */}
        <AppLogo size="sm" showText={false} to="/home" className="lg:hidden" />
        {title && (
          <h1 className="text-lg font-semibold text-ink truncate">{title}</h1>
        )}
      </div>

      <div className="flex items-center gap-2">
        <IconButton
          label={theme === 'dark' ? 'Activar modo claro' : 'Activar modo oscuro'}
          onClick={toggleTheme}
        >
          {theme === 'dark' ? <Sun className="h-5 w-5" aria-hidden="true" /> : <Moon className="h-5 w-5" aria-hidden="true" />}
        </IconButton>
        <Link
          to="/notifications"
          aria-label={
            unreadCount > 0
              ? `Notificaciones: ${unreadCount} sin leer`
              : 'Notificaciones: no tienes pendientes'
          }
          className="relative inline-flex h-10 w-10 items-center justify-center rounded-lg text-text-secondary hover:text-ink hover:neu-raised-xs active:neu-inset-sm transition-[color,box-shadow] duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-offset-2"
        >
          <Bell className="h-5 w-5" aria-hidden="true" />
          <span className="absolute -top-1 -right-1" aria-hidden="true">
            <AlertBadge count={unreadCount} />
          </span>
        </Link>
      </div>
    </header>
  )
}

export function PageHeader({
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
    <div className={cn('flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 mb-6', className)}>
      <div>
        <h1 className="text-2xl font-bold text-ink">{title}</h1>
        {description && (
          <p className="text-sm text-text-secondary mt-1">{description}</p>
        )}
      </div>
      {action}
    </div>
  )
}
