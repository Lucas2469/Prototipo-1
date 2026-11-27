/**
 * Tokens de los gráficos (Recharts).
 * Todos apuntan a variables CSS del tema, así cambian solos con el modo claro/oscuro.
 */
export const CHART_GRID = 'var(--color-border)'
export const CHART_AXIS = 'var(--color-text-secondary)'
export const CHART_PRIMARY = 'var(--color-primary)'
export const CHART_INK = 'var(--color-ink)'

export const TOOLTIP_STYLE = {
  borderRadius: '8px',
  border: '1px solid var(--color-border)',
  background: 'var(--color-surface)',
  color: 'var(--color-ink)',
  fontSize: '13px',
}
export const TOOLTIP_ITEM_STYLE = { color: 'var(--color-ink)' }
export const TOOLTIP_LABEL_STYLE = { color: 'var(--color-ink)', fontWeight: 600 }

/** Propiedades listas para <Tooltip {...TOOLTIP_PROPS} /> */
export const TOOLTIP_PROPS = {
  contentStyle: TOOLTIP_STYLE,
  itemStyle: TOOLTIP_ITEM_STYLE,
  labelStyle: TOOLTIP_LABEL_STYLE,
}
