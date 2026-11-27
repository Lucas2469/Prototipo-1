import { describe, expect, it } from 'vitest'
import { buildAcceptance, needsLegalAcceptance } from './legal'

const V = '2026-10-26'

describe('aceptación de documentos legales', () => {
  it('pide aceptar a quien nunca aceptó o aceptó otra versión', () => {
    expect(needsLegalAcceptance({ role: 'conductor' }, V)).toBe(true)
    expect(needsLegalAcceptance({ role: 'conductor', legalAcceptance: { version: '2025-01-01', acceptedAt: 'x' } }, V)).toBe(true)
    expect(needsLegalAcceptance({ role: 'conductor', legalAcceptance: { version: V, acceptedAt: 'x' } }, V)).toBe(false)
    expect(needsLegalAcceptance(null, V)).toBe(false)
  })

  it('el administrador debe aceptar además el compromiso de las cámaras', () => {
    const asDriver = buildAcceptance('conductor', V)
    expect(asDriver.adminCommitment).toBeUndefined()
    expect(needsLegalAcceptance({ role: 'admin_carril', legalAcceptance: asDriver }, V)).toBe(true)
    expect(needsLegalAcceptance({ role: 'admin_carril', legalAcceptance: buildAcceptance('admin_carril', V) }, V)).toBe(false)
  })

  it('registra la versión y la fecha', () => {
    const a = buildAcceptance('admin_sistema', V, new Date('2026-10-26T15:00:00Z'))
    expect(a).toEqual({ version: V, acceptedAt: '2026-10-26T15:00:00.000Z', adminCommitment: true })
  })
})
