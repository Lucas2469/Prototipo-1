import { useEffect, useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts'
import { PageHeader } from '../components/layout/Header'
import { ChartCard } from '../components/ui/ChartCard'
import { Alert } from '../components/ui/Alert'
import { SkeletonCard } from '../components/ui/EmptyState'
import {
  getMockOccupancyByHour,
  getMockLaneUtilization,
  getMockDashboardStats,
} from '../mock/data'
import type { DashboardStats } from '../types'

const PIE_COLORS = ['#00AEEF', '#374151', '#9CA3AF', '#E31B23']

export function StatisticsPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => {
      setStats(getMockDashboardStats())
      setLoading(false)
    }, 500)
    return () => clearTimeout(timer)
  }, [])

  const occupancyData = getMockOccupancyByHour()
  const laneUtilization = getMockLaneUtilization()

  const spaceDistribution = stats
    ? [
        { name: 'Disponibles', value: stats.availableSpaces },
        { name: 'Ocupados', value: stats.occupiedSpaces },
        {
          name: 'Sin info',
          value: stats.totalSpaces - stats.availableSpaces - stats.occupiedSpaces,
        },
      ].filter((d) => d.value > 0)
    : []

  if (loading) {
    return (
      <div>
        <PageHeader title="Estadísticas" description="Análisis y estadísticas del sistema." />
        <div className="grid lg:grid-cols-2 gap-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    )
  }

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Estadísticas"
        description="Análisis de ocupación, demanda y utilización."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — las estadísticas reales se calcularán desde Firestore.
      </Alert>

      <div className="grid lg:grid-cols-2 gap-6">
        <ChartCard
          title="Demanda por horario"
          description="Horarios de mayor demanda — datos de demostración."
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={occupancyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="hour" tick={{ fontSize: 12 }} stroke="#6B7280" />
              <YAxis tick={{ fontSize: 12 }} stroke="#6B7280" unit="%" />
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #f0f0f0',
                  fontSize: '13px',
                }}
              />
              <Bar dataKey="occupancy" fill="#00AEEF" radius={[4, 4, 0, 0]} name="Demanda" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Distribución de espacios"
          description="Estado actual — datos de demostración."
        >
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={spaceDistribution}
                cx="50%"
                cy="50%"
                innerRadius={60}
                outerRadius={90}
                paddingAngle={3}
                dataKey="value"
                nameKey="name"
              >
                {spaceDistribution.map((_, i) => (
                  <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #f0f0f0',
                  fontSize: '13px',
                }}
              />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Utilización por carril"
          description="Comparativa entre carriles — datos de demostración."
          className="lg:col-span-2"
          height={240}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={laneUtilization} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 12 }} stroke="#6B7280" unit="%" />
              <YAxis
                type="category"
                dataKey="laneName"
                tick={{ fontSize: 11 }}
                stroke="#6B7280"
                width={100}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #f0f0f0',
                  fontSize: '13px',
                }}
              />
              <Bar
                dataKey="utilization"
                fill="#08090A"
                radius={[0, 4, 4, 0]}
                name="Utilización"
              />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Evolución de disponibilidad"
          description="Tendencia durante el día — datos de demostración."
          className="lg:col-span-2"
          height={240}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={occupancyData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="hour" tick={{ fontSize: 12 }} stroke="#6B7280" />
              <YAxis tick={{ fontSize: 12 }} stroke="#6B7280" unit="%" />
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #f0f0f0',
                  fontSize: '13px',
                }}
              />
              <Bar dataKey="available" fill="#00AEEF" radius={[4, 4, 0, 0]} name="Disponibilidad" />
            </BarChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  )
}
