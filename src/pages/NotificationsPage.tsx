import { useState } from 'react'
import { BellOff, CheckCheck } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Button } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'
import { NotificationItem } from '../components/ui/NotificationItem'
import { Tabs } from '../components/ui/Tabs'
import { useUserNotificationsState } from '../hooks/useLiveData'
import { notificationsService } from '../services/notifications.service'

export function NotificationsPage() {
  const { notifications, loading } = useUserNotificationsState()
  const [tab, setTab] = useState('all')

  if (loading) return <ListPageSkeleton label="Cargando notificaciones" />

  const unread = notifications.filter((n) => !n.read)
  const filtered = notifications.filter((n) =>
    tab === 'all' ? true : tab === 'unread' ? !n.read : n.read,
  )

  return (
    <div className="animate-fade-in max-w-4xl">
      <PageHeader
        title="Notificaciones"
        description="Avisos de disponibilidad, cámaras y vehículos mal estacionados."
        action={
          unread.length > 0 && (
            <Button variant="outline" onClick={() => notificationsService.markRead(unread.map((n) => n.id))}>
              <CheckCheck className="h-4 w-4" />
              Marcar todas como leídas
            </Button>
          )
        }
      />

      <Tabs
        className="mb-4 w-fit"
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: 'all', label: 'Todas', count: notifications.length },
          { id: 'unread', label: 'No leídas', count: unread.length },
          { id: 'read', label: 'Leídas' },
        ]}
      />

      <div className="space-y-2">
        {filtered.map((notification) => (
          <NotificationItem
            key={notification.id}
            notification={notification}
            onMarkRead={(id) => notificationsService.markRead([id])}
          />
        ))}
      </div>

      {filtered.length === 0 && (
        <EmptyState
          icon={<BellOff className="h-7 w-7" />}
          title="Sin notificaciones"
          description="No tienes notificaciones en esta categoría."
        />
      )}
    </div>
  )
}
