import { cn } from '../../utils/cn'

/**
 * Marca del sistema: un deportivo bajo y ancho, de diseño propio, dibujado con pocas líneas.
 * Usa "currentColor", así toma el color del texto donde se coloque (modo claro u oscuro).
 *
 *  - variant "mark": solo el auto, para tamaños pequeños (logo, favicon).
 *  - variant "full": auto + línea de suelo (portada, entrada, carga).
 *  - animate: el trazo se dibuja al aparecer.
 *  - spinning: las ruedas giran y las líneas de velocidad corren (pantalla de carga).
 *  Ambas animaciones se apagan con "reducir movimiento" (ver index.css).
 */

interface BrandMarkProps {
  className?: string
  variant?: 'full' | 'mark'
  animate?: boolean
  spinning?: boolean
  /** Si se indica, el dibujo se anuncia a lectores de pantalla; si no, es decorativo */
  title?: string
  /** Grosor del trazo; en tamaños pequeños conviene subirlo para que no desaparezca */
  strokeWidth?: number
}

// Cuña baja: cabina adelantada, capó largo y plano, cola corta con alerón
const BODY =
  'M22 66 L20 54 Q20 48 28 46 L52 42 Q64 38 78 34 Q96 22 124 22 Q146 23 160 40 L214 52 Q230 55 230 62 L230 66 L204 66 A18 18 0 0 0 168 66 L82 66 A18 18 0 0 0 46 66 Z'
const WINDOW = 'M98 41 L113 29 Q132 26 147 31 L158 41 Z'
const INTAKE = 'M76 50 L98 56 M76 57 L98 60'
const WING = 'M12 38 L48 33 M30 46 V36'
const HEADLIGHT = 'M200 50 L220 54'
const SPEED = ['M2 46 H11', 'M4 54 H14', 'M0 62 H10']
// Estelas de la escena completa: largo, altura y brillo distintos para dar profundidad
const STREAKS = [
  { d: 'M2 28 H16', o: 0.5 },
  { d: 'M0 38 H11', o: 0.8 },
  { d: 'M3 50 H17', o: 1 },
  { d: 'M0 58 H9', o: 0.7 },
  { d: 'M4 66 H18', o: 1 },
  { d: 'M0 74 H13', o: 0.55 },
]
const SPOKES = [0, 72, 144, 216, 288]
const WHEELS = [64, 186]
const WHEEL_Y = 66

export function BrandMark({
  className,
  variant = 'full',
  animate = false,
  spinning = false,
  title,
  strokeWidth,
}: BrandMarkProps) {
  const full = variant === 'full'
  return (
    <svg
      viewBox={full ? '0 12 240 86' : '0 18 240 54'}
      fill="none"
      stroke="currentColor"
      strokeWidth={strokeWidth ?? (full ? 2.6 : 4.5)}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('brand-mark', animate && 'brand-mark--draw', spinning && 'brand-mark--spin', className)}
      role={title ? 'img' : undefined}
      aria-label={title}
      aria-hidden={title ? undefined : true}
      focusable="false"
    >
      {full ? (
        <g className="brand-mark__streaks">
          {STREAKS.map((st, i) => (
            <path key={st.d} d={st.d} opacity={st.o} className="brand-mark__streak" style={{ ['--i' as string]: i }} />
          ))}
        </g>
      ) : (
        <g className="brand-mark__speed">
          {SPEED.map((d) => (
            <path key={d} d={d} />
          ))}
        </g>
      )}
      <g className="brand-mark__body">
        <path d={BODY} pathLength={1} />
        <path d={WINDOW} />
        <path d={INTAKE} />
        <path d={WING} />
        <path d={HEADLIGHT} />
      </g>
      {WHEELS.map((cx) => (
        <g key={cx} className="brand-mark__wheel" style={{ transformOrigin: `${cx}px ${WHEEL_Y}px` }}>
          <circle cx={cx} cy={WHEEL_Y} r={12} />
          {full ? (
            <>
              <circle cx={cx} cy={WHEEL_Y} r={3} />
              {SPOKES.map((deg) => (
                <path
                  key={deg}
                  d={`M${cx} ${WHEEL_Y - 3.5} V${WHEEL_Y - 9}`}
                  transform={`rotate(${deg} ${cx} ${WHEEL_Y})`}
                  strokeWidth={(strokeWidth ?? 2.6) * 0.7}
                />
              ))}
            </>
          ) : (
            <path d={`M${cx} ${WHEEL_Y - 7} V${WHEEL_Y + 7} M${cx - 7} ${WHEEL_Y} H${cx + 7}`} strokeWidth={(strokeWidth ?? 4.5) * 0.6} />
          )}
        </g>
      ))}
      {full && (
        <g className="brand-mark__ground">
          <path d="M0 80 H240" strokeWidth={1.4} opacity={0.6} />
          <path className="brand-mark__road-a" d="M0 86 H240" strokeDasharray="10 8" strokeWidth={2} />
          <path className="brand-mark__road-b" d="M0 91 H240" strokeDasharray="26 14" strokeWidth={1.4} opacity={0.5} />
          <path className="brand-mark__road-c" d="M0 94 H240" strokeDasharray="2 9" strokeWidth={1.6} opacity={0.4} />
        </g>
      )}
    </svg>
  )
}
