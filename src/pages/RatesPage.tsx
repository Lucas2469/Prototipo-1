import { DollarSign } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Alert } from '../components/ui/Alert'
import { getMockRates } from '../mock/data'
import { formatCurrency } from '../utils/cn'

export function RatesPage() {
  const rates = getMockRates()

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Tarifas"
        description="Gestión de tarifas de estacionamiento por carril."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — las tarifas se sincronizarán con el backend cuando esté disponible.
      </Alert>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
        {rates.map((rate) => (
          <Card key={rate.laneId} hover>
            <div className="flex items-start justify-between gap-3 mb-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-lg bg-primary/10 text-primary flex items-center justify-center">
                  <DollarSign className="h-5 w-5" />
                </div>
                <div>
                  <h3 className="font-semibold text-dark text-sm">{rate.laneName}</h3>
                  <p className="text-xs text-text-secondary">Tarifa por hora</p>
                </div>
              </div>
              <Badge variant={rate.active ? 'primary' : 'neutral'}>
                {rate.active ? 'Activo' : 'Inactivo'}
              </Badge>
            </div>
            <p className="text-2xl font-bold text-dark">
              {formatCurrency(rate.ratePerHour, rate.currency)}
              <span className="text-sm font-normal text-text-secondary">/h</span>
            </p>
          </Card>
        ))}
      </div>
    </div>
  )
}
