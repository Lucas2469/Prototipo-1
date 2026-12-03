import { useState } from 'react'
import { DollarSign, Save } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'
import { LaneStatusBadge } from '../components/ui/StatusBadge'
import { NO_PAYMENT_NOTICE } from '../config/app'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useScopedLanesState } from '../hooks/useLiveData'
import { lanesService } from '../services/lanes.service'
import { formatCurrency, formatDate } from '../utils/cn'

/** Tarifas por carril (perfil, módulo 5.4) */
export function RatesPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { lanes, loading } = useScopedLanesState()
  const [drafts, setDrafts] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const save = async (laneId: string) => {
    setSaving(laneId)
    try {
      await lanesService.updateRate(laneId, Number(drafts[laneId]), user?.displayName)
      setDrafts(({ [laneId]: _saved, ...rest }) => rest)
      toast('Tarifa actualizada. Los conductores ya ven el nuevo valor.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar la tarifa.', 'error')
    } finally {
      setSaving(null)
    }
  }

  if (loading) return <ListPageSkeleton label="Cargando tarifas" />

  return (
    <div>
      <PageHeader
        title="Tarifas"
        description="Tarifa por hora vigente en cada carril del estacionamiento tarifado."
      />

      <Alert variant="info" className="mb-4">
        {NO_PAYMENT_NOTICE} El valor que guardes aquí es el que se muestra a los conductores en el
        mapa y en el detalle del carril.
      </Alert>

      {lanes.length === 0 ? (
        <EmptyState
          icon={<DollarSign className="h-7 w-7" />}
          title="Sin carriles"
          description="No tienes carriles asignados para administrar tarifas."
        />
      ) : (
        <Card padding="none">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left">
                  <th className="px-5 py-3 font-medium text-text-secondary">Carril</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Estado</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Tarifa vigente</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Nueva tarifa (Bs/hora)</th>
                  <th className="px-5 py-3 font-medium text-text-secondary">Actualizado</th>
                </tr>
              </thead>
              <tbody>
                {lanes.map((lane) => {
                  const draft = drafts[lane.id]
                  const dirty = draft !== undefined && Number(draft) !== lane.ratePerHour
                  return (
                    <tr key={lane.id} className="border-b border-border last:border-0">
                      <td className="px-5 py-3 font-medium text-ink">{lane.name}</td>
                      <td className="px-5 py-3"><LaneStatusBadge status={lane.status} /></td>
                      <td className="px-5 py-3 text-lg font-bold text-ink whitespace-nowrap">
                        {formatCurrency(lane.ratePerHour, lane.currency)}
                      </td>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <input
                            type="number"
                            min={0.5}
                            max={50}
                            step={0.5}
                            inputMode="decimal"
                            value={draft ?? String(lane.ratePerHour)}
                            onChange={(e) => setDrafts((d) => ({ ...d, [lane.id]: e.target.value }))}
                            className="w-24 h-9 px-3 rounded-lg border border-control-border bg-surface text-ink text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary"
                            aria-label={`Nueva tarifa para ${lane.name}`}
                          />
                          <Button size="sm" disabled={!dirty} loading={saving === lane.id} onClick={() => save(lane.id)}>
                            <Save className="h-3.5 w-3.5" />
                            Guardar
                          </Button>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-xs text-text-secondary">{formatDate(lane.updatedAt)}</td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  )
}
