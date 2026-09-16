import { FileText, Download } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'
import { MOCK_REPORTS } from '../mock/data'
import { formatDate } from '../utils/cn'
import type { ReportSummary } from '../types'

const typeLabels: Record<ReportSummary['type'], string> = {
  occupancy: 'Ocupación',
  demand: 'Demanda',
  utilization: 'Utilización',
  availability: 'Disponibilidad',
}

export function ReportsPage() {
  const reports = MOCK_REPORTS

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Reportes"
        description="Reportes administrativos para apoyo a la toma de decisiones."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — la generación de reportes se conectará con el backend cuando esté
        disponible.
      </Alert>

      <div className="space-y-4">
        {reports.map((report) => (
          <Card key={report.id} hover>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="flex items-start gap-4">
                <div className="h-11 w-11 rounded-lg bg-primary/10 text-primary flex items-center justify-center shrink-0">
                  <FileText className="h-5 w-5" />
                </div>
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="font-semibold text-dark">{report.title}</h3>
                    <Badge variant="neutral">{typeLabels[report.type]}</Badge>
                  </div>
                  <p className="text-sm text-text-secondary mt-0.5">{report.description}</p>
                  <div className="flex items-center gap-3 mt-2 text-xs text-text-secondary">
                    <span>Período: {report.period}</span>
                    <span>Generado: {formatDate(report.generatedAt)}</span>
                  </div>
                </div>
              </div>
              <Button
                variant="outline"
                size="sm"
                className="gap-2 shrink-0"
                disabled
                title="Disponible cuando el backend genere reportes exportables"
              >
                <Download className="h-4 w-4" />
                Descargar
              </Button>
            </div>
          </Card>
        ))}
      </div>
    </div>
  )
}
