import { describe, expect, it } from 'vitest'
import { resolveTheme, THEME_COLOR } from './theme'

describe('resolveTheme', () => {
  it('respeta el tema guardado aunque el sistema prefiera otro', () => {
    expect(resolveTheme('dark', false)).toBe('dark')
    expect(resolveTheme('light', true)).toBe('light')
  })

  it('con un valor guardado inválido usa la preferencia del sistema', () => {
    expect(resolveTheme('azul', true)).toBe('dark')
    expect(resolveTheme('azul', false)).toBe('light')
  })

  it('sin valor guardado usa la preferencia del sistema', () => {
    expect(resolveTheme(null, false)).toBe('light')
    expect(resolveTheme(null, true)).toBe('dark')
  })
})

describe('THEME_COLOR', () => {
  it('coincide con el fondo de cada tema (meta theme-color)', () => {
    expect(THEME_COLOR).toEqual({ light: '#e3e0d4', dark: '#111418' })
  })
})
