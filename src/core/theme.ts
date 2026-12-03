/**
 * Tema claro/oscuro. Si cambias resolveTheme o STORAGE_KEY, cambia también el script en línea de
 * index.html, que aplica el tema antes del primer pintado (evita el destello de tema claro).
 */
export type Theme = 'light' | 'dark'

export const THEME_STORAGE_KEY = 'theme'

/** Color de la barra del navegador (<meta name="theme-color">) para cada tema */
export const THEME_COLOR: Record<Theme, string> = { light: '#e3e0d4', dark: '#111418' }

/** Tema guardado si es válido; si no, la preferencia del sistema */
export function resolveTheme(stored: string | null, prefersDark: boolean): Theme {
  if (stored === 'light' || stored === 'dark') return stored
  return prefersDark ? 'dark' : 'light'
}
