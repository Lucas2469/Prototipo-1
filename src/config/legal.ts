/**
 * Datos de los documentos legales (política de privacidad, términos, aviso de videovigilancia).
 *
 * Los valores entre corchetes son MARCADORES: debe reemplazarlos el responsable real del
 * tratamiento antes de usar el sistema con personas reales. Mientras sigan así, las páginas legales
 * muestran un aviso de «borrador».
 *
 * Al cambiar el texto de la política o de los términos, suba LEGAL_VERSION: a cada persona se le
 * vuelve a pedir la aceptación y queda registrada la nueva versión con su fecha.
 */
export const LEGAL_VERSION = '2026-10-26'

export const LEGAL_PARTY = {
  responsible: '[NOMBRE DEL RESPONSABLE]',
  contactEmail: '[CORREO DE CONTACTO]',
  address: '[DIRECCIÓN]',
  city: '[CIUDAD]',
  /** Plazo de conservación de las capturas de mal estacionamiento */
  captureRetention: '[PLAZO DE CONSERVACIÓN DE CAPTURAS]',
}

/** ¿Quedan marcadores sin completar? (las páginas lo avisan) */
export function hasPlaceholders(): boolean {
  return Object.values(LEGAL_PARTY).some((value) => /^\[.*\]$/.test(value))
}
