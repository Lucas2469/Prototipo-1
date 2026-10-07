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

function cellStyle(value: number | undefined) {
  if (value === undefined) {
    return { background: 'var(--color-surface-muted)', color: 'var(--color-text-secondary)' }
  }
  const alpha = 0.12 + (value / 100) * 0.88
  return {
    background: `color-mix(in srgb, var(--color-primary) ${Math.round(alpha * 100)}%, transparent)`,
    color: value >= 55 ? '#ffffff' : 'var(--color-ink)',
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
            <th className="w-10" />
            {hours.map((hour) => (
              <th key={hour} className="text-[10px] font-medium text-text-secondary">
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
                    className="h-8 min-w-8 rounded text-[10px] font-semibold text-center tabular-nums"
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
        <span
          className="h-2 w-40 rounded-full"
          style={{
            background:
              'linear-gradient(90deg, color-mix(in srgb, var(--color-primary) 12%, transparent), var(--color-primary))',
          }}
        />
        <span>100% de ocupación</span>
      </div>
    </div>
  )
}
