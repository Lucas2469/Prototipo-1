import { Clock } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Alert } from '../components/ui/Alert'
import { getMockSchedules } from '../mock/data'

export function SchedulesPage() {
  const schedules = getMockSchedules()

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Horarios"
        description="Horarios de operación de carriles de estacionamiento."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — los horarios se gestionarán desde el backend cuando esté disponible.
      </Alert>

      <div className="space-y-4">
        {schedules.map((entry) => (
          <Card key={entry.laneId} hover>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <Clock className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-dark">{entry.laneName}</h3>
                  <p className="text-xs text-text-secondary">
                    {entry.schedules.length} franja{entry.schedules.length !== 1 ? 's' : ''} horaria
                    {entry.schedules.length !== 1 ? 's' : ''}
                  </p>
                </div>
              </div>
              <Badge variant={entry.active ? 'primary' : 'neutral'}>
                {entry.active ? 'Operativo' : 'Inactivo'}
              </Badge>
            </div>
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {entry.schedules.map((schedule, i) => (
                <div
                  key={i}
                  className="p-3 rounded-lg bg-surface-muted border border-gray-100 text-sm"
                >
                  <p className="font-medium text-dark">{schedule.day}</p>
                  <p className="text-text-secondary mt-0.5">
                    {schedule.open} — {schedule.close}
                  </p>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
