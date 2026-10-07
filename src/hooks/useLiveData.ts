/**
 * Hooks de datos en vivo.
 *
 * Cada uno se suscribe a su servicio (onSnapshot en Firestore, o el almacén
 * mock si no hay Firebase) y mantiene la pantalla sincronizada sin recargar.
 */

import { useEffect, useMemo, useState } from 'react'
import { useAuth } from '../contexts/AuthContext'
import { analyticsService } from '../services/analytics.service'
import { camerasService } from '../services/cameras.service'
import { lanesService } from '../services/lanes.service'
import { misplacedService } from '../services/misplaced.service'
import { notificationsForUser, notificationsService } from '../services/notifications.service'
import { settingsService, DEFAULT_SETTINGS } from '../services/settings.service'
import { usersService } from '../services/users.service'
import type {
  AppNotification,
  AppUser,
  Camera,
  Lane,
  MisplacedVehicleReport,
  OccupancySample,
  ParkingSpace,
  SystemAlert,
  SystemSettings,
} from '../types'

export function useLanes(): Lane[] {
  const [lanes, setLanes] = useState<Lane[]>([])
  useEffect(() => lanesService.subscribeLanes(setLanes), [])
  return lanes
}

/** Carriles que le corresponden al usuario (un admin de carril solo ve los suyos) */
export function useScopedLanes(): Lane[] {
  const { user } = useAuth()
  const lanes = useLanes()
  return useMemo(() => {
    if (!user) return []
    const assigned = user.assignedLaneIds ?? []
    if (user.role === 'admin_carril' && assigned.length > 0) {
      return lanes.filter((lane) => assigned.includes(lane.id))
    }
    if (user.role === 'conductor') return lanes.filter((lane) => lane.status !== 'inactive')
    return lanes
  }, [lanes, user])
}

export function useAllSpaces(): ParkingSpace[] {
  const [spaces, setSpaces] = useState<ParkingSpace[]>([])
  useEffect(() => lanesService.subscribeAllSpaces(setSpaces), [])
  return spaces
}

export function useLaneSpaces(laneId?: string): ParkingSpace[] {
  const [spaces, setSpaces] = useState<ParkingSpace[]>([])
  useEffect(() => {
    if (!laneId) {
      setSpaces([])
      return
    }
    return lanesService.subscribeSpaces(laneId, setSpaces)
  }, [laneId])
  return spaces
}

export function useCameras(): Camera[] {
  const [cameras, setCameras] = useState<Camera[]>([])
  useEffect(() => camerasService.subscribe(setCameras), [])
  return cameras
}

export function useAlerts(): SystemAlert[] {
  const [alerts, setAlerts] = useState<SystemAlert[]>([])
  useEffect(() => notificationsService.subscribeAlerts(setAlerts), [])
  return alerts
}

export function useMisplacedReports(): MisplacedVehicleReport[] {
  const [reports, setReports] = useState<MisplacedVehicleReport[]>([])
  useEffect(() => misplacedService.subscribe(setReports), [])
  return reports
}

export function useUsers(): AppUser[] {
  const [users, setUsers] = useState<AppUser[]>([])
  useEffect(() => usersService.subscribe(setUsers), [])
  return users
}

export function useSettings(): SystemSettings {
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS)
  useEffect(() => settingsService.subscribe(setSettings), [])
  return settings
}

/** Notificaciones que le tocan al usuario actual, según rol y preferencias */
export function useUserNotifications(): AppNotification[] {
  const { user } = useAuth()
  const [notifications, setNotifications] = useState<AppNotification[]>([])
  useEffect(() => notificationsService.subscribe(setNotifications), [])
  return useMemo(() => (user ? notificationsForUser(notifications, user) : []), [notifications, user])
}

export function useUnreadCount(): number {
  const notifications = useUserNotifications()
  return notifications.filter((n) => !n.read).length
}

/** Historial de ocupación (consulta puntual: no cambia segundo a segundo) */
export function useOccupancyHistory(days = 30): { samples: OccupancySample[]; loading: boolean } {
  const [samples, setSamples] = useState<OccupancySample[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    let active = true
    setLoading(true)
    analyticsService
      .getHistory(days)
      .then((data) => {
        if (active) setSamples(data)
      })
      .catch((error) => console.error('No se pudo cargar el historial:', error))
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [days])

  return { samples, loading }
}
