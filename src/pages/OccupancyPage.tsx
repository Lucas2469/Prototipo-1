import { useEffect, useState } from 'react'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts'
import { PageHeader } from '../components/layout/Header'
import { StatCard } from '../components/ui/StatCard'
import { ChartCard } from '../components/ui/ChartCard'
import { Alert } from '../components/ui/Alert'
import { SkeletonCard } from '../components/ui/EmptyState'
import { ParkingCircle, TrendingUp, Car } from 'lucide-react'
import {
  getMockDashboardStats,
  getMockOccupancyByHour,
  getMockLaneUtilization,
} from '../mock/data'
import { formatPercent } from '../utils/cn'
import type { DashboardStats } from '../types'

export function OccupancyPage() {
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

  if (loading) {
    return (
      <div>
        <PageHeader title="Ocupación" description="Monitoreo de ocupación en tiempo real." />
        <div className="grid sm:grid-cols-3 gap-4">
          {Array.from({ length: 3 }).map((_, i) => (
            <SkeletonCard key={i} />
          ))}
        </div>
      </div>
    )
  }

  if (!stats) return null

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Ocupación"
        description="Monitoreo de ocupación en tiempo real."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — la ocupación en tiempo real se conectará con Firestore cuando esté
        disponible.
      </Alert>

      <div className="grid sm:grid-cols-3 gap-4 mb-6">
        <StatCard
          title="Ocupación actual"
          value={formatPercent(stats.occupancyRate)}
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          title="Espacios disponibles"
          value={stats.availableSpaces}
          accent="primary"
          icon={<Car className="h-5 w-5" />}
        />
        <StatCard
          title="Carriles monitoreados"
          value={stats.totalLanes}
          icon={<ParkingCircle className="h-5 w-5" />}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <ChartCard
          title="Ocupación por hora"
          description="Datos de demostración — no representan información real."
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={occupancyData}>
              <defs>
                <linearGradient id="occGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#00AEEF" stopOpacity={0.2} />
                  <stop offset="95%" stopColor="#00AEEF" stopOpacity={0} />
                </linearGradient>
              </defs>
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
              <Area
                type="monotone"
                dataKey="occupancy"
                stroke="#00AEEF"
                strokeWidth={2}
                fill="url(#occGrad)"
                name="Ocupación"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Disponibilidad por hora"
          description="Datos de demostración — no representan información real."
        >
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={occupancyData}>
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
              <Line
                type="monotone"
                dataKey="available"
                stroke="#00AEEF"
                strokeWidth={2}
                dot={{ fill: '#00AEEF', r: 3 }}
                name="Disponibilidad"
              />
            </LineChart>
          </ResponsiveContainer>
        </ChartCard>

        <ChartCard
          title="Utilización por carril"
          description="Datos de demostración — no representan información real."
          className="lg:col-span-2"
          height={220}
        >
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={laneUtilization}>
              <CartesianGrid strokeDasharray="3 3" stroke="#f0f0f0" />
              <XAxis dataKey="laneName" tick={{ fontSize: 11 }} stroke="#6B7280" />
              <YAxis tick={{ fontSize: 12 }} stroke="#6B7280" unit="%" />
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid #f0f0f0',
                  fontSize: '13px',
                }}
              />
              <Area
                type="monotone"
                dataKey="utilization"
                stroke="#08090A"
                fill="#08090A"
                fillOpacity={0.1}
                name="Utilización"
              />
            </AreaChart>
          </ResponsiveContainer>
        </ChartCard>
      </div>
    </div>
  )
}
