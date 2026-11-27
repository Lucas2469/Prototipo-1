import { useMemo, useState } from 'react'
import { AlertTriangle, CheckCircle, Clock, Eye } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Badge } from '../components/ui/Badge'
import { Button, ButtonLink } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Tabs } from '../components/ui/Tabs'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useAlertsState, useScopedLanesState } from '../hooks/useLiveData'
import { notificationsService } from '../services/notifications.service'
import type { AlertSeverity, AlertStatus } from '../types'
import { cn, formatDate } from '../utils/cn'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'

const SEVERITY: Record<AlertSeverity, { label: string; variant: 'danger' | 'warning' | 'neutral' }> = {
  critical: { label: 'Crítica', variant: 'danger' },
  warning: { label: 'Advertencia', variant: 'warning' },
  info: { label: 'Informativa', variant: 'neutral' },
}

const STATUS: Record<AlertStatus, { label: string; icon: typeof Clock }> = {
  pending: { label: 'Pendiente', icon: Clock },
  acknowledged: { label: 'Reconocida', icon: Eye },
  resolved: { label: 'Resuelta', icon: CheckCircle },
}

export function AlertsPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { alerts, loading: alertsLoading } = useAlertsState()
  const { lanes, loading: lanesLoading } = useScopedLanesState()
  const [tab, setTab] = useState('pending')

  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes])
  const scoped = useMemo(
    () =>
      alerts.filter((alert) =>
        alert.laneId ? laneIds.includes(alert.laneId) : user?.role === 'admin_sistema',
      ),
    [alerts, laneIds, user?.role],
  )

  const filtered = scoped.filter((alert) => {
    if (tab === 'pending') return alert.status === 'pending'
    if (tab === 'acknowledged') return alert.status === 'acknowledged'
    if (tab === 'critical') return alert.severity === 'critical' && alert.status !== 'resolved'
    if (tab === 'resolved') return alert.status === 'resolved'
    return true
  })

  const setStatus = async (id: string, status: AlertStatus) => {
    try {
      await notificationsService.setAlertStatus(id, status)
      toast(status === 'resolved' ? 'Alerta resuelta.' : 'Alerta reconocida.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar la alerta.', 'error')
    }
  }

  if (alertsLoading || lanesLoading) return <ListPageSkeleton />

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Alertas"
        description="Fallas de cámara, contingencias y eventos detectados por el sistema."
      />

      <Tabs
        className="mb-4 w-fit"
        activeTab={tab}
        onChange={setTab}
        tabs={[
          { id: 'pending', label: 'Pendientes', count: scoped.filter((a) => a.status === 'pending').length },
          { id: 'acknowledged', label: 'Reconocidas', count: scoped.filter((a) => a.status === 'acknowledged').length },
          {
            id: 'critical',
            label: 'Críticas',
            count: scoped.filter((a) => a.severity === 'critical' && a.status !== 'resolved').length,
          },
          { id: 'resolved', label: 'Resueltas' },
          { id: 'all', label: 'Todas', count: scoped.length },
        ]}
      />

      <div className="space-y-3">
        {filtered.map((alert) => {
          const severity = SEVERITY[alert.severity]
          const status = STATUS[alert.status]
          const StatusIcon = status.icon
          return (
            <Card
              key={alert.id}
              className={cn(
                alert.status === 'pending' && alert.severity === 'critical' && 'border-l-4 border-l-danger',
                alert.status === 'pending' && alert.severity !== 'critical' && 'border-l-4 border-l-ink',
              )}
            >
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2 flex-wrap mb-1">
                    <h2 className="font-semibold text-ink text-sm">{alert.title}</h2>
                    <Badge variant={severity.variant}>{severity.label}</Badge>
                  </div>
                  <p className="text-sm text-text-secondary">{alert.message}</p>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 mt-2 text-xs text-text-secondary">
                    <span className="flex items-center gap-1">
                      <StatusIcon className="h-3.5 w-3.5" />
                      {status.label}
                    </span>
                    <span>{alert.source}</span>
                    <span>{formatDate(alert.createdAt)}</span>
                  </div>
                </div>
                <div className="flex gap-2 shrink-0">
                  {alert.link && (
                    <ButtonLink to={alert.link} size="sm" variant="ghost">Ver</ButtonLink>
                  )}
                  {alert.status === 'pending' && (
                    <Button size="sm" variant="outline" onClick={() => setStatus(alert.id, 'acknowledged')}>
                      Reconocer
                    </Button>
                  )}
                  {alert.status !== 'resolved' && (
                    <Button size="sm" onClick={() => setStatus(alert.id, 'resolved')}>
                      Resolver
                    </Button>
                  )}
                </div>
              </div>
            </Card>
          )
        })}
      </div>

      {filtered.length === 0 && (
        <Card className="text-center py-12">
          {tab === 'resolved' ? (
            <AlertTriangle className="h-8 w-8 text-text-secondary mx-auto mb-3" />
          ) : (
            <CheckCircle className="h-8 w-8 text-primary mx-auto mb-3" />
          )}
          <p className="font-medium text-ink">Sin alertas en esta categoría</p>
          <p className="text-sm text-text-secondary mt-1">
            No hay alertas que coincidan con el filtro seleccionado.
          </p>
        </Card>
      )}
    </div>
  )
}
