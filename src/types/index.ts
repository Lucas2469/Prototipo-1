export type UserRole = 'conductor' | 'admin_carril' | 'admin_sistema'

export interface AppUser {
  uid: string
  email: string
  displayName: string
  role: UserRole
  photoURL?: string
  active: boolean
  createdAt: string
}

export type SpaceStatus =
  | 'available'
  | 'occupied'
  | 'unknown'
  | 'camera_offline'
  | 'updating'
  | 'manual'

export type LaneStatus = 'active' | 'inactive' | 'maintenance' | 'contingency'

export interface ParkingSpace {
  id: string
  laneId: string
  number: number
  label: string
  status: SpaceStatus
  lastUpdated?: string
  confidence?: number
  isManualOverride?: boolean
}

export interface LaneSchedule {
  day: string
  open: string
  close: string
}

export interface Lane {
  id: string
  name: string
  address: string
  latitude: number
  longitude: number
  status: LaneStatus
  totalSpaces: number
  availableSpaces: number
  occupiedSpaces: number
  ratePerHour: number
  currency: string
  schedules: LaneSchedule[]
  cameraId?: string
  updatedAt: string
}

export type CameraStatus = 'online' | 'offline' | 'processing' | 'unknown'

export interface Camera {
  id: string
  name: string
  laneId: string
  laneName: string
  status: CameraStatus
  lastConnection?: string
  lastFrameUrl?: string
  detectedSpaces?: number
  processingStatus?: string
}

export type NotificationType =
  | 'availability'
  | 'alert'
  | 'camera'
  | 'misplaced_vehicle'
  | 'system'
  | 'confirmation'

export interface AppNotification {
  id: string
  type: NotificationType
  title: string
  message: string
  read: boolean
  createdAt: string
  link?: string
}

export type MisplacedVehicleStatus = 'pending' | 'reviewed' | 'resolved'

export interface MisplacedVehicleReport {
  id: string
  laneId: string
  laneName: string
  spaceId: string
  spaceLabel: string
  cameraId: string
  imageUrl?: string
  detectedAt: string
  type: string
  status: MisplacedVehicleStatus
  confidence?: number
}

export interface DashboardStats {
  totalLanes: number
  totalSpaces: number
  availableSpaces: number
  occupiedSpaces: number
  occupancyRate: number
  camerasOnline: number
  camerasOffline: number
  pendingAlerts: number
}

export interface OccupancyDataPoint {
  hour: string
  occupancy: number
  available: number
}

export interface LaneUtilization {
  laneName: string
  utilization: number
}

export interface GeolocationState {
  latitude: number | null
  longitude: number | null
  accuracy: number | null
  loading: boolean
  error: string | null
  permission: PermissionState | 'unknown'
}

export interface NavItem {
  label: string
  path: string
  icon: string
  roles: UserRole[]
  section?: string
}

export type AlertSeverity = 'critical' | 'warning' | 'info'

export type AlertStatus = 'pending' | 'acknowledged' | 'resolved'

export interface SystemAlert {
  id: string
  title: string
  message: string
  severity: AlertSeverity
  status: AlertStatus
  source: string
  createdAt: string
  link?: string
}

export interface LaneRate {
  laneId: string
  laneName: string
  ratePerHour: number
  currency: string
  active: boolean
}

export interface LaneScheduleEntry {
  laneId: string
  laneName: string
  schedules: LaneSchedule[]
  active: boolean
}

export interface ReportSummary {
  id: string
  title: string
  description: string
  type: 'occupancy' | 'demand' | 'utilization' | 'availability'
  generatedAt: string
  period: string
}

export interface SystemSettings {
  refreshIntervalSeconds: number
  notificationsEnabled: boolean
  emailAlertsEnabled: boolean
  contingencyModeEnabled: boolean
  mapDefaultZoom: number
  dataRetentionDays: number
}

export interface CreateLaneInput {
  name: string
  address: string
  latitude: number
  longitude: number
  totalSpaces: number
  ratePerHour: number
  currency?: string
  status?: LaneStatus
  schedules?: LaneSchedule[]
}

export type UpdateLaneInput = Partial<CreateLaneInput>

export interface CreateSpaceInput {
  laneId: string
  label: string
  number: number
  status?: SpaceStatus
}

export interface UpdateSpaceInput {
  label?: string
  status?: SpaceStatus
  isManualOverride?: boolean
}
