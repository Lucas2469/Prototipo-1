import { describe, expect, it } from 'vitest'
import { parseLaneParam, safeNextPath } from './safeLinks'

describe('enlaces internos seguros', () => {
  it('solo acepta rutas internas tras el login', () => {
    expect(safeNextPath('/cameras')).toBe('/cameras')
    expect(safeNextPath('//evil.com')).toBeNull()
    expect(safeNextPath('https://evil.com')).toBeNull()
    expect(safeNextPath('/\\evil.com')).toBeNull()
    expect(safeNextPath(null)).toBeNull()
  })

  it('lee el carril de la dirección e ignora ids raros', () => {
    expect(parseLaneParam('?lane=lane-001')).toBe('lane-001')
    expect(parseLaneParam('?lane=<script>')).toBeNull()
    expect(parseLaneParam('')).toBeNull()
  })
})
