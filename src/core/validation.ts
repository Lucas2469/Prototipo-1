/** Validaciones de registro, perfil y credenciales (perfil, módulo 5.1) */

export interface RegistrationInput {
  displayName: string
  email: string
  password: string
  confirmPassword: string
  phone?: string
  acceptTerms?: boolean
}

export type ValidationErrors = Partial<Record<string, string>>

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export function validateEmail(email: string): string | undefined {
  if (!email.trim()) return 'Ingresa tu correo electrónico.'
  if (!EMAIL_RE.test(email.trim())) return 'El correo electrónico no es válido.'
  return undefined
}

/** Firebase Auth exige 6 caracteres; aquí se pide algo más robusto */
export function validatePassword(password: string): string | undefined {
  if (!password) return 'Ingresa una contraseña.'
  if (password.length < 8) return 'La contraseña debe tener al menos 8 caracteres.'
  if (!/[a-zA-Z]/.test(password) || !/\d/.test(password)) {
    return 'La contraseña debe combinar letras y números.'
  }
  return undefined
}

export function passwordStrength(password: string): { score: number; label: string } {
  let score = 0
  if (password.length >= 8) score++
  if (password.length >= 12) score++
  if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++
  if (/\d/.test(password)) score++
  if (/[^a-zA-Z0-9]/.test(password)) score++
  const labels = ['Muy débil', 'Débil', 'Aceptable', 'Buena', 'Fuerte', 'Muy fuerte']
  return { score, label: labels[score] }
}

/** Celular boliviano: 8 dígitos que empiezan en 4, 6 o 7 */
export function validatePhone(phone: string): string | undefined {
  const digits = phone.replace(/[\s-]/g, '').replace(/^\+?591/, '')
  if (!digits) return undefined
  if (!/^[467]\d{7}$/.test(digits)) return 'Ingresa un número de 8 dígitos válido.'
  return undefined
}

export function validateRegistration(input: RegistrationInput): ValidationErrors {
  const errors: ValidationErrors = {}
  const name = input.displayName.trim()
  if (!name) errors.displayName = 'Ingresa tu nombre completo.'
  else if (name.length < 3) errors.displayName = 'El nombre es demasiado corto.'

  const emailError = validateEmail(input.email)
  if (emailError) errors.email = emailError

  const passwordError = validatePassword(input.password)
  if (passwordError) errors.password = passwordError
  else if (input.password !== input.confirmPassword) {
    errors.confirmPassword = 'Las contraseñas no coinciden.'
  }

  if (input.phone) {
    const phoneError = validatePhone(input.phone)
    if (phoneError) errors.phone = phoneError
  }

  if (input.acceptTerms === false) {
    errors.acceptTerms = 'Debes aceptar los términos y la política de privacidad.'
  }

  return errors
}

export function hasErrors(errors: ValidationErrors): boolean {
  return Object.values(errors).some(Boolean)
}

/** Mensajes de error de Firebase Auth traducidos al español */
export function authErrorMessage(error: unknown): string {
  const code =
    error && typeof error === 'object' && 'code' in error ? String((error as { code: string }).code) : ''
  const messages: Record<string, string> = {
    'auth/invalid-email': 'El correo electrónico no es válido.',
    'auth/user-disabled': 'Esta cuenta está deshabilitada. Contacta al administrador del sistema.',
    'auth/user-not-found': 'Correo o contraseña incorrectos.',
    'auth/wrong-password': 'Correo o contraseña incorrectos.',
    'auth/invalid-credential': 'Correo o contraseña incorrectos.',
    'auth/too-many-requests': 'Demasiados intentos fallidos. Espera unos minutos e inténtalo de nuevo.',
    'auth/email-already-in-use': 'Ya existe una cuenta registrada con este correo.',
    'auth/weak-password': 'La contraseña es demasiado débil.',
    'auth/operation-not-allowed':
      'Este método de acceso no está habilitado en Firebase (Authentication → Método de acceso / Sign-in method).',
    'auth/network-request-failed': 'Sin conexión con el servidor. Revisa tu internet.',
    'auth/popup-closed-by-user': 'Cerraste la ventana de Google antes de terminar. Inténtalo de nuevo.',
    'auth/cancelled-popup-request': 'Ya hay una ventana de Google abierta.',
    'auth/popup-blocked': 'El navegador bloqueó la ventana de Google. Permite las ventanas emergentes del sitio e inténtalo de nuevo.',
    'auth/unauthorized-domain': 'Este dominio no está autorizado en Firebase (Authentication → Configuración → Dominios autorizados).',
    'auth/account-exists-with-different-credential': 'Ya existe una cuenta con ese correo. Inicia sesión con tu contraseña.',
    'auth/requires-recent-login': 'Por seguridad, vuelve a iniciar sesión antes de cambiar la contraseña.',
  }
  if (code && messages[code]) return messages[code]
  return error instanceof Error ? error.message : 'Ocurrió un error inesperado.'
}
