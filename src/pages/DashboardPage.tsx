import { useEffect, useState } from 'react'
import {
  ParkingCircle,
  Car,
  Camera,
  AlertTriangle,
  BarChart3,
  TrendingUp,
} from 'lucide-react'
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
} from 'recharts'
import { PageHeader } from '../components/layout/Header'
import { StatCard } from '../components/ui/StatCard'
import { Card, CardHeader } from '../components/ui/Card'
import { SkeletonCard } from '../components/ui/EmptyState'
import {
  getMockDashboardStats,
  getMockOccupancyByHour,
  getMockLaneUtilization,
} from '../mock/data'
import { formatPercent } from '../utils/cn'
import type { DashboardStats } from '../types'

export function DashboardPage() {
  const [stats, setStats] = useState<DashboardStats | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    const timer = setTimeout(() => {
      setStats(getMockDashboardStats())
      setLoading(false)
    }, 600)
    return () => clearTimeout(timer)
  }, [])

  const occupancyData = getMockOccupancyByHour()
  const laneUtilization = getMockLaneUtilization()

  if (loading) {
    return (
      <div>
        <PageHeader
          title="Dashboard"
          description="Resumen general del sistema de estacionamiento."
        />
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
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
        title="Dashboard"
        description="Resumen general del sistema de estacionamiento."
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Total carriles"
          value={stats.totalLanes}
          icon={<ParkingCircle className="h-5 w-5" />}
        />
        <StatCard
          title="Total espacios"
          value={stats.totalSpaces}
          icon={<BarChart3 className="h-5 w-5" />}
        />
        <StatCard
          title="Espacios disponibles"
          value={stats.availableSpaces}
          accent="primary"
          icon={<Car className="h-5 w-5" />}
        />
        <StatCard
          title="Espacios ocupados"
          value={stats.occupiedSpaces}
          accent="neutral"
          icon={<Car className="h-5 w-5" />}
        />
        <StatCard
          title="Ocupación"
          value={formatPercent(stats.occupancyRate)}
          subtitle="Del total de espacios"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          title="Cámaras conectadas"
          value={stats.camerasOnline}
          accent="primary"
          icon={<Camera className="h-5 w-5" />}
        />
        <StatCard
          title="Cámaras desconectadas"
          value={stats.camerasOffline}
          accent="danger"
          icon={<Camera className="h-5 w-5" />}
        />
        <StatCard
          title="Alertas pendientes"
          value={stats.pendingAlerts}
          accent="danger"
          icon={<AlertTriangle className="h-5 w-5" />}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Ocupación durante el día"
            description="Datos de demostración — no representan información real."
          />
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={occupancyData}>
              <defs>
                <linearGradient id="occupancyGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="hour" tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" />
              <YAxis tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" unit="%" />
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-ink)',
                  fontSize: '13px',
                }}
              />
              <Area
                type="monotone"
                dataKey="occupancy"
                stroke="var(--color-primary)"
                strokeWidth={2}
                fill="url(#occupancyGrad)"
                name="Ocupación"
              />
            </AreaChart>
          </ResponsiveContainer>
        </Card>

        <Card>
          <CardHeader
            title="Utilización por carril"
            description="Datos de demostración — no representan información real."
          />
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={laneUtilization} layout="vertical">
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" horizontal={false} />
              <XAxis type="number" tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" unit="%" />
              <YAxis
                type="category"
                dataKey="laneName"
                tick={{ fontSize: 11, fill: 'var(--color-text-secondary)' }}
                stroke="var(--color-border)"
                width={100}
              />
              <Tooltip
                contentStyle={{
                  borderRadius: '8px',
                  border: '1px solid var(--color-border)',
                  backgroundColor: 'var(--color-surface)',
                  color: 'var(--color-ink)',
                  fontSize: '13px',
                }}
              />
              <Bar dataKey="utilization" fill="var(--color-primary)" radius={[0, 4, 4, 0]} name="Utilización" />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>
    </div>
  )
}
