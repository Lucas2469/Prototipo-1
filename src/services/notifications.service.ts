/**
 * Notificaciones y alertas (perfil, módulo 5.5).
 * Colecciones `notifications` (avisos por usuario/rol) y `alerts` (eventos del sistema).
 */

import {
  addDoc,
  collection,
  doc,
  getDocs,
  onSnapshot,
  orderBy,
  query,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore'
import type { AppNotification, AppUser, SystemAlert } from '../types'
import { COLLECTIONS, USE_MOCK, generateId, nowIso, requireDb, stripUndefined } from './firestore.helpers'
import { mockStore } from './mock.store'

type NotificationInput = Omit<AppNotification, 'id' | 'read' | 'createdAt'>
type AlertInput = Omit<SystemAlert, 'id' | 'status' | 'createdAt'>

/** Evita repetir el mismo aviso una y otra vez mientras dura una condición */
const cooldowns = new Map<string, number>()

function onCooldown(key: string, ms: number): boolean {
  const last = cooldowns.get(key) ?? 0
  if (Date.now() - last < ms) return true
  cooldowns.set(key, Date.now())
  return false
}

/** Filtra las notificaciones que le corresponden a un usuario según su rol */
export function notificationsForUser(
  notifications: AppNotification[],
  user: AppUser,
): AppNotification[] {
  const prefs = user.notificationPrefs
  return notifications.filter((n) => {
    const addressed =
      n.userId === user.uid ||
      (n.audience === 'admins' &&
        user.role !== 'conductor' &&
        (user.role === 'admin_sistema' ||
          !n.laneId ||
          (user.assignedLaneIds ?? []).length === 0 ||
          (user.assignedLaneIds ?? []).includes(n.laneId)))
    if (!addressed) return false
    if (!prefs) return true
    if (n.type === 'camera' && !prefs.cameraFailures) return false
    if (n.type === 'misplaced_vehicle' && !prefs.misplacedVehicles) return false
    if (n.type === 'availability' && !prefs.availability) return false
    if (n.type === 'proximity' && !prefs.proximity) return false
    return true
  })
}

export const notificationsService = {
  /**
   * Escucha solo los avisos del usuario (los suyos y, si es administrador, los dirigidos a
   * administradores): las reglas de Firestore no permiten leer los de otras personas.
   */
  subscribe(
    callback: (notifications: AppNotification[]) => void,
    viewer?: Pick<AppUser, 'uid' | 'role'>,
  ): () => void {
    if (USE_MOCK) {
      const emit = () => callback([...mockStore.get('notifications')])
      emit()
      return mockStore.subscribe('notifications', emit)
    }
    if (!viewer) {
      callback([])
      return () => {}
    }
    const database = requireDb()
    const col = collection(database, COLLECTIONS.notifications)
    const buckets = new Map<string, AppNotification[]>()
    const emit = () =>
      callback([...buckets.values()].flat().sort((a, b) => b.createdAt.localeCompare(a.createdAt)))
    const listen = (key: string, q: ReturnType<typeof query>) =>
      onSnapshot(
        q,
        (snap) => {
          buckets.set(key, snap.docs.map((d) => ({ ...(d.data() as AppNotification), id: d.id })))
          emit()
        },
        (error) => console.error('Error al escuchar notificaciones:', error),
      )
    const unsubscribes = [listen('own', query(col, where('userId', '==', viewer.uid)))]
    if (viewer.role !== 'conductor') {
      unsubscribes.push(listen('admins', query(col, where('audience', '==', 'admins'))))
    }
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe())
  },

  async push(input: NotificationInput, cooldownMs = 0): Promise<void> {
    if (cooldownMs > 0) {
      const key = `${input.type}:${input.laneId ?? ''}:${input.userId ?? input.audience ?? ''}`
      if (onCooldown(key, cooldownMs)) return
    }

    const notification: AppNotification = {
      ...input,
      id: generateId('notif'),
      read: false,
      createdAt: nowIso(),
    }

    if (USE_MOCK) {
      mockStore.set('notifications', [notification, ...mockStore.get('notifications')].slice(0, 200))
      return
    }

    try {
      const database = requireDb()
      const { id: _id, ...data } = notification
      await addDoc(collection(database, COLLECTIONS.notifications), stripUndefined(data))
    } catch (error) {
      console.warn('No se pudo crear la notificación:', error)
    }
  },

  async markRead(ids: string[]): Promise<void> {
    if (ids.length === 0) return

    if (USE_MOCK) {
      const set = new Set(ids)
      mockStore.set(
        'notifications',
        mockStore.get('notifications').map((n) => (set.has(n.id) ? { ...n, read: true } : n)),
      )
      return
    }

    const database = requireDb()
    const batch = writeBatch(database)
    ids.forEach((id) => batch.update(doc(database, COLLECTIONS.notifications, id), { read: true }))
    await batch.commit()
  },

  /* --------------------------------- Alertas --------------------------------- */

  subscribeAlerts(callback: (alerts: SystemAlert[]) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback([...mockStore.get('alerts')])
      emit()
      return mockStore.subscribe('alerts', emit)
    }
    const database = requireDb()
    return onSnapshot(
      query(collection(database, COLLECTIONS.alerts), orderBy('createdAt', 'desc')),
      (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as SystemAlert), id: d.id }))),
      (error) => console.error('Error al escuchar alertas:', error),
    )
  },

  async getAlerts(): Promise<SystemAlert[]> {
    if (USE_MOCK) return [...mockStore.get('alerts')]
    const database = requireDb()
    const snap = await getDocs(collection(database, COLLECTIONS.alerts))
    return snap.docs.map((d) => ({ ...(d.data() as SystemAlert), id: d.id }))
  },

  async pushAlert(input: AlertInput, cooldownMs = 0): Promise<void> {
    if (cooldownMs > 0) {
      const key = `alert:${input.title}:${input.laneId ?? ''}:${input.cameraId ?? ''}`
      if (onCooldown(key, cooldownMs)) return
    }

    const alert: SystemAlert = {
      ...input,
      id: generateId('alert'),
      status: 'pending',
      createdAt: nowIso(),
    }

    if (USE_MOCK) {
      mockStore.set('alerts', [alert, ...mockStore.get('alerts')].slice(0, 200))
      return
    }

    try {
      const database = requireDb()
      const { id: _id, ...data } = alert
      await addDoc(collection(database, COLLECTIONS.alerts), stripUndefined(data))
    } catch (error) {
      console.warn('No se pudo crear la alerta:', error)
    }
  },

  async setAlertStatus(id: string, status: SystemAlert['status']): Promise<void> {
    if (USE_MOCK) {
      mockStore.set(
        'alerts',
        mockStore.get('alerts').map((a) => (a.id === id ? { ...a, status } : a)),
      )
      return
    }
    const database = requireDb()
    await updateDoc(doc(database, COLLECTIONS.alerts, id), { status })
  },
}
