import { useMemo, useState } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { Clock, Flame, ParkingCircle, TrendingUp } from 'lucide-react'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { Heatmap } from '../components/analytics/Heatmap'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { ChartCard } from '../components/ui/ChartCard'
import { Select } from '../components/ui/Select'
import { StatCard } from '../components/ui/StatCard'
import {
  averageOccupancyByLane,
  dailyTrend,
  demandByHour,
  filterSamples,
  occupancyHeatmap,
  peakHours,
} from '../core/occupancy'
import { useOccupancyHistory, useScopedLanes } from '../hooks/useLiveData'
import { TOOLTIP_PROPS } from '../config/chartTheme'
import { ChartsPageSkeleton } from '../components/ui/PageSkeletons'


function barColor(value: number): string {
  if (value >= 80) return 'var(--color-danger)'
  if (value >= 50) return 'var(--color-warning)'
  return 'var(--color-success)'
}

/** Métricas de demanda y ocupación (perfil, módulo 5.6) */
export function StatisticsPage() {
  const reduceMotion = useReducedMotion()
  const lanes = useScopedLanes()
  const [laneFilter, setLaneFilter] = useState('all')
  const [period, setPeriod] = useState('14')
  const { samples, loading } = useOccupancyHistory(30)

  const laneIds = useMemo(
    () => (laneFilter === 'all' ? lanes.map((l) => l.id) : [laneFilter]),
    [laneFilter, lanes],
  )

  const data = useMemo(() => {
    const filtered = filterSamples(samples, laneIds, Number(period))
    const avgByLane = averageOccupancyByLane(filtered)
    const byHour = demandByHour(filtered)
    const overall = filtered.length
      ? Math.round(filtered.reduce((acc, s) => acc + s.occupancyPct, 0) / filtered.length)
      : 0
    const perLane = lanes
      .filter((l) => laneIds.includes(l.id))
      .map((l) => ({ laneName: l.name.replace('Carril ', ''), promedio: avgByLane[l.id] ?? 0 }))
      .sort((a, b) => b.promedio - a.promedio)

    return {
      byHour,
      overall,
      perLane,
      peak: peakHours(filtered, 1)[0],
      highHours: byHour.filter((h) => h.occupancy >= 80).length,
      heat: occupancyHeatmap(filtered),
      trend: dailyTrend(filtered),
      empty: filtered.length === 0,
    }
  }, [samples, laneIds, period, lanes])

  if (loading) return <ChartsPageSkeleton label="Cargando historial de ocupación" />

  return (
    <div>
      <PageHeader
        title="Estadísticas"
        description="Horas de mayor demanda y tasa de ocupación promedio por carril."
        action={
          <>
            <Select
              value={laneFilter}
              onChange={(e) => setLaneFilter(e.target.value)}
              options={[
                { value: 'all', label: 'Todos los carriles' },
                ...lanes.map((l) => ({ value: l.id, label: l.name })),
              ]}
              aria-label="Carril"
            />
            <Select
              value={period}
              onChange={(e) => setPeriod(e.target.value)}
              options={[
                { value: '7', label: 'Últimos 7 días' },
                { value: '14', label: 'Últimos 14 días' },
                { value: '30', label: 'Últimos 30 días' },
              ]}
              aria-label="Período"
            />
          </>
        }
      />

      {data.empty && (
        <Alert variant="info" className="mb-4">
          Todavía no hay historial de ocupación para este período. Se genera automáticamente cada vez
          que el detector (Python o navegador) escribe la ocupación de un carril.
        </Alert>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard title="Ocupación promedio" value={`${data.overall}%`} icon={<TrendingUp className="h-5 w-5" />} />
        <StatCard
          title="Hora de mayor demanda"
          value={data.peak?.hour ?? '—'}
          subtitle={data.peak ? `${data.peak.occupancy}% de ocupación` : undefined}
          icon={<Clock className="h-5 w-5" />}
        />
        <StatCard
          title="Carril más demandado"
          value={data.perLane[0]?.laneName ?? '—'}
          subtitle={data.perLane[0] ? `${data.perLane[0].promedio}% promedio` : undefined}
          icon={<ParkingCircle className="h-5 w-5" />}
        />
        <StatCard
          title="Horas con demanda alta"
          value={data.highHours}
          subtitle="Ocupación promedio ≥ 80%"
          accent="danger"
          icon={<Flame className="h-5 w-5" />}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <ChartCard title="Demanda por hora del día" description="Ocupación promedio en el período elegido.">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.byHour}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="hour" tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" />
              <YAxis
                tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
                stroke="var(--color-border)"
                unit="%"
                domain={[0, 100]}
              />
              <Tooltip {...TOOLTIP_PROPS} />
              <Bar isAnimationActive={!reduceMotion} dataKey="occupancy" name="Ocupación" radius={[4, 4, 0, 0]}>
                {data.byHour.map((h) => (
                  <Cell key={h.hour} fill={barColor(h.occupancy)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Ocupación promedio por carril"
          description="Porcentaje de espacios utilizados respecto de su capacidad."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data.perLane} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
              <XAxis
                type="number"
                domain={[0, 100]}
                tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
                stroke="var(--color-border)"
                unit="%"
              />
              <YAxis
                type="category"
                dataKey="laneName"
                tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }}
                stroke="var(--color-border)"
                width={130}
              />
              <Tooltip {...TOOLTIP_PROPS} />
              <Bar isAnimationActive={!reduceMotion} dataKey="promedio" name="Ocupación promedio" radius={[0, 4, 4, 0]}>
                {data.perLane.map((l) => (
                  <Cell key={l.laneName} fill={barColor(l.promedio)} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Mapa de calor de ocupación"
          description="Promedio por día de la semana y hora."
          className="lg:col-span-2"
          height={330}
        >
          <Heatmap data={data.heat} />
        </ChartCard>

        <ChartCard
          title="Tendencia diaria"
          description="Ocupación promedio por día."
          className="lg:col-span-2"
          height={240}
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data.trend}>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="day" tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" />
              <YAxis
                tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
                stroke="var(--color-border)"
                unit="%"
                domain={[0, 100]}
              />
              <Tooltip {...TOOLTIP_PROPS} />
              <Line isAnimationActive={!reduceMotion} type="monotone" dataKey="occupancy" name="Ocupación" stroke="var(--color-primary)" strokeWidth={2} dot={{ r: 2 }} />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  )
}
