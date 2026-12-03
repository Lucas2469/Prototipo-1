import { useMediaQuery } from './useMediaQuery'

/**
 * true si la persona pidió «reducir movimiento» en su sistema.
 * Para animaciones hechas con JS (Recharts, contadores): la regla de index.css solo frena las de CSS.
 */
export function useReducedMotion(): boolean {
  return useMediaQuery('(prefers-reduced-motion: reduce)')
}
