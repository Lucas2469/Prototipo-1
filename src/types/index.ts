export type UserRole = 'conductor' | 'admin_carril' | 'admin_sistema'

export interface NotificationPrefs {
  availability: boolean
  proximity: boolean
  cameraFailures: boolean
  misplacedVehicles: boolean
}

export interface AppUser {
  uid: string
  email: string
  displayName: string
  role: UserRole
  photoURL?: string
  active: boolean
  createdAt: string
  phone?: string
  lastLoginAt?: string
  /** Carriles a cargo de un administrador de carril */
  assignedLaneIds?: string[]
  /** Carriles que sigue un conductor para recibir avisos */
  followedLaneIds?: string[]
  notificationPrefs?: NotificationPrefs
}

export type SpaceStatus =
  | 'available'
  | 'occupied'
  | 'unknown'
  | 'camera_offline'
  | 'updating'
  | 'manual'

export type LaneStatus = 'active' | 'inactive' | 'maintenance' | 'contingency'

/** Región de interés normalizada (0–1) sobre el fotograma de la cámara */
export interface Roi {
  x: number
  y: number
  w: number
  h: number
  /**
   * Orientación esperada del cajón, en grados (0 = horizontal).
   * Solo se usa con modelos de caja orientada: permite avisar cuando el
   * vehículo quedó torcido respecto de la línea pintada.
   */
  angle?: number
}

export interface ParkingSpace {
  id: string
  laneId: string
  number: number
  label: string
  status: SpaceStatus
  lastUpdated?: string
  confidence?: number
  isManualOverride?: boolean
  /** Cámara que monitorea este espacio */
  cameraId?: string
  /** Región del fotograma que ocupa este espacio (mapeo geométrico) */
  roi?: Roi
  /** Estado calculado por visión artificial (se conserva durante la contingencia) */
  detectedStatus?: 'available' | 'occupied'
  source?: 'vision' | 'manual'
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

/** Cómo se conecta físicamente la cámara al sistema */
export type CameraConnectionType =
  /** Webcam o cámara USB del equipo donde corre el detector */
  | 'device'
  /** Teléfono usado como cámara IP (IP Webcam, DroidCam…) */
  | 'phone'
  /** Cámara IP con flujo HTTP/MJPEG que el navegador puede mostrar */
  | 'ip'
  /** Cámara o DVR con flujo RTSP: solo lo abre el detector de Python */
  | 'rtsp'
  /** Video grabado, para pruebas y para la defensa del proyecto */
  | 'file'

export interface CameraDiagnostics {
  fps?: number
  latencyMs?: number
  inferenceMs?: number
  framesProcessed?: number
  lastHeartbeat?: string
  /** Precisión declarada del modelo usado */
  precision?: number
}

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
  /** Flujo de video (rtsp://, http://) o "device" para la cámara del equipo */
  streamUrl?: string
  resolution?: string
  model?: string
  /** Clave del modelo del catálogo (src/core/models.ts) */
  modelKey?: string
  /** Cómo se conecta: webcam, teléfono, cámara IP, RTSP o archivo */
  connectionType?: CameraConnectionType
  /** Usuario del flujo protegido. La contraseña NO se guarda en la base. */
  username?: string
  /** true si el flujo pide contraseña (se escribe solo al correr el detector) */
  requiresPassword?: boolean
  /** Nombre del dispositivo elegido al conectar una webcam */
  deviceLabel?: string
  /** Quién alimenta esta cámara: el script de Python o el navegador */
  source?: 'python' | 'browser'
  offlineSince?: string
  diagnostics?: CameraDiagnostics
}

/** Detección de un vehículo devuelta por YOLOv8 (Python) o coco-ssd (navegador) */
export interface Detection {
  className: string
  confidence: number
  /** Caja normalizada (0–1) respecto del fotograma */
  box: Roi
  /**
   * Ángulo del vehículo en grados, cuando el modelo entrega cajas orientadas
   * (YOLOv8-OBB). Sin este dato no se evalúa la alineación.
   */
  angle?: number
}

export type NotificationType =
  | 'availability'
  | 'proximity'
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
  /** Destinatario directo (por UID); si no está, se usa audience */
  userId?: string
  /** Destinatarios por rol administrativo */
  audience?: 'admins'
  laneId?: string
}

export type MisplacedVehicleStatus = 'pending' | 'reviewed' | 'resolved'

export type MisplacedType =
  | 'double_occupancy'
  | 'outside_space'
  | 'double_parking'
  /** Dentro del cajón pero torcido: requiere un modelo de caja orientada */
  | 'misaligned'

export interface MisplacedVehicleReport {
  id: string
  laneId: string
  laneName: string
  spaceId: string
  spaceLabel: string
  cameraId: string
  imageUrl?: string
  detectedAt: string
  /** Tipo de uso indebido detectado */
  type: MisplacedType | string
  status: MisplacedVehicleStatus
  confidence?: number
  /** Caja del vehículo en el fotograma, para reconstruir la captura */
  box?: Roi
  /** Grados de desviación respecto del cajón (reportes de vehículo torcido) */
  angleDeltaDeg?: number
  reviewedBy?: string
  notes?: string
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

/** Muestra horaria de ocupación (colección occupancyHistory) */
export interface OccupancySample {
  id?: string
  laneId: string
  /** ISO del inicio del bloque horario */
  hourStart: string
  occupancyPct: number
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

export interface LatLng {
  latitude: number
  longitude: number
}

export interface RouteResult {
  coordinates: [number, number][]
  distanceKm: number
  durationMin: number
  source: 'osrm' | 'estimated'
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
  laneId?: string
  cameraId?: string
}

/** Registro de cambios manuales sobre un carril (contingencia, tarifas, horarios) */
export interface AuditEntry {
  id: string
  at: string
  userName: string
  laneId: string
  action: string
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

export type ReportType = 'occupancy' | 'demand' | 'availability' | 'incidents' | 'executive'

export interface ReportSummary {
  id: string
  title: string
  description: string
  type: ReportType
  generatedAt: string
  period: string
}

export interface GeneratedReport {
  id: string
  type: ReportType
  title: string
  periodDays: number
  laneIds: string[]
  generatedAt: string
  generatedBy: string
}

export interface SystemSettings {
  refreshIntervalSeconds: number
  notificationsEnabled: boolean
  emailAlertsEnabled: boolean
  contingencyModeEnabled: boolean
  mapDefaultZoom: number
  dataRetentionDays: number
  /** Confianza mínima aceptada de una detección (0–1) */
  confidenceThreshold: number
  /** Proporción del espacio que debe cubrir el vehículo para marcarlo ocupado */
  overlapThreshold: number
  /** Radio (m) para avisos de proximidad al conductor */
  proximityRadiusMeters: number
  /** Desviación máxima (grados) antes de reportar un vehículo torcido */
  angleToleranceDeg: number
  /** Modelo de detección sugerido para las cámaras nuevas */
  defaultModelKey: string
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
  cameraId?: string | null
  roi?: Roi | null
}
