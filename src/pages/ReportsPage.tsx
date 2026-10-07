import { useMemo, useState } from 'react'
import { Download, FileText, Printer } from 'lucide-react'
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader } from '../components/layout/Header'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { Select } from '../components/ui/Select'
import { APP_NAME, SEM_INFO } from '../config/app'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import {
  useAlerts,
  useCameras,
  useMisplacedReports,
  useOccupancyHistory,
  useScopedLanes,
} from '../hooks/useLiveData'
import { REPORT_TYPES, buildReport, reportToCsv, type ReportData } from '../services/analytics.service'
import type { ReportType } from '../types'
import { cn, downloadFile, formatDate } from '../utils/cn'

/** Reportes para la toma de decisiones (perfil, módulo 5.6) */
export function ReportsPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const lanes = useScopedLanes()
  const misplaced = useMisplacedReports()
  const alerts = useAlerts()
  const cameras = useCameras()
  const { samples, loading } = useOccupancyHistory(30)

  const [type, setType] = useState<ReportType>('executive')
  const [period, setPeriod] = useState('30')
  const [selectedLanes, setSelectedLanes] = useState<string[] | null>(null)
  const [report, setReport] = useState<(ReportData & { type: ReportType }) | null>(null)

  const laneIds = useMemo(
    () => selectedLanes ?? lanes.map((l) => l.id),
    [selectedLanes, lanes],
  )

  const generate = () => {
    if (laneIds.length === 0) {
      toast('Selecciona al menos un carril.', 'error')
      return
    }
    const data = buildReport({
      type,
      periodDays: Number(period),
      laneIds,
      lanes,
      samples,
      misplaced,
      alerts,
      cameras,
    })
    setReport({ ...data, type })
  }

  const exportCsv = () => {
    if (!report) return
    const date = new Date().toISOString().slice(0, 10)
    downloadFile(`reporte-${report.type}-${date}.csv`, reportToCsv(report))
    toast('Reporte exportado en CSV.', 'success')
  }

  const toggleLane = (id: string) => {
    const current = laneIds
    setSelectedLanes(current.includes(id) ? current.filter((l) => l !== id) : [...current, id])
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Reportes"
        description="Reportes para la toma de decisiones de la administración del estacionamiento tarifado."
      />

      <div className="grid xl:grid-cols-3 gap-6">
        <div className="space-y-4 print:hidden">
          <Card>
            <CardHeader title="Tipo de reporte" />
            <div className="space-y-2">
              {REPORT_TYPES.map((option) => (
                <button
                  key={option.type}
                  type="button"
                  onClick={() => setType(option.type)}
                  className={cn(
                    'w-full text-left rounded-lg border p-3 transition-colors',
                    type === option.type ? 'border-primary bg-primary/5' : 'border-border hover:border-primary/40',
                  )}
                >
                  <p className="text-sm font-medium text-ink">{option.title}</p>
                  <p className="text-xs text-text-secondary mt-0.5">{option.description}</p>
                </button>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader title="Parámetros" />
            <div className="space-y-4">
              <Select
                label="Período"
                value={period}
                onChange={(e) => setPeriod(e.target.value)}
                options={[
                  { value: '7', label: 'Últimos 7 días' },
                  { value: '14', label: 'Últimos 14 días' },
                  { value: '30', label: 'Últimos 30 días' },
                ]}
              />
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <p className="text-sm font-medium text-ink">Carriles</p>
                  <button
                    type="button"
                    className="text-xs text-primary"
                    onClick={() => setSelectedLanes(laneIds.length === lanes.length ? [] : lanes.map((l) => l.id))}
                  >
                    {laneIds.length === lanes.length ? 'Ninguno' : 'Todos'}
                  </button>
                </div>
                <div className="max-h-48 overflow-y-auto space-y-1 rounded-lg border border-border p-2">
                  {lanes.map((lane) => (
                    <label key={lane.id} className="flex items-center gap-2 text-sm px-1 py-0.5 cursor-pointer text-ink">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#00799f]"
                        checked={laneIds.includes(lane.id)}
                        onChange={() => toggleLane(lane.id)}
                      />
                      {lane.name}
                    </label>
                  ))}
                </div>
              </div>
              <Button fullWidth onClick={generate} loading={loading}>
                <FileText className="h-4 w-4" />
                Generar reporte
              </Button>
            </div>
          </Card>
        </div>

        <div className="xl:col-span-2">
          {!report ? (
            <Card className="h-full flex flex-col items-center justify-center text-center py-20">
              <FileText className="h-10 w-10 text-text-secondary mb-3" />
              <p className="font-medium text-ink">Elige el tipo de reporte y genera la vista previa</p>
              <p className="text-sm text-text-secondary mt-1">
                Luego podrás exportarlo en CSV o imprimirlo / guardarlo como PDF.
              </p>
            </Card>
          ) : (
            <>
              <div className="flex flex-wrap justify-end gap-2 mb-3 print:hidden">
                <Button variant="outline" onClick={exportCsv}>
                  <Download className="h-4 w-4" />
                  Exportar CSV
                </Button>
                <Button variant="secondary" onClick={() => window.print()}>
                  <Printer className="h-4 w-4" />
                  Imprimir / PDF
                </Button>
              </div>

              <div id="report-print">
                <Card padding="lg">
                  <div className="flex items-start justify-between gap-4 border-b border-border pb-4 mb-5">
                    <div>
                      <p className="text-xs uppercase tracking-wider text-primary font-semibold">{APP_NAME}</p>
                      <h2 className="text-xl font-bold text-ink mt-1">{report.title}</h2>
                      <p className="text-sm text-text-secondary">{report.description}</p>
                    </div>
                    <div className="text-right text-xs text-text-secondary shrink-0">
                      <p>{report.periodLabel}</p>
                      <p>Generado: {formatDate(report.generatedAt)}</p>
                      <p>Por: {user?.displayName}</p>
                    </div>
                  </div>
                  <p className="text-xs text-text-secondary mb-4">Carriles: {report.lanesLabel}</p>

                  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
                    {report.kpis.map((kpi) => (
                      <div key={kpi.label} className="rounded-lg bg-surface-muted p-3">
                        <p className="text-xs text-text-secondary">{kpi.label}</p>
                        <p className="text-lg font-bold text-ink mt-0.5 break-words">{kpi.value}</p>
                      </div>
                    ))}
                  </div>

                  {report.chart.length > 0 && (
                    <div className="h-56 mb-6">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={report.chart}>
                          <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
                          <XAxis
                            dataKey="label"
                            tick={{ fontSize: 10, fill: 'var(--color-text-secondary)' }}
                            stroke="var(--color-border)"
                            interval={0}
                            angle={-20}
                            textAnchor="end"
                            height={50}
                          />
                          <YAxis tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" />
                          <Tooltip
                            contentStyle={{
                              borderRadius: '8px',
                              border: '1px solid var(--color-border)',
                              background: 'var(--color-surface)',
                              color: 'var(--color-ink)',
                              fontSize: '13px',
                            }}
                          />
                          <Bar
                            dataKey="value"
                            name={report.chartLabel}
                            fill="var(--color-primary)"
                            radius={[4, 4, 0, 0]}
                            isAnimationActive={false}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  )}

                  <div className="overflow-x-auto mb-6">
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="border-b border-border text-left">
                          {report.columns.map((column) => (
                            <th key={column} className="px-3 py-2 font-medium text-text-secondary whitespace-nowrap">
                              {column}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {report.rows.map((row, index) => (
                          <tr key={index} className="border-b border-border last:border-0">
                            {row.map((cell, cellIndex) => (
                              <td key={cellIndex} className="px-3 py-2 text-ink align-top">{cell}</td>
                            ))}
                          </tr>
                        ))}
                        {report.rows.length === 0 && (
                          <tr>
                            <td colSpan={report.columns.length} className="px-3 py-6 text-center text-text-secondary">
                              Sin registros en el período seleccionado.
                            </td>
                          </tr>
                        )}
                      </tbody>
                    </table>
                  </div>

                  {report.recommendations.length > 0 && (
                    <div className="rounded-lg border border-primary/20 bg-primary/5 p-4">
                      <p className="text-sm font-semibold text-ink mb-2">Conclusiones y recomendaciones</p>
                      <ul className="list-disc pl-5 space-y-1 text-sm text-ink">
                        {report.recommendations.map((recommendation) => (
                          <li key={recommendation}>{recommendation}</li>
                        ))}
                      </ul>
                    </div>
                  )}

                  <p className="text-[11px] text-text-secondary mt-6">
                    Fuente: detección por cámaras del sistema. Estacionamiento tarifado administrado por el {SEM_INFO.name}.
                  </p>
                </Card>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
