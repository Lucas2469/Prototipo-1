import { describe, expect, it } from 'vitest'
import {
  authErrorMessage,
  hasErrors,
  passwordStrength,
  validateEmail,
  validatePassword,
  validatePhone,
  validateRegistration,
} from './validation'

const VALID = {
  displayName: 'Lucas Espinoza',
  email: 'lucas@correo.com',
  password: 'segura2026',
  confirmPassword: 'segura2026',
  phone: '71234567',
  acceptTerms: true,
}

describe('registro de usuarios', () => {
  it('acepta un registro válido', () => {
    expect(hasErrors(validateRegistration(VALID))).toBe(false)
  })

  it('valida el correo electrónico', () => {
    expect(validateEmail('usuario@dominio.bo')).toBeUndefined()
    expect(validateEmail('usuario@dominio')).toBeDefined()
    expect(validateEmail('')).toBeDefined()
  })

  it('exige contraseñas de 8 caracteres con letras y números', () => {
    expect(validatePassword('abc123')).toBeDefined()
    expect(validatePassword('solamenteletras')).toBeDefined()
    expect(validatePassword('12345678')).toBeDefined()
    expect(validatePassword('clave2026')).toBeUndefined()
  })

  it('detecta contraseñas que no coinciden', () => {
    expect(validateRegistration({ ...VALID, confirmPassword: 'otra2026' }).confirmPassword).toBeDefined()
  })

  it('valida celulares bolivianos', () => {
    expect(validatePhone('71234567')).toBeUndefined()
    expect(validatePhone('+591 71234567')).toBeUndefined()
    expect(validatePhone('12345')).toBeDefined()
  })

  it('exige aceptar las condiciones de uso', () => {
    expect(validateRegistration({ ...VALID, acceptTerms: false }).acceptTerms).toBeDefined()
  })

  it('califica la seguridad de la contraseña', () => {
    expect(passwordStrength('abc').score).toBeLessThan(2)
    expect(passwordStrength('Clave-Segura-2026').score).toBeGreaterThanOrEqual(4)
  })
})

describe('mensajes de error de Firebase', () => {
  it('traduce los códigos más comunes', () => {
    expect(authErrorMessage({ code: 'auth/invalid-credential' })).toBe('Correo o contraseña incorrectos.')
    expect(authErrorMessage({ code: 'auth/email-already-in-use' })).toBe(
      'Ya existe una cuenta registrada con este correo.',
    )
  })

  it('usa el mensaje original cuando el código es desconocido', () => {
    expect(authErrorMessage({ code: 'auth/operation-not-allowed' })).toMatch(/Sign-in method/)
    expect(authErrorMessage(new Error('fallo raro'))).toBe('fallo raro')
  })
})
