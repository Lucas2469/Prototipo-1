import { useState } from 'react'
import { Link } from 'react-router-dom'
import { AlertTriangle, CheckCircle, Clock } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Tabs } from '../components/ui/Tabs'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Alert } from '../components/ui/Alert'
import { MOCK_ALERTS } from '../mock/data'
import { formatDate } from '../utils/cn'
import type { AlertSeverity, AlertStatus, SystemAlert } from '../types'

const severityConfig: Record<
  AlertSeverity,
  { label: string; variant: 'danger' | 'warning' | 'neutral' }
> = {
  critical: { label: 'Crítica', variant: 'danger' },
  warning: { label: 'Advertencia', variant: 'warning' },
  info: { label: 'Informativa', variant: 'neutral' },
}

const statusConfig: Record<AlertStatus, { label: string; icon: typeof Clock }> = {
  pending: { label: 'Pendiente', icon: Clock },
  acknowledged: { label: 'Reconocida', icon: AlertTriangle },
  resolved: { label: 'Resuelta', icon: CheckCircle },
}

function AlertCard({ alert }: { alert: SystemAlert }) {
  const severity = severityConfig[alert.severity]
  const status = statusConfig[alert.status]
  const StatusIcon = status.icon

  const content = (
    <Card
      className={
        alert.status === 'pending' && alert.severity === 'critical'
          ? 'border-l-4 border-l-danger'
          : alert.status === 'pending'
            ? 'border-l-4 border-l-warning'
            : ''
      }
      hover={!!alert.link}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap mb-1">
            <h3 className="font-semibold text-dark text-sm">{alert.title}</h3>
            <Badge variant={severity.variant}>{severity.label}</Badge>
          </div>
          <p className="text-sm text-text-secondary">{alert.message}</p>
          <div className="flex items-center gap-4 mt-2 text-xs text-text-secondary">
            <span className="flex items-center gap-1">
              <StatusIcon className="h-3.5 w-3.5" />
              {status.label}
            </span>
            <span>{alert.source}</span>
            <span>{formatDate(alert.createdAt)}</span>
          </div>
        </div>
      </div>
    </Card>
  )

  if (alert.link) {
    return (
      <Link to={alert.link} className="block">
        {content}
      </Link>
    )
  }

  return content
}

export function AlertsPage() {
  const [activeTab, setActiveTab] = useState('all')
  const alerts = MOCK_ALERTS

  const filtered = alerts.filter((a) => {
    if (activeTab === 'all') return true
    if (activeTab === 'pending') return a.status === 'pending'
    if (activeTab === 'critical') return a.severity === 'critical'
    return a.status === 'resolved'
  })

  const pendingCount = alerts.filter((a) => a.status === 'pending').length
  const criticalCount = alerts.filter((a) => a.severity === 'critical').length

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Alertas"
        description="Centro de alertas y eventos del sistema."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — las alertas se generarán automáticamente cuando el backend esté
        activo.
      </Alert>

      <Tabs
        className="mb-4"
        activeTab={activeTab}
        onChange={setActiveTab}
        tabs={[
          { id: 'all', label: 'Todas', count: alerts.length },
          { id: 'pending', label: 'Pendientes', count: pendingCount },
          { id: 'critical', label: 'Críticas', count: criticalCount },
          { id: 'resolved', label: 'Resueltas' },
        ]}
      />

      <div className="space-y-3">
        {filtered.map((alert) => (
          <AlertCard key={alert.id} alert={alert} />
        ))}
      </div>

      {filtered.length === 0 && (
        <Card className="text-center py-12">
          <CheckCircle className="h-8 w-8 text-primary mx-auto mb-3" />
          <p className="font-medium text-dark">Sin alertas en esta categoría</p>
          <p className="text-sm text-text-secondary mt-1">
            No hay alertas que coincidan con el filtro seleccionado.
          </p>
        </Card>
      )}
    </div>
  )
}
