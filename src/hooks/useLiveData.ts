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

/**
 * Suscripción genérica: devuelve los datos y si ya llegó la primera respuesta.
 * "loading" permite mostrar esqueletos en lugar de una pantalla vacía.
 */
function useLive<T>(subscribe: (callback: (data: T) => void) => () => void, initial: T) {
  const [state, setState] = useState<{ data: T; loading: boolean }>({ data: initial, loading: true })
  useEffect(() => subscribe((data) => setState({ data, loading: false })), [subscribe])
  return state
}

export function useLanesState(): { lanes: Lane[]; loading: boolean } {
  const { data, loading } = useLive<Lane[]>(subLanes, EMPTY_LANES)
  return { lanes: data, loading }
}

export function useLanes(): Lane[] {
  return useLanesState().lanes
}

// Funciones de suscripción estables (no dependen de "this" ni cambian entre renders)
const subLanes = (cb: (data: Lane[]) => void) => lanesService.subscribeLanes(cb)
const subAllSpaces = (cb: (data: ParkingSpace[]) => void) => lanesService.subscribeAllSpaces(cb)
const subCameras = (cb: (data: Camera[]) => void) => camerasService.subscribe(cb)
const subAlerts = (cb: (data: SystemAlert[]) => void) => notificationsService.subscribeAlerts(cb)
const subMisplaced = (cb: (data: MisplacedVehicleReport[]) => void) => misplacedService.subscribe(cb)

const EMPTY_LANES: Lane[] = []
const EMPTY_SPACES: ParkingSpace[] = []
const EMPTY_CAMERAS: Camera[] = []
const EMPTY_ALERTS: SystemAlert[] = []
const EMPTY_REPORTS: MisplacedVehicleReport[] = []

/** Carriles que le corresponden al usuario (un admin de carril solo ve los suyos) */
export function useScopedLanesState(): { lanes: Lane[]; loading: boolean } {
  const { user } = useAuth()
  const { lanes, loading } = useLanesState()
  const scoped = useMemo(() => {
    if (!user) return []
    const assigned = user.assignedLaneIds ?? []
    if (user.role === 'admin_carril' && assigned.length > 0) {
      return lanes.filter((lane) => assigned.includes(lane.id))
    }
    if (user.role === 'conductor') return lanes.filter((lane) => lane.status !== 'inactive')
    return lanes
  }, [lanes, user])
  return { lanes: scoped, loading }
}

export function useScopedLanes(): Lane[] {
  return useScopedLanesState().lanes
}

export function useAllSpacesState(): { spaces: ParkingSpace[]; loading: boolean } {
  const { data, loading } = useLive<ParkingSpace[]>(subAllSpaces, EMPTY_SPACES)
  return { spaces: data, loading }
}

export function useAllSpaces(): ParkingSpace[] {
  return useAllSpacesState().spaces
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

/** Los conductores no pueden leer las cámaras (reglas de Firestore): no se suscriben */
const noCameras = (cb: (data: Camera[]) => void) => {
  cb(EMPTY_CAMERAS)
  return () => undefined
}

export function useCamerasState(): { cameras: Camera[]; loading: boolean } {
  const { user } = useAuth()
  const admin = user?.role === 'admin_carril' || user?.role === 'admin_sistema'
  const { data, loading } = useLive<Camera[]>(admin ? subCameras : noCameras, EMPTY_CAMERAS)
  return { cameras: data, loading }
}

export function useCameras(): Camera[] {
  return useCamerasState().cameras
}

export function useAlertsState(): { alerts: SystemAlert[]; loading: boolean } {
  const { data, loading } = useLive<SystemAlert[]>(subAlerts, EMPTY_ALERTS)
  return { alerts: data, loading }
}

export function useAlerts(): SystemAlert[] {
  return useAlertsState().alerts
}

export function useMisplacedReportsState(): { reports: MisplacedVehicleReport[]; loading: boolean } {
  const { data, loading } = useLive<MisplacedVehicleReport[]>(subMisplaced, EMPTY_REPORTS)
  return { reports: data, loading }
}

export function useMisplacedReports(): MisplacedVehicleReport[] {
  return useMisplacedReportsState().reports
}

export function useUsers(): AppUser[] {
  const [users, setUsers] = useState<AppUser[]>([])
  useEffect(() => usersService.subscribe(setUsers), [])
  return users
}

/** Lista de usuarios con estado de carga y de error (por ejemplo, reglas sin publicar) */
export function useUsersState(): { users: AppUser[]; loading: boolean; error: string | null } {
  const [state, setState] = useState<{ users: AppUser[]; loading: boolean; error: string | null }>({
    users: [],
    loading: true,
    error: null,
  })
  useEffect(
    () =>
      usersService.subscribe(
        (users) => setState({ users, loading: false, error: null }),
        (error) => setState({ users: [], loading: false, error: error.message }),
      ),
    [],
  )
  return state
}

export function useSettings(): SystemSettings {
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SETTINGS)
  useEffect(() => settingsService.subscribe(setSettings), [])
  return settings
}

/** Notificaciones que le tocan al usuario actual, según rol y preferencias */
export function useUserNotificationsState(): { notifications: AppNotification[]; loading: boolean } {
  const { user } = useAuth()
  const [all, setAll] = useState<AppNotification[]>([])
  const [loading, setLoading] = useState(true)
  const uid = user?.uid
  const role = user?.role
  useEffect(() => {
    if (!uid || !role) {
      setAll([])
      setLoading(false)
      return
    }
    return notificationsService.subscribe(
      (list) => {
        setAll(list)
        setLoading(false)
      },
      { uid, role },
    )
  }, [uid, role])
  const notifications = useMemo(() => (user ? notificationsForUser(all, user) : []), [all, user])
  return { notifications, loading }
}

export function useUserNotifications(): AppNotification[] {
  return useUserNotificationsState().notifications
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
