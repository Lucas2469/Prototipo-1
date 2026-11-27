const DAYS = [
  { index: 1, label: 'Lun' },
  { index: 2, label: 'Mar' },
  { index: 3, label: 'Mié' },
  { index: 4, label: 'Jue' },
  { index: 5, label: 'Vie' },
  { index: 6, label: 'Sáb' },
  { index: 0, label: 'Dom' },
]

interface HeatmapProps {
  /** Clave "día-hora" → ocupación promedio (%) */
  data: Record<string, number>
  fromHour?: number
  toHour?: number
}

/**
 * Escala por niveles (no continua): cada nivel usa una mezcla fija del color de marca y
 * un color de texto que cumple contraste AA (4.5:1) en modo claro y oscuro.
 * El valor numérico se muestra siempre dentro de la celda, así el color no es el único dato.
 */
const LEVELS = [
  { max: 25, mix: 14, onFill: false },
  { max: 50, mix: 28, onFill: false },
  { max: 70, mix: 42, onFill: false },
  { max: Infinity, mix: 100, onFill: true },
]

function cellStyle(value: number | undefined) {
  if (value === undefined) {
    return { background: 'var(--color-surface-muted)', color: 'var(--color-text-secondary)' }
  }
  const level = LEVELS.find((l) => value < l.max) ?? LEVELS[LEVELS.length - 1]
  return {
    background: `color-mix(in srgb, var(--color-primary) ${level.mix}%, var(--color-surface))`,
    color: level.onFill ? 'var(--color-on-primary)' : 'var(--color-ink)',
  }
}

/** Mapa de calor de ocupación por día de la semana y hora */
export function Heatmap({ data, fromHour = 7, toHour = 21 }: HeatmapProps) {
  const hours = Array.from({ length: toHour - fromHour + 1 }, (_, i) => fromHour + i)

  return (
    <div className="overflow-x-auto">
      <table className="w-full border-separate" style={{ borderSpacing: 3 }}>
        <thead>
          <tr>
            <th className="w-10"><span className="sr-only">Día</span></th>
            {hours.map((hour) => (
              <th key={hour} className="text-xs font-medium text-text-secondary">
                {String(hour).padStart(2, '0')}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {DAYS.map((day) => (
            <tr key={day.index}>
              <th className="text-xs font-medium text-text-secondary text-left pr-1">{day.label}</th>
              {hours.map((hour) => {
                const value = data[`${day.index}-${hour}`]
                return (
                  <td
                    key={hour}
                    className="h-8 min-w-8 rounded text-xs font-semibold text-center tabular-nums"
                    style={cellStyle(value)}
                    title={
                      value === undefined
                        ? 'Sin datos'
                        : `${day.label} ${hour}:00 — ${value}% de ocupación`
                    }
                  >
                    {value ?? ''}
                  </td>
                )
              })}
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex items-center gap-2 mt-3 text-xs text-text-secondary">
        <span>0%</span>
        <span className="flex gap-0.5" aria-hidden="true">
          {LEVELS.map((level) => (
            <span
              key={level.mix}
              className="h-3 w-8 rounded"
              style={{ background: `color-mix(in srgb, var(--color-primary) ${level.mix}%, var(--color-surface))` }}
            />
          ))}
        </span>
        <span>100% de ocupación</span>
      </div>
    </div>
  )
}
