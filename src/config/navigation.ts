import type { SpaceStatus } from '../types'

export const SPACE_STATUS_CONFIG: Record<
  SpaceStatus,
  { label: string; color: string; bgColor: string; borderColor: string }
> = {
  available: {
    label: 'Disponible',
    color: 'text-success',
    bgColor: 'bg-success/10',
    borderColor: 'border-success/40',
  },
  occupied: {
    label: 'Ocupado',
    color: 'text-danger',
    bgColor: 'bg-danger/10',
    borderColor: 'border-danger/35',
  },
  unknown: {
    label: 'Indeterminado',
    color: 'text-unknown',
    bgColor: 'bg-surface-muted',
    borderColor: 'border-border',
  },
  camera_offline: {
    label: 'Cámara desconectada',
    color: 'text-warning',
    bgColor: 'bg-warning/10',
    borderColor: 'border-warning/40',
  },
  updating: {
    label: 'Actualizando',
    color: 'text-info',
    bgColor: 'bg-info/10',
    borderColor: 'border-info/30',
  },
  manual: {
    label: 'Modo manual',
    color: 'text-info',
    bgColor: 'bg-info/10',
    borderColor: 'border-info/40',
  },
}

export const ROLE_LABELS: Record<string, string> = {
  conductor: 'Conductor',
  admin_carril: 'Administrador de carril',
  admin_sistema: 'Administrador del sistema',
}

export const NAV_ITEMS = [
  { label: 'Dashboard', path: '/dashboard', icon: 'LayoutDashboard', roles: ['admin_carril', 'admin_sistema'], section: 'Principal' },
  { label: 'Mapa general', path: '/map', icon: 'Map', roles: ['conductor', 'admin_carril', 'admin_sistema'], section: 'Principal' },
  { label: 'Usuarios', path: '/users', icon: 'Users', roles: ['admin_sistema'], section: 'Gestión' },
  { label: 'Carriles', path: '/lanes', icon: 'ParkingCircle', roles: ['admin_carril', 'admin_sistema'], section: 'Gestión' },
  { label: 'Espacios', path: '/spaces', icon: 'Grid3x3', roles: ['admin_carril', 'admin_sistema'], section: 'Gestión' },
  { label: 'Tarifas', path: '/rates', icon: 'DollarSign', roles: ['admin_carril', 'admin_sistema'], section: 'Gestión' },
  { label: 'Horarios', path: '/schedules', icon: 'Clock', roles: ['admin_carril', 'admin_sistema'], section: 'Gestión' },
  { label: 'Contingencia manual', path: '/contingency', icon: 'Hand', roles: ['admin_carril', 'admin_sistema'], section: 'Gestión' },
  { label: 'Cámaras', path: '/cameras', icon: 'Camera', roles: ['admin_carril', 'admin_sistema'], section: 'Monitoreo' },
  { label: 'Maqueta del lote', path: '/maqueta', icon: 'Grid3x3', roles: ['admin_carril', 'admin_sistema'], section: 'Monitoreo' },
  { label: 'Ocupación', path: '/occupancy', icon: 'BarChart3', roles: ['admin_carril', 'admin_sistema'], section: 'Monitoreo' },
  { label: 'Vehículos mal estacionados', path: '/misplaced-vehicles', icon: 'AlertTriangle', roles: ['admin_carril', 'admin_sistema'], section: 'Monitoreo' },
  { label: 'Alertas', path: '/alerts', icon: 'Bell', roles: ['admin_carril', 'admin_sistema'], section: 'Monitoreo' },
  { label: 'Reportes', path: '/reports', icon: 'FileText', roles: ['admin_carril', 'admin_sistema'], section: 'Información' },
  { label: 'Estadísticas', path: '/statistics', icon: 'TrendingUp', roles: ['admin_carril', 'admin_sistema'], section: 'Información' },
  { label: 'Notificaciones', path: '/notifications', icon: 'BellRing', roles: ['conductor', 'admin_carril', 'admin_sistema'], section: 'Información' },
  { label: 'Perfil', path: '/profile', icon: 'User', roles: ['conductor', 'admin_carril', 'admin_sistema'], section: 'Usuario' },
  { label: 'Configuración', path: '/settings', icon: 'Settings', roles: ['admin_sistema'], section: 'Usuario' },
] as const
