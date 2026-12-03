import { describe, expect, it } from 'vitest'
import { shouldPreload } from './preload'

describe('shouldPreload', () => {
  it('precarga en conexiones normales o cuando el navegador no informa la conexión', () => {
    expect(shouldPreload(undefined)).toBe(true)
    expect(shouldPreload({ effectiveType: '4g' })).toBe(true)
    expect(shouldPreload({ effectiveType: '3g', saveData: false })).toBe(true)
  })

  it('no precarga si la persona activó el ahorro de datos', () => {
    expect(shouldPreload({ effectiveType: '4g', saveData: true })).toBe(false)
  })

  it('no precarga en conexiones 2G (gastaría los datos sin acelerar nada)', () => {
    expect(shouldPreload({ effectiveType: '2g' })).toBe(false)
    expect(shouldPreload({ effectiveType: 'slow-2g' })).toBe(false)
  })
})
