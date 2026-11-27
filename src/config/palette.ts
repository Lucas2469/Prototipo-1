/**
 * Paleta de marca para los lugares donde no se pueden usar clases de Tailwind ni
 * variables CSS: lienzos (canvas), marcadores del mapa (Leaflet) y degradados en línea.
 * Mantener sincronizada con los tokens de src/index.css.
 */
export const PALETTE = {
  /** Azul grisáceo metálico (color de marca) */
  brand: '#8795a7',
  brandGlow: 'rgba(135, 149, 167, 0.45)',
  /** Negro profundo */
  ink: '#111418',
  /** Gris grafito */
  graphite: '#292d34',
  /** Gris acero */
  steel: '#5e626b',
  /** Blanco cálido */
  warmWhite: '#e8e5d9',
  /** Neutro claro para "sin información" */
  muted: '#b9b6a8',
  /** Rojo semántico (contingencia, ocupado detectado, errores) */
  danger: '#a8222a',
  /** Estados con significado (marcadores del mapa, texto blanco encima: contraste AA) */
  free: '#1f7a55',
  warn: '#a45f00',
  info: '#2a6a8c',
} as const

/**
 * Colores para dibujar SOBRE el video de la cámara. Son más vivos que los de la interfaz
 * porque deben destacar sobre cualquier fondo (asfalto, sombras, reflejos).
 */
export const OVERLAY = {
  free: '#4ade9a',
  occupied: '#ff6b6b',
  vehicle: '#5cc8ff',
  other: '#ffd166',
  text: '#0b0d10',
} as const
