import { useMemo } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { Link } from 'react-router-dom'
import { Camera, Car, Hand, ParkingCircle, TrendingUp } from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { PageHeader } from '../components/layout/Header'
import { ParkingSpaceGrid } from '../components/parking/ParkingSpace'
import { Card, CardHeader } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { LaneStatusBadge } from '../components/ui/StatusBadge'
import {
  availabilityLevel,
  demandByHour,
  filterSamples,
  laneOccupancyRate,
  occupancyRate,
} from '../core/occupancy'
import { useOccupancyHistory, useScopedLanesState, useAllSpacesState, useCamerasState } from '../hooks/useLiveData'
import { cn, formatDate } from '../utils/cn'
import { TOOLTIP_PROPS } from '../config/chartTheme'
import { ChartsPageSkeleton } from '../components/ui/PageSkeletons'

const BAR_COLORS = {
  high: 'bg-primary',
  low: 'bg-ink/60',
  full: 'bg-occupied',
  unavailable: 'bg-border',
}

export function OccupancyPage() {
  const reduceMotion = useReducedMotion()
  const { lanes, loading: lanesLoading } = useScopedLanesState()
  const { spaces, loading: spacesLoading } = useAllSpacesState()
  const { cameras, loading: camerasLoading } = useCamerasState()
  const { samples, loading: historyLoading } = useOccupancyHistory(2)

  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes])
  const scopedSpaces = useMemo(
    () => spaces.filter((s) => laneIds.includes(s.laneId)),
    [spaces, laneIds],
  )

  const available = lanes.reduce((acc, l) => acc + l.availableSpaces, 0)
  const occupied = lanes.reduce((acc, l) => acc + l.occupiedSpaces, 0)
  const unknown = scopedSpaces.length - available - occupied

  const today = useMemo(() => {
    const start = new Date()
    start.setHours(0, 0, 0, 0)
    return demandByHour(filterSamples(samples, laneIds, 1).filter((s) => new Date(s.hourStart) >= start))
  }, [samples, laneIds])

  if (lanesLoading || spacesLoading || camerasLoading || historyLoading) return <ChartsPageSkeleton />

  return (
    <div>
      <PageHeader
        title="Ocupación en vivo"
        description="Estado de cada espacio, sincronizado con lo que detectan las cámaras."
      />

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Ocupación actual"
          value={`${occupancyRate(occupied, available + occupied)}%`}
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard title="Espacios disponibles" value={available} accent="success" icon={<Car className="h-5 w-5" />} />
        <StatCard title="Carriles monitoreados" value={lanes.length} icon={<ParkingCircle className="h-5 w-5" />} />
        <StatCard
          title="Espacios sin información"
          value={unknown < 0 ? 0 : unknown}
          accent={unknown > 0 ? 'warning' : 'neutral'}
          icon={<Camera className="h-5 w-5" />}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-4 mb-6">
        {lanes.map((lane) => {
          const rate = laneOccupancyRate(lane)
          const level = availabilityLevel(lane)
          const laneSpaces = scopedSpaces
            .filter((s) => s.laneId === lane.id)
            .sort((a, b) => a.number - b.number)
          const camera = cameras.find((c) => c.laneId === lane.id)

          return (
            <Card key={lane.id}>
              <div className="flex items-start justify-between gap-3 mb-3">
                <div className="min-w-0">
                  <Link to={`/lanes/${lane.id}`} className="font-semibold text-ink hover:text-primary">
                    {lane.name}
                  </Link>
                  <p className="text-xs text-text-secondary flex items-center gap-1 mt-0.5">
                    {lane.status === 'contingency' ? <Hand className="h-3 w-3" /> : <Camera className="h-3 w-3" />}
                    {lane.status === 'contingency'
                      ? 'Actualización manual (contingencia)'
                      : camera
                        ? `${camera.name} · ${camera.status === 'online' ? 'en línea' : camera.status === 'offline' ? 'desconectada' : 'conectando'}`
                        : 'Sin cámara asignada'}
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <p className="text-2xl font-bold text-primary tabular-nums leading-none">
                    {lane.availableSpaces}
                    <span className="text-sm text-text-secondary font-medium">/{lane.totalSpaces}</span>
                  </p>
                  <LaneStatusBadge status={lane.status} className="mt-1" />
                </div>
              </div>

              <div className="h-2 rounded-full bg-surface-muted overflow-hidden mb-3">
                <div
                  className={cn('h-full w-full origin-left rounded-full transition-transform duration-700', BAR_COLORS[level])}
                  style={{ transform: `scaleX(${rate / 100})` }}
                />
              </div>

              <ParkingSpaceGrid spaces={laneSpaces} size="sm" />
              <p className="text-xs text-text-secondary mt-3">
                Última actualización: {formatDate(lane.updatedAt)}
              </p>
            </Card>
          )
        })}
      </div>

      <Card>
        <CardHeader title="Ocupación de hoy por hora" description="Promedio de los carriles a tu cargo." />
        <div className="h-64">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={today}>
              <defs>
                <linearGradient id="occGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.25} />
                  <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="var(--color-border)" />
              <XAxis dataKey="hour" tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }} stroke="var(--color-border)" />
              <YAxis
                tick={{ fontSize: 12, fill: 'var(--color-text-secondary)' }}
                stroke="var(--color-border)"
                unit="%"
                domain={[0, 100]}
              />
              <Tooltip {...TOOLTIP_PROPS} />
              <Area
                isAnimationActive={!reduceMotion}
                type="monotone"
                dataKey="occupancy"
                name="Ocupación"
                stroke="var(--color-primary)"
                strokeWidth={2}
                fill="url(#occGrad)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  )
}
