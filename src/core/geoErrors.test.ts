import { describe, expect, it } from 'vitest'
import { describeGeoError } from './geoErrors'

describe('describeGeoError', () => {
  it('distingue los códigos del navegador', () => {
    expect(describeGeoError(1).kind).toBe('denied')
    expect(describeGeoError(2).kind).toBe('unavailable')
    expect(describeGeoError(3).kind).toBe('timeout')
    expect(describeGeoError(99).kind).toBe('unknown')
  })
  it('cubre contexto inseguro y navegador sin soporte', () => {
    expect(describeGeoError('insecure').kind).toBe('insecure')
    expect(describeGeoError('unsupported').kind).toBe('unsupported')
  })
  it('siempre da una pista de qué hacer', () => {
    for (const c of [1, 2, 3, 0, 'insecure', 'unsupported'] as const) expect(describeGeoError(c).hint.length).toBeGreaterThan(10)
  })
})
