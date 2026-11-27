import { describe, expect, it } from 'vitest'
import { camerasOf, fuseObservations, viewFor, type CameraObservation } from './spaceViews'

const roiA = { x: 0.1, y: 0.1, w: 0.2, h: 0.2 }
const roiB = { x: 0.5, y: 0.5, w: 0.2, h: 0.2 }
const space = { cameraId: 'camA', roi: roiA, views: { camB: { roi: roiB } } }

const obs = (state: CameraObservation['state'], atMs: number, confidence = 0.8, reason: string = state): CameraObservation => ({
  state,
  confidence,
  reason,
  atMs,
})

describe('viewFor / camerasOf', () => {
  it('cada cámara usa su propia región del cajón', () => {
    expect(viewFor(space, 'camA')?.roi).toEqual(roiA)
    expect(viewFor(space, 'camB')?.roi).toEqual(roiB)
    expect(viewFor(space, 'camC')).toBeNull()
    expect(camerasOf(space)).toEqual(['camA', 'camB'])
  })

  it('un cajón sin dueño lo puede usar cualquier cámara (compatibilidad)', () => {
    expect(viewFor({ roi: roiA }, 'camX')?.roi).toEqual(roiA)
    expect(viewFor({}, 'camX')).toBeNull()
  })
})

describe('fuseObservations', () => {
  const now = 1_000_000

  it('ocupado si alguna cámara lo ve ocupado', () => {
    expect(fuseObservations({ camA: obs('free', now), camB: obs('occupied', now) }, now).state).toBe('occupied')
  })

  it('una cámara que lo ve despejado resuelve la oclusión de la otra', () => {
    const fused = fuseObservations({ camA: obs('unknown', now, 0.3, 'tapado'), camB: obs('free', now) }, now)
    expect(fused.state).toBe('free')
    expect(fused.cameras).toBe(2)
  })

  it('indeterminado si ninguna cámara puede verificarlo', () => {
    expect(fuseObservations({ camA: obs('unknown', now), camB: obs('unknown', now) }, now).state).toBe('unknown')
  })

  it('ignora lecturas viejas (cámara caída)', () => {
    const fused = fuseObservations({ camA: obs('occupied', now - 10 * 60_000), camB: obs('free', now) }, now)
    expect(fused.state).toBe('free')
    expect(fuseObservations({ camA: obs('occupied', now - 10 * 60_000) }, now).state).toBe('unknown')
    expect(fuseObservations(undefined, now).state).toBe('unknown')
  })
})
