import { useState } from 'react'
import { BellOff } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { NotificationItem } from '../components/ui/NotificationItem'
import { EmptyState } from '../components/ui/EmptyState'
import { Tabs } from '../components/ui/Tabs'
import { Alert } from '../components/ui/Alert'
import { MOCK_NOTIFICATIONS } from '../mock/data'

export function NotificationsPage() {
  const [notifications, setNotifications] = useState(MOCK_NOTIFICATIONS)
  const [activeTab, setActiveTab] = useState('all')

  const unreadCount = notifications.filter((n) => !n.read).length

  const filtered = notifications.filter((n) => {
    if (activeTab === 'unread') return !n.read
    if (activeTab === 'read') return n.read
    return true
  })

  const handleMarkRead = (id: string) => {
    setNotifications((prev) =>
      prev.map((n) => (n.id === id ? { ...n, read: true } : n)),
    )
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Notificaciones"
        description="Alertas y actualizaciones del sistema."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — las notificaciones en tiempo real se conectarán con Firestore.
      </Alert>

      <Tabs
        className="mb-4"
        activeTab={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'all', label: 'Todas', count: notifications.length },
          { id: 'unread', label: 'No leídas', count: unreadCount },
          { id: 'read', label: 'Leídas' },
        ]}
      />

      <div className="space-y-2">
        {filtered.map((notif) => (
          <NotificationItem
            key={notif.id}
            notification={notif}
            onMarkRead={handleMarkRead}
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
