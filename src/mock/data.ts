/**
 * MOCK DATA — Datos de prueba temporales.
 * Separados de servicios reales. Eliminar cuando el backend esté disponible.
 */

import type {
  AppNotification,
  AppUser,
  Camera,
  DashboardStats,
  Lane,
  LaneRate,
  LaneScheduleEntry,
  LaneUtilization,
  MisplacedVehicleReport,
  OccupancyDataPoint,
  ParkingSpace,
  ReportSummary,
  SystemAlert,
  SystemSettings,
} from '../types'

export const MOCK_USERS: AppUser[] = [
  {
    uid: 'mock-conductor',
    email: 'conductor@demo.local',
    displayName: 'Usuario Conductor',
    role: 'conductor',
    active: true,
    createdAt: '2025-01-15T10:00:00Z',
  },
  {
    uid: 'mock-admin-carril',
    email: 'admin.carril@demo.local',
    displayName: 'Admin Carril',
    role: 'admin_carril',
    active: true,
    createdAt: '2025-01-15T10:00:00Z',
  },
  {
    uid: 'mock-admin-sistema',
    email: 'admin@demo.local',
    displayName: 'Administrador Sistema',
    role: 'admin_sistema',
    active: true,
    createdAt: '2025-01-15T10:00:00Z',
  },
]

export const MOCK_LANES: Lane[] = [
  {
    id: 'lane-001',
    name: 'Carril Av. Heroínas',
    address: 'Av. Heroínas entre Ayacucho y Lanza',
    latitude: -17.3928,
    longitude: -66.1569,
    status: 'active',
    totalSpaces: 12,
    availableSpaces: 5,
    occupiedSpaces: 7,
    ratePerHour: 3.5,
    currency: 'BOB',
    schedules: [
      { day: 'Lun-Vie', open: '08:00', close: '20:00' },
      { day: 'Sáb', open: '09:00', close: '14:00' },
    ],
    cameraId: 'cam-001',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'lane-002',
    name: 'Carril Calle Ravelo',
    address: 'Calle Ravelo, zona central',
    latitude: -17.3945,
    longitude: -66.1582,
    status: 'active',
    totalSpaces: 8,
    availableSpaces: 2,
    occupiedSpaces: 6,
    ratePerHour: 3.0,
    currency: 'BOB',
    schedules: [{ day: 'Lun-Dom', open: '07:00', close: '22:00' }],
    cameraId: 'cam-002',
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'lane-003',
    name: 'Carril Av. América',
    address: 'Av. América esquina Petatera',
    latitude: -17.391,
    longitude: -66.1545,
    status: 'contingency',
    totalSpaces: 10,
    availableSpaces: 0,
    occupiedSpaces: 0,
    ratePerHour: 4.0,
    currency: 'BOB',
    schedules: [{ day: 'Lun-Vie', open: '08:00', close: '18:00' }],
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'lane-004',
    name: 'Carril Calle España',
    address: 'Calle España, Cercado',
    latitude: -17.396,
    longitude: -66.1595,
    status: 'active',
    totalSpaces: 6,
    availableSpaces: 4,
    occupiedSpaces: 2,
    ratePerHour: 2.5,
    currency: 'BOB',
    schedules: [{ day: 'Lun-Sáb', open: '08:00', close: '19:00' }],
    cameraId: 'cam-004',
    updatedAt: new Date().toISOString(),
  },
]

export const MOCK_SPACES: ParkingSpace[] = [
  { id: 'sp-001-01', laneId: 'lane-001', number: 1, label: '01', status: 'occupied' },
  { id: 'sp-001-02', laneId: 'lane-001', number: 2, label: '02', status: 'available' },
  { id: 'sp-001-03', laneId: 'lane-001', number: 3, label: '03', status: 'available' },
  { id: 'sp-001-04', laneId: 'lane-001', number: 4, label: '04', status: 'occupied' },
  { id: 'sp-001-05', laneId: 'lane-001', number: 5, label: '05', status: 'occupied' },
  { id: 'sp-001-06', laneId: 'lane-001', number: 6, label: '06', status: 'available' },
  { id: 'sp-001-07', laneId: 'lane-001', number: 7, label: '07', status: 'occupied' },
  { id: 'sp-001-08', laneId: 'lane-001', number: 8, label: '08', status: 'camera_offline' },
  { id: 'sp-001-09', laneId: 'lane-001', number: 9, label: '09', status: 'available' },
  { id: 'sp-001-10', laneId: 'lane-001', number: 10, label: '10', status: 'occupied' },
  { id: 'sp-001-11', laneId: 'lane-001', number: 11, label: '11', status: 'available' },
  { id: 'sp-001-12', laneId: 'lane-001', number: 12, label: '12', status: 'occupied' },
]

export const MOCK_CAMERAS: Camera[] = [
  {
    id: 'cam-001',
    name: 'Cámara Heroínas Norte',
    laneId: 'lane-001',
    laneName: 'Carril Av. Heroínas',
    status: 'online',
    lastConnection: new Date().toISOString(),
    detectedSpaces: 12,
    processingStatus: 'Activo',
  },
  {
    id: 'cam-002',
    name: 'Cámara Ravelo',
    laneId: 'lane-002',
    laneName: 'Carril Calle Ravelo',
    status: 'processing',
    lastConnection: new Date(Date.now() - 120000).toISOString(),
    detectedSpaces: 8,
    processingStatus: 'Procesando frame',
  },
  {
    id: 'cam-003',
    name: 'Cámara América',
    laneId: 'lane-003',
    laneName: 'Carril Av. América',
    status: 'offline',
    lastConnection: new Date(Date.now() - 3600000).toISOString(),
    processingStatus: 'Sin conexión',
  },
  {
    id: 'cam-004',
    name: 'Cámara España',
    laneId: 'lane-004',
    laneName: 'Carril Calle España',
    status: 'online',
    lastConnection: new Date().toISOString(),
    detectedSpaces: 6,
    processingStatus: 'Activo',
  },
]

export const MOCK_NOTIFICATIONS: AppNotification[] = [
  {
    id: 'notif-001',
    type: 'camera',
    title: 'Cámara desconectada',
    message: 'La cámara del Carril Av. América perdió conexión.',
    read: false,
    createdAt: new Date(Date.now() - 1800000).toISOString(),
    link: '/cameras',
  },
  {
    id: 'notif-002',
    type: 'availability',
    title: 'Espacios disponibles',
    message: 'Hay 5 espacios disponibles en Carril Av. Heroínas.',
    read: false,
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    link: '/map',
  },
  {
    id: 'notif-003',
    type: 'misplaced_vehicle',
    title: 'Vehículo mal estacionado detectado',
    message: 'Reporte informativo en Carril Calle Ravelo, espacio 03.',
    read: true,
    createdAt: new Date(Date.now() - 7200000).toISOString(),
    link: '/misplaced-vehicles',
  },
]

export const MOCK_MISPLACED_VEHICLES: MisplacedVehicleReport[] = [
  {
    id: 'mv-001',
    laneId: 'lane-002',
    laneName: 'Carril Calle Ravelo',
    spaceId: 'sp-002-03',
    spaceLabel: '03',
    cameraId: 'cam-002',
    detectedAt: new Date(Date.now() - 5400000).toISOString(),
    type: 'Estacionamiento fuera de línea',
    status: 'pending',
    confidence: 0.87,
  },
  {
    id: 'mv-002',
    laneId: 'lane-001',
    laneName: 'Carril Av. Heroínas',
    spaceId: 'sp-001-05',
    spaceLabel: '05',
    cameraId: 'cam-001',
    detectedAt: new Date(Date.now() - 86400000).toISOString(),
    type: 'Ocupación doble',
    status: 'reviewed',
    confidence: 0.92,
  },
]

export function getMockDashboardStats(): DashboardStats {
  const totalSpaces = MOCK_LANES.reduce((s, l) => s + l.totalSpaces, 0)
  const availableSpaces = MOCK_LANES.reduce((s, l) => s + l.availableSpaces, 0)
  const occupiedSpaces = MOCK_LANES.reduce((s, l) => s + l.occupiedSpaces, 0)
  const camerasOnline = MOCK_CAMERAS.filter((c) => c.status === 'online').length
  const camerasOffline = MOCK_CAMERAS.filter((c) => c.status === 'offline').length

  return {
    totalLanes: MOCK_LANES.length,
    totalSpaces,
    availableSpaces,
    occupiedSpaces,
    occupancyRate: totalSpaces > 0 ? (occupiedSpaces / totalSpaces) * 100 : 0,
    camerasOnline,
    camerasOffline,
    pendingAlerts: MOCK_NOTIFICATIONS.filter((n) => !n.read).length,
  }
}

export function getMockOccupancyByHour(): OccupancyDataPoint[] {
  return [
    { hour: '06:00', occupancy: 15, available: 85 },
    { hour: '08:00', occupancy: 45, available: 55 },
    { hour: '10:00', occupancy: 72, available: 28 },
    { hour: '12:00', occupancy: 85, available: 15 },
    { hour: '14:00', occupancy: 68, available: 32 },
    { hour: '16:00', occupancy: 78, available: 22 },
    { hour: '18:00', occupancy: 55, available: 45 },
    { hour: '20:00', occupancy: 30, available: 70 },
  ]
}

export function getMockLaneUtilization(): LaneUtilization[] {
  return MOCK_LANES.map((lane) => ({
    laneName: lane.name.replace('Carril ', ''),
    utilization:
      lane.totalSpaces > 0
        ? Math.round((lane.occupiedSpaces / lane.totalSpaces) * 100)
        : 0,
  }))
}

export const MOCK_ALERTS: SystemAlert[] = [
  {
    id: 'alert-001',
    title: 'Cámara desconectada',
    message: 'La cámara del Carril Av. América no responde desde hace más de 1 hora.',
    severity: 'critical',
    status: 'pending',
    source: 'Cámara América',
    createdAt: new Date(Date.now() - 3600000).toISOString(),
    link: '/cameras',
  },
  {
    id: 'alert-002',
    title: 'Alta ocupación detectada',
    message: 'El Carril Calle Ravelo supera el 75% de ocupación.',
    severity: 'warning',
    status: 'pending',
    source: 'Monitoreo de ocupación',
    createdAt: new Date(Date.now() - 1800000).toISOString(),
    link: '/occupancy',
  },
  {
    id: 'alert-003',
    title: 'Modo contingencia activo',
    message: 'El Carril Av. América opera en modo manual por falla de cámara.',
    severity: 'warning',
    status: 'acknowledged',
    source: 'Carril Av. América',
    createdAt: new Date(Date.now() - 7200000).toISOString(),
    link: '/lanes/lane-003',
  },
  {
    id: 'alert-004',
    title: 'Vehículo mal estacionado',
    message: 'Reporte informativo pendiente de revisión en Carril Calle Ravelo.',
    severity: 'info',
    status: 'pending',
    source: 'Visión artificial',
    createdAt: new Date(Date.now() - 5400000).toISOString(),
    link: '/misplaced-vehicles',
  },
]

export const MOCK_REPORTS: ReportSummary[] = [
  {
    id: 'rep-001',
    title: 'Ocupación semanal',
    description: 'Resumen de ocupación por carril durante la última semana.',
    type: 'occupancy',
    generatedAt: new Date(Date.now() - 86400000).toISOString(),
    period: 'Últimos 7 días',
  },
  {
    id: 'rep-002',
    title: 'Demanda por horario',
    description: 'Horarios de mayor demanda de estacionamiento.',
    type: 'demand',
    generatedAt: new Date(Date.now() - 172800000).toISOString(),
    period: 'Últimos 30 días',
  },
  {
    id: 'rep-003',
    title: 'Utilización de carriles',
    description: 'Comparativa de utilización entre carriles activos.',
    type: 'occupancy',
    generatedAt: new Date(Date.now() - 259200000).toISOString(),
    period: 'Mes actual',
  },
  {
    id: 'rep-004',
    title: 'Disponibilidad promedio',
    description: 'Promedio de espacios disponibles por franja horaria.',
    type: 'availability',
    generatedAt: new Date(Date.now() - 345600000).toISOString(),
    period: 'Últimos 14 días',
  },
]

export const MOCK_SETTINGS: SystemSettings = {
  refreshIntervalSeconds: 30,
  notificationsEnabled: true,
  emailAlertsEnabled: false,
  contingencyModeEnabled: true,
  mapDefaultZoom: 15,
  dataRetentionDays: 90,
  confidenceThreshold: 0.45,
  overlapThreshold: 0.35,
  proximityRadiusMeters: 300,
  angleToleranceDeg: 25,
  defaultModelKey: 'yolo26n',
  misplacedDwellMinutes: 3,
  autoConfirmMap: true,
}

export function getMockRates(): LaneRate[] {
  return MOCK_LANES.map((lane) => ({
    laneId: lane.id,
    laneName: lane.name,
    ratePerHour: lane.ratePerHour,
    currency: lane.currency,
    active: lane.status === 'active',
  }))
}

export function getMockSchedules(): LaneScheduleEntry[] {
  return MOCK_LANES.map((lane) => ({
    laneId: lane.id,
    laneName: lane.name,
    schedules: lane.schedules,
    active: lane.status !== 'inactive',
  }))
}

export function getMockDemandByHour(): OccupancyDataPoint[] {
  return getMockOccupancyByHour().map((d) => ({
    hour: d.hour,
    occupancy: 100 - d.available,
    available: d.available,
  }))
}

export function getMockSpacesByLane(laneId: string): ParkingSpace[] {
  if (laneId === 'lane-001') return MOCK_SPACES
  const lane = MOCK_LANES.find((l) => l.id === laneId)
  if (!lane) return []
  return Array.from({ length: lane.totalSpaces }, (_, i) => ({
    id: `sp-${laneId}-${i + 1}`,
    laneId,
    number: i + 1,
    label: String(i + 1).padStart(2, '0'),
    status:
      i < lane.occupiedSpaces
        ? 'occupied'
        : i < lane.occupiedSpaces + lane.availableSpaces
          ? 'available'
          : 'unknown',
  }))
}
