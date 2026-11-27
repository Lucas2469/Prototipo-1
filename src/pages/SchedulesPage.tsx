import { useState } from 'react'
import { Clock, Plus, RotateCcw, Save, Trash2 } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { IconButton } from '../components/ui/IconButton'
import { Input } from '../components/ui/Input'
import { Select } from '../components/ui/Select'
import { DAY_OPTIONS, isLaneOpen } from '../core/occupancy'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useScopedLanesState } from '../hooks/useLiveData'
import { ListPageSkeleton } from '../components/ui/PageSkeletons'
import { lanesService } from '../services/lanes.service'
import type { LaneSchedule } from '../types'

export function ScheduleEditor({
  schedules,
  onChange,
}: {
  schedules: LaneSchedule[]
  onChange: (next: LaneSchedule[]) => void
}) {
  const update = (index: number, patch: Partial<LaneSchedule>) =>
    onChange(schedules.map((s, i) => (i === index ? { ...s, ...patch } : s)))

  return (
    <div className="space-y-2">
      {schedules.map((schedule, index) => (
        <div key={index} className="grid grid-cols-[1fr_1fr_1fr_auto] gap-2 items-end">
          <Select
            label={index === 0 ? 'Días' : undefined}
            aria-label={`Días de la franja ${index + 1}`}
            value={schedule.day}
            onChange={(e) => update(index, { day: e.target.value })}
            options={[...new Set([...DAY_OPTIONS, schedule.day])].map((day) => ({ value: day, label: day }))}
          />
          <Input
            label={index === 0 ? 'Apertura' : undefined}
            aria-label={`Apertura de la franja ${index + 1}`}
            type="time"
            value={schedule.open}
            onChange={(e) => update(index, { open: e.target.value })}
          />
          <Input
            label={index === 0 ? 'Cierre' : undefined}
            aria-label={`Cierre de la franja ${index + 1}`}
            type="time"
            value={schedule.close}
            onChange={(e) => update(index, { close: e.target.value })}
          />
          <IconButton
            type="button"
            label="Quitar franja"
            disabled={schedules.length === 1}
            onClick={() => onChange(schedules.filter((_, i) => i !== index))}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </IconButton>
        </div>
      ))}
      <Button
        type="button"
        size="sm"
        variant="outline"
        onClick={() => onChange([...schedules, { day: 'Sáb', open: '08:00', close: '13:00' }])}
      >
        <Plus className="h-3.5 w-3.5" />
        Agregar franja horaria
      </Button>
    </div>
  )
}

/** Horarios de atención por carril (perfil, módulo 5.4) */
export function SchedulesPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { lanes, loading } = useScopedLanesState()
  const [drafts, setDrafts] = useState<Record<string, LaneSchedule[]>>({})
  const [saving, setSaving] = useState<string | null>(null)

  const save = async (laneId: string) => {
    const schedules = drafts[laneId]
    if (!schedules) return
    setSaving(laneId)
    try {
      await lanesService.updateSchedules(laneId, schedules, user?.displayName)
      setDrafts(({ [laneId]: _saved, ...rest }) => rest)
      toast('Horarios de atención actualizados.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudieron guardar los horarios.', 'error')
    } finally {
      setSaving(null)
    }
  }

  if (loading) return <ListPageSkeleton label="Cargando horarios" />

  if (lanes.length === 0) {
    return (
      <div className="animate-fade-in">
        <PageHeader title="Horarios" description="Horarios de atención de cada carril." />
        <EmptyState
          icon={<Clock className="h-7 w-7" />}
          title="Sin carriles"
          description="No tienes carriles asignados para administrar horarios."
        />
      </div>
    )
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Horarios"
        description="Horarios de atención de cada carril del estacionamiento tarifado."
      />

      <div className="grid lg:grid-cols-2 gap-4">
        {lanes.map((lane) => {
          const draft = drafts[lane.id]
          const open = isLaneOpen(lane.schedules, new Date())
          return (
            <Card key={lane.id}>
              <div className="flex items-start justify-between gap-3 mb-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                    <Clock className="h-5 w-5" />
                  </div>
                  <div>
                    <h2 className="font-semibold text-ink">{lane.name}</h2>
                    <p className="text-xs text-text-secondary">
                      {lane.schedules.length} franja(s) horaria(s)
                    </p>
                  </div>
                </div>
                <Badge variant={open ? 'primary' : 'neutral'}>
                  {open ? 'Abierto ahora' : 'Cerrado ahora'}
                </Badge>
              </div>

              <ScheduleEditor
                schedules={draft ?? lane.schedules}
                onChange={(next) => setDrafts((d) => ({ ...d, [lane.id]: next }))}
              />

              {draft && (
                <div className="flex justify-end gap-2 mt-4 pt-4 border-t border-border">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setDrafts(({ [lane.id]: _discard, ...rest }) => rest)}
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    Descartar
                  </Button>
                  <Button size="sm" loading={saving === lane.id} onClick={() => save(lane.id)}>
                    <Save className="h-3.5 w-3.5" />
                    Guardar horarios
                  </Button>
                </div>
              )}
            </Card>
          )
        })}
      </div>
    </div>
  )
}
