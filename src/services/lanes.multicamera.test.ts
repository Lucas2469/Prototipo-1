import { describe, expect, it, vi } from 'vitest'

// Modo demostración: sin Firebase (igual que users.service.test.ts)
vi.mock('firebase/app', () => ({ initializeApp: vi.fn(), deleteApp: vi.fn() }))
vi.mock('firebase/auth', () => ({ getAuth: vi.fn() }))
vi.mock('firebase/firestore', () => ({
  getFirestore: vi.fn(),
  collection: vi.fn(),
  deleteDoc: vi.fn(),
  deleteField: vi.fn(),
  doc: vi.fn(),
  getDoc: vi.fn(),
  getDocs: vi.fn(),
  onSnapshot: vi.fn(),
  query: vi.fn(),
  setDoc: vi.fn(),
  updateDoc: vi.fn(),
  where: vi.fn(),
  writeBatch: vi.fn(),
  orderBy: vi.fn(),
  addDoc: vi.fn(),
  limit: vi.fn(),
}))

async function load() {
  vi.resetModules()
  for (const key of ['VITE_FIREBASE_API_KEY', 'VITE_FIREBASE_AUTH_DOMAIN', 'VITE_FIREBASE_PROJECT_ID']) vi.stubEnv(key, '')
  const { lanesService } = await import('./lanes.service')
  const { mockStore } = await import('./mock.store')
  mockStore.reset()
  // Cajones del carril 1 sin mapear, para empezar de cero
  mockStore.set(
    'spaces',
    mockStore.get('spaces').map((s) =>
      s.laneId === 'lane-001' ? { ...s, cameraId: undefined, roi: undefined, polygon: undefined, views: undefined, observations: undefined } : s,
    ),
  )
  return { lanesService, mockStore }
}

const OPTIONS = { confidenceThreshold: 0.45, overlapThreshold: 0.35 }
// Mismo cajón visto por dos cámaras: en A está detrás de otro (se tapa), en B se ve de frente
const BACK_IN_A = { x: 0.2, y: 0.35, w: 0.3, h: 0.25 }
const FRONT_IN_A = { x: 0.2, y: 0.6, w: 0.3, h: 0.3 }
const BACK_IN_B = { x: 0.5, y: 0.5, w: 0.3, h: 0.3 }
const carFrontInA = { className: 'car', confidence: 0.9, box: { x: 0.21, y: 0.45, w: 0.28, h: 0.43 } }

describe('varias cámaras sobre los mismos cajones (modo demostración)', () => {
  it('guardar el mapeo de una segunda cámara agrega una vista y no le quita el cajón a la primera', async () => {
    const { lanesService, mockStore } = await load()
    const [s1, s2] = mockStore.get('spaces').filter((s) => s.laneId === 'lane-001')
    await lanesService.saveSpaceMapping('camA', [
      { spaceId: s1.id, roi: BACK_IN_A },
      { spaceId: s2.id, roi: FRONT_IN_A },
    ])
    await lanesService.saveSpaceMapping('camB', [{ spaceId: s1.id, roi: BACK_IN_B }])
    const after = mockStore.get('spaces').find((s) => s.id === s1.id)!
    expect(after.cameraId).toBe('camA')
    expect(after.roi).toMatchObject(BACK_IN_A)
    expect(after.views?.camB?.roi).toMatchObject(BACK_IN_B)
  })

  it('si la cámara A lo ve tapado y la B lo ve despejado, el cajón queda LIBRE; si nadie lo ve, INDETERMINADO', async () => {
    const { lanesService, mockStore } = await load()
    const [s1, s2] = mockStore.get('spaces').filter((s) => s.laneId === 'lane-001')
    await lanesService.saveSpaceMapping('camA', [
      { spaceId: s1.id, roi: BACK_IN_A },
      { spaceId: s2.id, roi: FRONT_IN_A },
    ])
    await lanesService.saveSpaceMapping('camB', [{ spaceId: s1.id, roi: BACK_IN_B }])

    // Cámara A: auto adelante → s2 ocupado, s1 tapado (varias lecturas para pasar la histéresis)
    for (let i = 0; i < 4; i++) {
      await lanesService.applyDetections({ laneId: 'lane-001', cameraId: 'camA', detections: [carFrontInA], options: OPTIONS })
    }
    let space1 = mockStore.get('spaces').find((s) => s.id === s1.id)!
    expect(space1.observations?.camA?.state).toBe('unknown')
    expect(space1.status).toBe('unknown')

    // Cámara B: ve s1 despejado → la fusión lo deja libre
    await lanesService.applyDetections({ laneId: 'lane-001', cameraId: 'camB', detections: [], options: OPTIONS })
    space1 = mockStore.get('spaces').find((s) => s.id === s1.id)!
    expect(space1.observations?.camB?.state).toBe('free')
    expect(space1.status).toBe('available')
    // la cámara B no juzga el cajón s2, que no ve
    const space2 = mockStore.get('spaces').find((s) => s.id === s2.id)!
    expect(space2.observations?.camB).toBeUndefined()
    expect(space2.status).toBe('occupied')
  })

  it('desmarcar el cajón en la cámara dueña lo pasa a la otra cámara que también lo ve', async () => {
    const { lanesService, mockStore } = await load()
    const [s1] = mockStore.get('spaces').filter((s) => s.laneId === 'lane-001')
    await lanesService.saveSpaceMapping('camA', [{ spaceId: s1.id, roi: BACK_IN_A }])
    await lanesService.saveSpaceMapping('camB', [{ spaceId: s1.id, roi: BACK_IN_B }])
    await lanesService.saveSpaceMapping('camA', [{ spaceId: s1.id, roi: null }])
    const after = mockStore.get('spaces').find((s) => s.id === s1.id)!
    expect(after.cameraId).toBe('camB')
    expect(after.roi).toMatchObject(BACK_IN_B)
    expect(after.views?.camB).toBeUndefined()
  })

  it('sin cajones mapeados no se escribe ningún estado (ya no hay «conteo simple»)', async () => {
    const { lanesService, mockStore } = await load()
    const before = JSON.stringify(mockStore.get('spaces').filter((s) => s.laneId === 'lane-002'))
    const lane2 = mockStore.get('spaces').filter((s) => s.laneId === 'lane-002')
    // por las dudas: sin regiones
    mockStore.set('spaces', mockStore.get('spaces').map((s) => (s.laneId === 'lane-002' ? { ...s, roi: undefined, polygon: undefined, cameraId: undefined } : s)))
    const result = await lanesService.applyDetections({
      laneId: 'lane-002',
      cameraId: 'camZ',
      detections: [carFrontInA, carFrontInA],
      options: OPTIONS,
    })
    expect(result.perSpace).toBe(false)
    expect(result.total).toBe(0)
    const statuses = mockStore.get('spaces').filter((s) => s.laneId === 'lane-002').map((s) => s.status)
    expect(statuses).toEqual(lane2.map((s) => s.status))
    expect(before.length).toBeGreaterThan(0)
  })
})
