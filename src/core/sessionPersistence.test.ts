import { describe, expect, it } from 'vitest'
import { persistenceKind } from './sessionPersistence'

describe('persistenceKind', () => {
  it('con «Recordarme» la sesión sobrevive al cerrar el navegador', () => {
    expect(persistenceKind(true)).toBe('local')
  })

  it('sin «Recordarme» la sesión termina al cerrar la pestaña', () => {
    expect(persistenceKind(false)).toBe('session')
  })
})
