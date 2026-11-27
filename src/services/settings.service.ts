/** Configuración del sistema (documento settings/system) */

import { doc, getDoc, onSnapshot, setDoc } from 'firebase/firestore'
import { DEFAULT_MODEL_KEY } from '../core/models'
import { MOCK_SETTINGS } from '../mock/data'
import type { SystemSettings } from '../types'
import { COLLECTIONS, USE_MOCK, requireDb } from './firestore.helpers'
import { mockStore } from './mock.store'

const SETTINGS_DOC = 'system'

export const DEFAULT_SETTINGS: SystemSettings = {
  ...MOCK_SETTINGS,
  confidenceThreshold: 0.45,
  overlapThreshold: 0.35,
  proximityRadiusMeters: 300,
  angleToleranceDeg: 25,
  defaultModelKey: DEFAULT_MODEL_KEY,
  misplacedDwellMinutes: 3,
  autoConfirmMap: true,
}

export const settingsService = {
  async get(): Promise<SystemSettings> {
    if (USE_MOCK) return { ...mockStore.get('settings') }
    const database = requireDb()
    const snap = await getDoc(doc(database, COLLECTIONS.settings, SETTINGS_DOC))
    return snap.exists() ? { ...DEFAULT_SETTINGS, ...(snap.data() as SystemSettings) } : { ...DEFAULT_SETTINGS }
  },

  subscribe(callback: (settings: SystemSettings) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback({ ...mockStore.get('settings') })
      emit()
      return mockStore.subscribe('settings', emit)
    }
    const database = requireDb()
    return onSnapshot(
      doc(database, COLLECTIONS.settings, SETTINGS_DOC),
      (snap) =>
        callback(snap.exists() ? { ...DEFAULT_SETTINGS, ...(snap.data() as SystemSettings) } : { ...DEFAULT_SETTINGS }),
      (error) => console.error('Error al escuchar la configuración:', error),
    )
  },

  async update(settings: SystemSettings): Promise<void> {
    if (USE_MOCK) {
      mockStore.set('settings', { ...settings })
      return
    }
    const database = requireDb()
    await setDoc(doc(database, COLLECTIONS.settings, SETTINGS_DOC), settings, { merge: true })
  },
}
