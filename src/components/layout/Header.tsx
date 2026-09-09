import { Bell, Menu } from 'lucide-react'
import { Link } from 'react-router-dom'
import { MOCK_NOTIFICATIONS } from '../../mock/data'
import { cn } from '../../utils/cn'
import { AlertBadge } from '../ui/StatusBadge'
import { IconButton } from '../ui/IconButton'

interface HeaderProps {
  title?: string
  onMenuClick: () => void
  className?: string
}

export function Header({ title, onMenuClick, className }: HeaderProps) {
  const unreadCount = MOCK_NOTIFICATIONS.filter((n) => !n.read).length

  return (
    <header
      className={cn(
        'sticky top-0 z-30 flex items-center justify-between gap-4',
        'h-16 px-4 lg:px-6 bg-white border-b border-gray-100',
        className,
      )}
    >
      <div className="flex items-center gap-3 min-w-0">
        <IconButton
          label="Abrir menú"
          onClick={onMenuClick}
          className="lg:hidden"
        >
          <Menu className="h-5 w-5" />
        </IconButton>
        {title && (
          <h1 className="text-lg font-semibold text-dark truncate">{title}</h1>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Link to="/notifications" className="relative">
          <IconButton label="Notificaciones">
            <Bell className="h-5 w-5" />
          </IconButton>
          <span className="absolute -top-1 -right-1">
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
        <h1 className="text-2xl font-bold text-dark">{title}</h1>
        {description && (
          <p className="text-sm text-text-secondary mt-1">{description}</p>
        )}
      </div>
      {action}
    </div>
  )
}
