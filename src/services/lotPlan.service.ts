/**
 * Maqueta guardada de cada carril (plano + cajones + imagen del mosaico).
 *
 * Firestore no admite listas dentro de listas, así que los cajones, autos y
 * rayas se guardan como un texto JSON. La imagen del mosaico va como data URL
 * (se comprime para que todo quepa en un documento: máx. ~1 MB).
 */

import { deleteDoc, doc, getDoc, setDoc } from 'firebase/firestore'
import type { LotPlan, LotPlanStatus } from '../core/lotPlan'
import { COLLECTIONS, USE_MOCK, nowIso, requireDb } from './firestore.helpers'

export interface LotPlanBundle {
  plan: LotPlan
  /** Imagen del mosaico (data URL) o null si no se guardó */
  imageUrl: string | null
}

interface StoredDoc {
  laneId: string
  status: LotPlanStatus
  w: number
  h: number
  frameW: number
  frameH: number
  source: LotPlan['source']
  closed: boolean
  frames: number
  createdAt: string
  updatedAt: string
  data: string
  image?: string
}

/** Tope seguro para la imagen: el documento completo no puede pasar de 1 MiB */
export const MAX_IMAGE_CHARS = 700_000

const memory = new Map<string, StoredDoc>()
const MOCK_KEY = 'lotPlans:v1'

function readMock(): Record<string, StoredDoc> {
  try {
    return JSON.parse(localStorage.getItem(MOCK_KEY) ?? '{}') as Record<string, StoredDoc>
  } catch {
    return Object.fromEntries(memory)
  }
}

function writeMock(all: Record<string, StoredDoc>): void {
  try {
    localStorage.setItem(MOCK_KEY, JSON.stringify(all))
  } catch {
    for (const [k, v] of Object.entries(all)) memory.set(k, v)
  }
}

function toBundle(stored: StoredDoc): LotPlanBundle | null {
  try {
    const data = JSON.parse(stored.data) as Pick<LotPlan, 'stalls' | 'cars' | 'lines'>
    if (!Array.isArray(data.stalls)) return null
    return {
      plan: {
        laneId: stored.laneId,
        status: stored.status,
        w: stored.w,
        h: stored.h,
        frameW: stored.frameW,
        frameH: stored.frameH,
        source: stored.source,
        closed: stored.closed,
        frames: stored.frames,
        createdAt: stored.createdAt,
        updatedAt: stored.updatedAt,
        stalls: data.stalls,
        cars: data.cars ?? [],
        lines: data.lines ?? [],
      },
      imageUrl: stored.image ?? null,
    }
  } catch {
    return null
  }
}

export const lotPlanService = {
  async get(laneId: string): Promise<LotPlanBundle | null> {
    if (USE_MOCK) {
      const stored = readMock()[laneId] ?? memory.get(laneId)
      return stored ? toBundle(stored) : null
    }
    const snap = await getDoc(doc(requireDb(), COLLECTIONS.lotPlans, laneId))
    return snap.exists() ? toBundle(snap.data() as StoredDoc) : null
  },

  async save(plan: LotPlan, imageUrl: string | null): Promise<void> {
    const stored: StoredDoc = {
      laneId: plan.laneId,
      status: plan.status,
      w: plan.w,
      h: plan.h,
      frameW: plan.frameW,
      frameH: plan.frameH,
      source: plan.source,
      closed: plan.closed,
      frames: plan.frames,
      createdAt: plan.createdAt,
      updatedAt: nowIso(),
      data: JSON.stringify({ stalls: plan.stalls, cars: plan.cars, lines: plan.lines }),
      ...(imageUrl && imageUrl.length <= MAX_IMAGE_CHARS ? { image: imageUrl } : {}),
    }
    if (USE_MOCK) {
      const all = readMock()
      all[plan.laneId] = stored
      writeMock(all)
      return
    }
    await setDoc(doc(requireDb(), COLLECTIONS.lotPlans, plan.laneId), stored)
  },

  /** Cambia solo el estado (propuesta → confirmada) sin reenviar la imagen */
  async setStatus(laneId: string, status: LotPlanStatus): Promise<void> {
    const current = await this.get(laneId)
    if (!current) return
    await this.save({ ...current.plan, status }, current.imageUrl)
  },

  async remove(laneId: string): Promise<void> {
    if (USE_MOCK) {
      const all = readMock()
      delete all[laneId]
      writeMock(all)
      memory.delete(laneId)
      return
    }
    await deleteDoc(doc(requireDb(), COLLECTIONS.lotPlans, laneId))
  },
}
