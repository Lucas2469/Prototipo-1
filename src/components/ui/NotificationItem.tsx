import { Bell } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Badge } from './Badge'
import { Card } from './Card'
import { formatDate } from '../../utils/cn'
import type { AppNotification } from '../../types'

const typeLabels: Record<AppNotification['type'], string> = {
  availability: 'Disponibilidad',
  proximity: 'Proximidad',
  alert: 'Alerta',
  camera: 'Cámara',
  misplaced_vehicle: 'Vehículo mal estacionado',
  system: 'Sistema',
  confirmation: 'Confirmación',
}

interface NotificationItemProps {
  notification: AppNotification
  onMarkRead?: (id: string) => void
}

export function NotificationItem({ notification, onMarkRead }: NotificationItemProps) {
  const content = (
    <Card
      className={notification.read ? 'bg-surface-muted/60' : 'border-l-4 border-l-primary'}
      padding="sm"
    >
      <div className="flex items-start gap-3">
        <div
          className={`h-9 w-9 rounded-lg flex items-center justify-center shrink-0 ${
            notification.read
              ? 'bg-surface-muted text-text-secondary'
              : 'bg-primary/10 text-primary'
          }`}
        >
          <Bell className="h-4 w-4" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="font-medium text-ink text-sm">{notification.title}</h2>
            <Badge variant="neutral">{typeLabels[notification.type]}</Badge>
            {!notification.read && <Badge variant="primary">Nueva</Badge>}
          </div>
          <p className="text-sm text-text-secondary mt-0.5">{notification.message}</p>
          <p className="text-xs text-text-secondary mt-1">
            {formatDate(notification.createdAt)}
          </p>
        </div>
      </div>
    </Card>
  )

  if (notification.link) {
    return (
      <Link
        to={notification.link}
        className="block"
        onClick={() => !notification.read && onMarkRead?.(notification.id)}
      >
        {content}
      </Link>
    )
  }

  return content
}
