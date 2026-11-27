import { describe, expect, it } from 'vitest'
import { expiredReports } from './retention'

const now = new Date('2026-10-26T12:00:00Z')
const r = (id: string, detectedAt: string) => ({ id, detectedAt })

describe('conservación de capturas', () => {
  it('devuelve solo los reportes más viejos que el plazo', () => {
    const list = [r('nuevo', '2026-10-20T12:00:00Z'), r('viejo', '2026-09-01T12:00:00Z'), r('raro', 'no-es-fecha')]
    expect(expiredReports(list, 30, now).map((x) => x.id)).toEqual(['viejo'])
  })

  it('no borra nada con un plazo inválido', () => {
    expect(expiredReports([r('viejo', '2020-01-01T00:00:00Z')], 0, now)).toEqual([])
    expect(expiredReports([r('viejo', '2020-01-01T00:00:00Z')], Number.NaN, now)).toEqual([])
  })
})
