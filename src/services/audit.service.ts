/** Registro de cambios manuales sobre un carril (contingencia, tarifas, horarios) */

import { addDoc, collection, getDocs, limit, orderBy, query, where } from 'firebase/firestore'
import type { AuditEntry } from '../types'
import { COLLECTIONS, USE_MOCK, generateId, nowIso, requireDb } from './firestore.helpers'
import { mockStore } from './mock.store'

export const auditService = {
  async record(laneId: string, action: string, userName = 'Sistema'): Promise<void> {
    const entry: AuditEntry = { id: generateId('audit'), at: nowIso(), userName, laneId, action }

    if (USE_MOCK) {
      mockStore.set('audit', [entry, ...mockStore.get('audit')].slice(0, 200))
      return
    }

    try {
      const database = requireDb()
      await addDoc(collection(database, COLLECTIONS.audit), entry)
    } catch (error) {
      // La auditoría no debe interrumpir la operación principal
      console.warn('No se pudo registrar la auditoría:', error)
    }
  },

  async getByLane(laneId: string, max = 20): Promise<AuditEntry[]> {
    if (USE_MOCK) {
      return mockStore
        .get('audit')
        .filter((entry) => entry.laneId === laneId)
        .slice(0, max)
    }

    const database = requireDb()
    const snap = await getDocs(
      query(
        collection(database, COLLECTIONS.audit),
        where('laneId', '==', laneId),
        orderBy('at', 'desc'),
        limit(max),
      ),
    )
    return snap.docs.map((d) => ({ ...(d.data() as AuditEntry), id: d.id }))
  },
}
