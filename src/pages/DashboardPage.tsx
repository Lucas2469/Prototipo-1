import { useEffect, useMemo } from 'react'
import { useReducedMotion } from '../hooks/useReducedMotion'
import { Link } from 'react-router-dom'
import {
  AlertTriangle,
  BarChart3,
  Camera,
  Car,
  Info,
  OctagonAlert,
  ParkingCircle,
  TrendingUp,
} from 'lucide-react'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Card, CardHeader } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { CameraStatusBadge } from '../components/ui/StatusBadge'
import { ROLE_LABELS } from '../config/navigation'
import { demandByHour, filterSamples, laneOccupancyRate, occupancyRate } from '../core/occupancy'
import { useAuth } from '../contexts/AuthContext'
import { useOccupancyHistory, useScopedLanesState, useCamerasState, useAlertsState, useMisplacedReportsState } from '../hooks/useLiveData'
import { camerasService } from '../services/cameras.service'
import { authService } from '../services/auth.service'
import { formatDate } from '../utils/cn'
import { CHART_GRID, CHART_AXIS, TOOLTIP_PROPS } from '../config/chartTheme'
import { DashboardSkeleton } from '../components/ui/PageSkeletons'
import type { SystemAlert } from '../types'


/** La severidad no puede ir solo en el color (WCAG 1.4.1): cada una tiene su forma y su texto */
const SEVERITY_LABEL: Record<SystemAlert['severity'], string> = {
  critical: 'Crítica',
  warning: 'Advertencia',
  info: 'Información',
}
const SEVERITY_ICON: Record<SystemAlert['severity'], { icon: typeof Info; color: string }> = {
  critical: { icon: OctagonAlert, color: 'text-danger' },
  warning: { icon: AlertTriangle, color: 'text-warning' },
  info: { icon: Info, color: 'text-primary' },
}

function SeverityIcon({ severity, pending }: { severity: SystemAlert['severity']; pending: boolean }) {
  const { icon: Icon, color } = SEVERITY_ICON[severity]
  return (
    <span className={`relative mt-0.5 shrink-0 ${color}`} aria-hidden="true">
      <Icon className="h-4 w-4" />
      {/* Pendiente: un punto que late en la esquina */}
      {pending && <span className="live-dot absolute -right-1 -top-1 h-2 w-2 rounded-full bg-current" />}
    </span>
  )
}

export function DashboardPage() {
  const reduceMotion = useReducedMotion()
  const { user } = useAuth()
  const { lanes, loading: lanesLoading } = useScopedLanesState()
  const { cameras, loading: camerasLoading } = useCamerasState()
  const { alerts, loading: alertsLoading } = useAlertsState()
  const { reports: misplaced, loading: misplacedLoading } = useMisplacedReportsState()
  const { samples } = useOccupancyHistory(7)

  const laneIds = useMemo(() => lanes.map((l) => l.id), [lanes])
  const laneIdSet = useMemo(() => new Set(laneIds), [laneIds])
  const scopedCameras = useMemo(
    () => cameras.filter((c) => laneIdSet.has(c.laneId)),
    [cameras, laneIdSet],
  )
  const scopedAlerts = useMemo(
    () => alerts.filter((a) => !a.laneId || laneIdSet.has(a.laneId)),
    [alerts, laneIdSet],
  )

  // Marca como desconectadas las cámaras que dejaron de enviar latidos
  useEffect(() => {
    if (scopedCameras.length === 0) return
    const check = () => void camerasService.checkStale(scopedCameras)
    check()
    const timer = setInterval(check, 60000)
    return () => clearInterval(timer)
  }, [scopedCameras])

  const available = lanes.reduce((acc, l) => acc + l.availableSpaces, 0)
  const occupied = lanes.reduce((acc, l) => acc + l.occupiedSpaces, 0)
  const totalSpaces = lanes.reduce((acc, l) => acc + l.totalSpaces, 0)
  const pendingAlerts = scopedAlerts.filter((a) => a.status === 'pending').length
  const pendingMisplaced = misplaced.filter(
    (r) => laneIdSet.has(r.laneId) && r.status === 'pending',
  ).length

  const hourly = useMemo(() => {
    const todayStart = new Date()
    todayStart.setHours(0, 0, 0, 0)
    const today = demandByHour(
      filterSamples(samples, laneIds, 1).filter((s) => new Date(s.hourStart) >= todayStart),
    )
    const week = demandByHour(filterSamples(samples, laneIds, 7))
    return week.map((w) => ({
      hour: w.hour,
      promedio: w.occupancy,
      hoy: today.find((t) => t.hour === w.hour)?.occupancy,
    }))
  }, [samples, laneIds])

  const hasHourly = hourly.some((h) => h.hoy !== undefined || h.promedio > 0)

  const utilization = lanes.map((lane) => ({
    laneName: lane.name.replace('Carril ', ''),
    ocupacion: laneOccupancyRate(lane),
  }))

  if (lanesLoading || camerasLoading || alertsLoading || misplacedLoading) return <DashboardSkeleton />

  return (
    <div>
      <PageHeader
        title="Dashboard"
        description={
          user?.role === 'admin_carril'
            ? `${ROLE_LABELS.admin_carril}: ${lanes.length} carril(es) a tu cargo, en tiempo real.`
            : 'Supervisión general del estacionamiento tarifado del municipio de Cercado.'
        }
      />

      {!authService.isConfigured && (
        <Alert variant="warning" title="Modo demostración" className="mb-4">
          Firebase no está configurado (.env vacío): los datos que ves son locales de este navegador.
          Con las credenciales cargadas, estas mismas pantallas leen y escriben en Firestore.
        </Alert>
      )}

      {/* Los indicadores caen en cascada girando en 3D */}
      <div className="stagger-3d grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title="Carriles"
          value={lanes.length}
          subtitle={`${totalSpaces} espacios registrados`}
          icon={<ParkingCircle className="h-5 w-5" />}
        />
        <StatCard
          title="Espacios disponibles"
          value={available}
          progress={totalSpaces > 0 ? (available / totalSpaces) * 100 : 0}
          accent="success"
          subtitle="Detectados en este momento"
          icon={<Car className="h-5 w-5" />}
        />
        <StatCard
          title="Espacios ocupados"
          value={occupied}
          progress={totalSpaces > 0 ? (occupied / totalSpaces) * 100 : 0}
          accent="danger"
          icon={<Car className="h-5 w-5" />}
        />
        <StatCard
          title="Tasa de ocupación"
          value={`${occupancyRate(occupied, available + occupied)}%`}
          progress={occupancyRate(occupied, available + occupied)}
          subtitle="Sobre espacios con información"
          icon={<TrendingUp className="h-5 w-5" />}
        />
        <StatCard
          title="Cámaras en línea"
          value={`${scopedCameras.filter((c) => c.status === 'online').length}/${scopedCameras.length}`}
          progress={
            scopedCameras.length > 0
              ? (scopedCameras.filter((c) => c.status === 'online').length / scopedCameras.length) * 100
              : 0
          }
          accent="success"
          icon={<Camera className="h-5 w-5" />}
        />
        <StatCard
          title="Cámaras desconectadas"
          value={scopedCameras.filter((c) => c.status === 'offline').length}
          accent="warning"
          icon={<Camera className="h-5 w-5" />}
        />
        <StatCard title="Alertas pendientes" value={pendingAlerts} accent="warning" icon={<AlertTriangle className="h-5 w-5" />} />
        <StatCard
          title="Mal estacionados por revisar"
          value={pendingMisplaced}
          accent="info"
          icon={<BarChart3 className="h-5 w-5" />}
        />
      </div>

      <div className="grid lg:grid-cols-2 gap-6 mb-6">
        <Card>
          <CardHeader title="Ocupación por hora" description="Hoy frente al promedio de los últimos 7 días." />
          <div className="relative">
          {!hasHourly && (
            <p className="absolute inset-0 z-10 flex items-center justify-center text-center text-sm text-text-secondary px-8">
              Todavía no hay registros de ocupación por hora. Se llenará a medida que las cámaras envíen detecciones.
            </p>
          )}
          <ResponsiveContainer width="100%" height={260}>
            <AreaChart data={hourly}>
              <defs>
                <linearGradient id="dashGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="var(--color-primary)" stopOpacity={0.45} />
                  <stop offset="95%" stopColor="var(--color-primary)" stopOpacity={0} />
                </linearGradient>

              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} />
              <XAxis dataKey="hour" tick={{ fontSize: 12, fill: CHART_AXIS }} stroke={CHART_GRID} />
              <YAxis tick={{ fontSize: 12, fill: CHART_AXIS }} stroke={CHART_GRID} unit="%" domain={[0, 100]} />
              <Tooltip {...TOOLTIP_PROPS} />
              <Legend />
              <Area
                isAnimationActive={!reduceMotion}
                type="monotone"
                dataKey="hoy"
                name="Hoy"
                stroke="var(--color-primary)"
                strokeWidth={2}
                fill="url(#dashGrad)"
                connectNulls
                animationDuration={1200}
                animationEasing="ease-out"
              />
              <Line
                isAnimationActive={!reduceMotion}
                type="monotone"
                dataKey="promedio"
                name="Promedio 7 días"
                stroke="var(--color-ink)"
                strokeDasharray="4 4"
                dot={false}
                animationDuration={1400}
              />
            </AreaChart>
          </ResponsiveContainer>
          </div>
        </Card>

        <Card>
          <CardHeader title="Ocupación actual por carril" description="Porcentaje de espacios ocupados ahora mismo." />
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={utilization} layout="vertical" margin={{ left: 10 }}>
              <defs>
                <linearGradient id="barGradLane" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="var(--color-primary)" stopOpacity={0.45} />
                  <stop offset="100%" stopColor="var(--color-primary)" stopOpacity={1} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={CHART_GRID} horizontal={false} />
              <XAxis type="number" domain={[0, 100]} tick={{ fontSize: 12, fill: CHART_AXIS }} stroke={CHART_GRID} unit="%" />
              <YAxis
                type="category"
                dataKey="laneName"
                tick={{ fontSize: 11, fill: CHART_AXIS }}
                stroke={CHART_GRID}
                width={130}
              />
              <Tooltip {...TOOLTIP_PROPS} />
              {/* Las barras crecen desde cero al entrar y se deslizan cuando cambia la ocupación en vivo */}
              <Bar
                isAnimationActive={!reduceMotion}
                dataKey="ocupacion"
                name="Ocupación"
                fill="url(#barGradLane)"
                radius={[0, 6, 6, 0]}
                animationDuration={1100}
                animationEasing="ease-out"
              />
            </BarChart>
          </ResponsiveContainer>
        </Card>
      </div>

      <div className="grid lg:grid-cols-2 gap-6">
        <Card>
          <CardHeader
            title="Estado de las cámaras"
            action={<Link to="/cameras" className="text-sm text-primary">Ver panel</Link>}
          />
          <ul className="divide-y divide-border">
            {scopedCameras.map((camera) => (
              <li key={camera.id} className="flex items-center gap-3 py-2.5 px-2 -mx-2 rounded-lg">
                <span className="relative shrink-0" aria-hidden="true">
                  <Camera className="h-4 w-4 text-text-secondary" />
                  {/* Punto vivo: verde late si transmite, rojo late si se cayó */}
                  <span
                    className={`${camera.status === 'offline' ? 'live-dot ' : ''}absolute -right-1 -top-1 h-2 w-2 rounded-full ${
                      camera.status === 'online' ? 'bg-success' : camera.status === 'offline' ? 'bg-danger' : 'bg-unknown'
                    }`}
                  />
                </span>
                <span className="flex-1 min-w-0">
                  <span className="block text-sm font-medium text-ink truncate">{camera.name}</span>
                  <span className="block text-xs text-text-secondary truncate">{camera.laneName}</span>
                </span>
                {camera.status === 'online' && camera.diagnostics?.fps ? (
                  <span className="text-xs text-text-secondary tabular-nums hidden sm:block">
                    {camera.diagnostics.fps.toFixed(1)} FPS
                  </span>
                ) : null}
                <CameraStatusBadge status={camera.status} />
              </li>
            ))}
            {scopedCameras.length === 0 && (
              <li className="py-6 text-sm text-text-secondary text-center">
                Sin cámaras registradas.{' '}
                <Link to="/cameras/connect" className="text-primary">Conectar una cámara</Link>
              </li>
            )}
          </ul>
        </Card>

        <Card>
          <CardHeader
            title="Eventos recientes"
            action={<Link to="/alerts" className="text-sm text-primary">Ver alertas</Link>}
          />
          <ul className="space-y-1">
            {scopedAlerts.slice(0, 6).map((alert) => (
              <li key={alert.id}>
                <Link to={alert.link ?? '/alerts'} className="row-3d flex items-start gap-3 p-2.5 rounded-lg hover:bg-ink/5">
                  <SeverityIcon severity={alert.severity} pending={alert.status === 'pending'} />
                  <span className="flex-1 min-w-0">
                    <span className="block text-sm font-medium text-ink">
                      <span className="sr-only">{SEVERITY_LABEL[alert.severity]}: </span>
                      {alert.title}
                    </span>
                    <span className="block text-xs text-text-secondary">{alert.message}</span>
                  </span>
                  <span className="text-xs text-text-secondary shrink-0">{formatDate(alert.createdAt)}</span>
                </Link>
              </li>
            ))}
            {scopedAlerts.length === 0 && (
              <li className="py-6 text-sm text-text-secondary text-center">Sin eventos registrados.</li>
            )}
          </ul>
        </Card>
      </div>
    </div>
  )
}
