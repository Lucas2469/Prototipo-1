/**
 * Vehículos mal estacionados (perfil, módulo 5.2).
 * Los reportes son informativos: no constituyen infracciones formales.
 */

import { addDoc, collection, doc, getDocs, onSnapshot, orderBy, query, updateDoc } from 'firebase/firestore'
import type { MisplacedFinding } from '../core/vision'
import { MISPLACED_LABELS } from '../core/vision'
import type { MisplacedVehicleReport, MisplacedVehicleStatus } from '../types'
import { COLLECTIONS, USE_MOCK, generateId, nowIso, requireDb, stripUndefined } from './firestore.helpers'
import { mockStore } from './mock.store'
import { notificationsService } from './notifications.service'

/** No repetir el mismo reporte mientras el vehículo siga ahí */
const REPORT_COOLDOWN_MS = 3 * 60 * 1000
const reported = new Map<string, number>()

export interface ReportFindingsInput {
  laneId: string
  laneName: string
  cameraId: string
  findings: MisplacedFinding[]
  /** spaceId -> etiqueta visible del espacio */
  spaceLabels: Record<string, string>
}

export const misplacedService = {
  subscribe(callback: (reports: MisplacedVehicleReport[]) => void): () => void {
    if (USE_MOCK) {
      const emit = () => callback([...mockStore.get('misplaced')])
      emit()
      return mockStore.subscribe('misplaced', emit)
    }
    const database = requireDb()
    return onSnapshot(
      query(collection(database, COLLECTIONS.misplaced), orderBy('detectedAt', 'desc')),
      (snap) => callback(snap.docs.map((d) => ({ ...(d.data() as MisplacedVehicleReport), id: d.id }))),
      (error) => console.error('Error al escuchar reportes:', error),
    )
  },

  async getAll(): Promise<MisplacedVehicleReport[]> {
    if (USE_MOCK) return [...mockStore.get('misplaced')]
    const database = requireDb()
    const snap = await getDocs(collection(database, COLLECTIONS.misplaced))
    return snap.docs.map((d) => ({ ...(d.data() as MisplacedVehicleReport), id: d.id }))
  },

  /** Crea los reportes nuevos detectados por la cámara. Devuelve cuántos creó. */
  async reportFindings(input: ReportFindingsInput): Promise<number> {
    let created = 0

    for (const finding of input.findings) {
      const key = `${input.laneId}:${finding.spaceId}:${finding.type}`
      const last = reported.get(key) ?? 0
      if (Date.now() - last < REPORT_COOLDOWN_MS) continue
      reported.set(key, Date.now())

      const report: MisplacedVehicleReport = {
        id: generateId('mv'),
        laneId: input.laneId,
        laneName: input.laneName,
        spaceId: finding.spaceId,
        spaceLabel: input.spaceLabels[finding.spaceId] ?? '—',
        cameraId: input.cameraId,
        detectedAt: nowIso(),
        type: finding.type,
        status: 'pending',
        confidence: Math.round(finding.confidence * 100) / 100,
        box: finding.box,
        angleDeltaDeg: finding.angleDeltaDeg,
      }

      if (USE_MOCK) {
        mockStore.set('misplaced', [report, ...mockStore.get('misplaced')].slice(0, 200))
      } else {
        try {
          const database = requireDb()
          const { id: _id, ...data } = report
          await addDoc(collection(database, COLLECTIONS.misplaced), stripUndefined(data))
        } catch (error) {
          console.warn('No se pudo registrar el vehículo mal estacionado:', error)
          continue
        }
      }

      created++
      await notificationsService.push(
        {
          type: 'misplaced_vehicle',
          title: 'Vehículo mal estacionado detectado',
          message:
            `${MISPLACED_LABELS[finding.type]} en ${input.laneName || 'el carril'}, espacio ${report.spaceLabel}.` +
            (finding.angleDeltaDeg ? ` Desviado ${Math.round(finding.angleDeltaDeg)}°.` : ''),
          audience: 'admins',
          laneId: input.laneId,
          link: '/misplaced-vehicles',
        },
        60 * 1000,
      )
    }

    return created
  },

  async setStatus(
    id: string,
    status: MisplacedVehicleStatus,
    reviewedBy: string,
    notes?: string,
  ): Promise<void> {
    const patch = stripUndefined({ status, reviewedBy, ...(notes !== undefined && { notes }) })

    if (USE_MOCK) {
      mockStore.set(
        'misplaced',
        mockStore.get('misplaced').map((r) => (r.id === id ? { ...r, ...patch } : r)),
      )
      return
    }

    const database = requireDb()
    await updateDoc(doc(database, COLLECTIONS.misplaced, id), patch)
  },
}
