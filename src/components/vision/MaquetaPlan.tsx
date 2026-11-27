import { useState } from 'react'
import { CANVAS_H, CANVAS_W, fitToCanvas, type MaquetaData } from '../../core/maquetaImport'
import { cn } from '../../utils/cn'
import { OVERLAY, PALETTE } from '../../config/palette'
import type { ParkingSpace, Roi, SpaceStatus } from '../../types'

interface MaquetaPlanProps {
  spaces: ParkingSpace[]
  mapping: Record<string, Roi | null>
  /** Estado a mostrar por espacio; si falta, se usa el estado actual del espacio */
  states?: Record<string, SpaceStatus>
  /** Autos y rayas del último plano importado (solo existen en esta sesión) */
  plan?: Pick<MaquetaData, 'w' | 'h' | 'cars' | 'lines'> & Partial<Pick<MaquetaData, 'stalls'>> | null
  /** Dibuja todos los cajones propuestos del plano (no solo los asignados a espacios del carril) */
  planStalls?: boolean
  /** Mosaico de fondo: habilita las vistas «Foto» y «Superpuesto» */
  imageUrl?: string | null
  /** Estado actual de cada cajón del plano (por id del cajón); si falta, se usa el que trae la propuesta */
  stallStates?: Record<string, SpaceStatus>
  /** Lo que la cámara ve ahora, en píxeles del plano: se dibuja como un marco punteado */
  cameraView?: { x: number; y: number; w: number; h: number } | null
  /** Autos vistos ahora por la cámara, en píxeles del plano (reemplazan a los del barrido) */
  liveCars?: [number, number, number, number][] | null
}

const FILL: Record<string, string> = {
  available: OVERLAY.free,
  occupied: OVERLAY.occupied,
  unknown: OVERLAY.other,
}

const LABEL: Record<string, string> = { available: 'Libre', occupied: 'Ocupado', unknown: 'Indeterminado' }

/**
 * Maqueta: plano de los cajones mapeados, dibujados como en una vista aérea.
 * Cada cajón toma el color de su estado; si se importó un plano, también
 * muestra los autos detectados y las rayas pintadas.
 */
export function MaquetaPlan({ spaces, mapping, states, plan, planStalls = false, imageUrl, stallStates, cameraView, liveCars }: MaquetaPlanProps) {
  const [view, setView] = useState<'maqueta' | 'over' | 'foto'>(imageUrl ? 'over' : 'maqueta')
  const showPhoto = !!imageUrl && view !== 'maqueta'
  const overlays = view !== 'foto'
  const sorted = [...spaces].sort((a, b) => a.number - b.number)
  const fit = plan ? fitToCanvas(plan.w, plan.h) : null
  const mapped = sorted.filter((space) => mapping[space.id])

  return (
    <div className="rounded-lg overflow-hidden bg-black">
      {imageUrl && (
        <div className="flex gap-1 p-2 bg-surface-muted" role="group" aria-label="Vista de la maqueta">
          {(
            [
              ['over', 'Superpuesto'],
              ['maqueta', 'Maqueta'],
              ['foto', 'Foto'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={view === mode}
              onClick={() => setView(mode)}
              className={cn(
                'px-3 py-1 rounded-lg text-xs font-medium',
                view === mode ? 'bg-primary text-white' : 'text-text-secondary hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <svg
        viewBox={`0 0 ${CANVAS_W} ${CANVAS_H}`}
        className="block w-full aspect-video"
        role="img"
        aria-label={`Maqueta con ${planStalls ? (plan?.stalls?.length ?? 0) : mapped.length} cajones`}
      >
        <rect width={CANVAS_W} height={CANVAS_H} fill={showPhoto ? PALETTE.ink : PALETTE.graphite} />
        {showPhoto && plan && fit && (
          <image
            href={imageUrl!}
            x={fit.offsetX}
            y={fit.offsetY}
            width={plan.w * fit.scale}
            height={plan.h * fit.scale}
          />
        )}

        {overlays && !showPhoto && plan && fit &&
          plan.lines.map((l, i) => (
            <line
              key={`l${i}`}
              x1={l[0] * fit.scale + fit.offsetX}
              y1={l[1] * fit.scale + fit.offsetY}
              x2={l[2] * fit.scale + fit.offsetX}
              y2={l[3] * fit.scale + fit.offsetY}
              stroke={PALETTE.warmWhite}
              strokeWidth={5}
              strokeLinecap="round"
              opacity={0.55}
            />
          ))}

        {overlays && !planStalls && mapped.map((space) => {
          const roi = mapping[space.id]!
          const x = roi.x * CANVAS_W
          const y = roi.y * CANVAS_H
          const w = roi.w * CANVAS_W
          const h = roi.h * CANVAS_H
          const status = states?.[space.id] ?? space.status
          const angle = roi.angle ?? 0
          return (
            <g key={space.id} transform={angle ? `rotate(${angle} ${x + w / 2} ${y + h / 2})` : undefined}>
              <rect
                x={x}
                y={y}
                width={w}
                height={h}
                rx={6}
                fill={FILL[status] ?? OVERLAY.other}
                fillOpacity={0.28}
                stroke={FILL[status] ?? OVERLAY.other}
                strokeWidth={4}
              >
                <title>{`Espacio ${space.label}: ${LABEL[status] ?? status}`}</title>
              </rect>
            </g>
          )
        })}

        {overlays && planStalls && plan?.stalls && fit &&
          plan.stalls.map((st) => {
            const pts = st.poly.map(([px, py]) => `${px * fit.scale + fit.offsetX},${py * fit.scale + fit.offsetY}`).join(' ')
            const cxs = st.poly.reduce((a, q) => a + q[0], 0) / 4
            const cys = st.poly.reduce((a, q) => a + q[1], 0) / 4
            const state = stallStates?.[st.id] ?? st.state
            const color = FILL[state] ?? OVERLAY.other
            return (
              <g key={st.id}>
                <polygon
                  points={pts}
                  fill={color}
                  fillOpacity={0.28}
                  stroke={color}
                  strokeWidth={4}
                  strokeDasharray={st.source === 'extrapolated' ? '12 8' : undefined}
                >
                  <title>{`${st.id}: ${LABEL[state] ?? state}${st.source === 'extrapolated' ? ' (deducido, revisar)' : ''}`}</title>
                </polygon>
                <text
                  x={cxs * fit.scale + fit.offsetX}
                  y={cys * fit.scale + fit.offsetY + 10}
                  textAnchor="middle"
                  fill={PALETTE.warmWhite}
                  fontSize={28}
                  fontWeight={700}
                  fontFamily="monospace"
                  pointerEvents="none"
                >
                  {st.id}
                </text>
              </g>
            )
          })}

        {overlays && !showPhoto && plan && fit &&
          (liveCars ? liveCars.map((box) => ({ box, partial: false, conf: 1 })) : plan.cars).map((car, i) => {
            const [bx, by, bw, bh] = car.box
            const x = bx * fit.scale + fit.offsetX
            const y = by * fit.scale + fit.offsetY
            const w = bw * fit.scale
            const h = bh * fit.scale
            return (
              <g key={`c${i}`} opacity={car.partial ? 0.7 : 1}>
                <rect x={x + w * 0.05} y={y + h * 0.08} width={w * 0.9} height={h * 0.84} rx={Math.min(w, h) * 0.22} fill={PALETTE.steel} stroke={OVERLAY.vehicle} strokeWidth={3} strokeDasharray={car.partial ? '10 8' : undefined} />
                <rect x={x + w * 0.3} y={y + h * 0.22} width={w * 0.34} height={h * 0.56} rx={8} fill={PALETTE.ink} opacity={0.6} />
              </g>
            )
          })}

        {overlays && !planStalls && mapped.map((space) => {
          const roi = mapping[space.id]!
          return (
            <text
              key={`t${space.id}`}
              x={(roi.x + roi.w / 2) * CANVAS_W}
              y={(roi.y + roi.h / 2) * CANVAS_H + 10}
              textAnchor="middle"
              fill={PALETTE.warmWhite}
              fontSize={30}
              fontWeight={700}
              fontFamily="monospace"
              pointerEvents="none"
            >
              {space.label}
            </text>
          )
        })}
        {cameraView && fit && (
          <rect
            x={cameraView.x * fit.scale + fit.offsetX}
            y={cameraView.y * fit.scale + fit.offsetY}
            width={cameraView.w * fit.scale}
            height={cameraView.h * fit.scale}
            fill="none"
            stroke={PALETTE.warmWhite}
            strokeWidth={4}
            strokeDasharray="18 10"
            opacity={0.85}
            pointerEvents="none"
          />
        )}
      </svg>
      <div className="flex flex-wrap gap-x-4 gap-y-1 px-3 py-2 text-xs text-text-secondary bg-surface-muted">
        {(['occupied', 'available', 'unknown'] as const).map((s) => (
          <span key={s} className="inline-flex items-center gap-1.5">
            <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: FILL[s] }} />
            {LABEL[s]}
          </span>
        ))}
        {plan && <span>Rayas y autos de la propuesta importada (línea discontinua: auto cortado por el borde)</span>}
      </div>
    </div>
  )
}
