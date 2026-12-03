import { useMemo } from 'react'
import { CheckCircle2, Eye, Loader2, RefreshCw, ScanEye, X } from 'lucide-react'
import { Link } from 'react-router-dom'
import { Button } from '../ui/Button'
import { Card, CardHeader } from '../ui/Card'
import { MaquetaPlan } from './MaquetaPlan'
import type { LotPlan, Offset, PixelBox } from '../../core/lotPlan'
import type { ParkingSpace, Roi, SpaceStatus } from '../../types'
import { cn } from '../../utils/cn'

export interface LotEvent {
  id: number
  at: number
  kind: 'occupied' | 'available' | 'misplaced' | 'info'
  text: string
}

interface LotMapPanelProps {
  scanning: { pct: number; message: string } | null
  onCancelScan: () => void
  plan: LotPlan | null
  imageUrl: string | null
  spaces: ParkingSpace[]
  /** Ubicación de la cámara en el plano ahora mismo (solo con maqueta confirmada y video en marcha) */
  placement: { offset: Offset } | null
  liveCars: PixelBox[] | null
  events: LotEvent[]
  /** El detector está corriendo y vigilando eventos */
  watching: boolean
  /** Mapeo propuesto por el método clásico (cámara fija), sin maqueta de plano */
  legacyProposed: boolean
  canScan: boolean
  busy: boolean
  dwellMinutes: number
  onScan: () => void
  onConfirm: () => void
  message: string
  editHref: string
}

const NUM = (s: string) => Number(s.replace(/\D/g, '')) || 0

const STEPS = [
  { until: 0.3, label: 'Recorriendo el video o la cámara' },
  { until: 0.85, label: 'Detectando los autos' },
  { until: 0.95, label: 'Alineando vistas y armando el mosaico' },
  { until: 1.01, label: 'Midiendo rayas y proponiendo cajones' },
]

function ScanLoader({ pct, message, onCancel }: { pct: number; message: string; onCancel: () => void }) {
  const percent = Math.round(Math.min(1, Math.max(0, pct)) * 100)
  const active = STEPS.findIndex((s) => pct < s.until)
  return (
    <div className="rounded-lg bg-surface-muted p-5" role="status" aria-live="polite">
      <div className="relative aspect-video overflow-hidden rounded-lg bg-black/70 flex flex-col items-center justify-center gap-3 text-white">
        <div className="absolute inset-0 animate-pulse bg-gradient-to-br from-white/5 via-white/10 to-white/5" aria-hidden="true" />
        <Loader2 className="relative h-8 w-8 animate-spin" aria-hidden="true" />
        <p className="relative text-3xl font-bold tabular-nums">{percent} %</p>
        <p className="relative max-w-md px-4 text-center text-sm text-white/80">{message}</p>
        <div className="relative h-2 w-2/3 max-w-sm overflow-hidden rounded-full bg-white/15">
          <div className="h-full w-full origin-left rounded-full bg-white/80 transition-transform duration-300" style={{ transform: `scaleX(${percent / 100})` }} />
        </div>
      </div>
      <ol className="mt-4 grid gap-1.5 text-sm sm:grid-cols-2">
        {STEPS.map((step, index) => (
          <li
            key={step.label}
            className={cn(
              'flex items-center gap-2',
              index < active ? 'text-success' : index === active ? 'text-ink font-medium' : 'text-text-secondary',
            )}
          >
            {index < active ? (
              <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            ) : index === active ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <span className="h-4 w-4 rounded-full border border-border" aria-hidden="true" />
            )}
            {step.label}
          </li>
        ))}
      </ol>
      <p className="mt-3 text-xs text-text-secondary">
        Estoy armando el mapa del lote. Tu maqueta aparecerá aquí cuando termine; después podrás revisarla y confirmarla.
      </p>
      <Button size="sm" variant="ghost" className="mt-2" onClick={onCancel}>
        <X className="h-3.5 w-3.5" /> Cancelar
      </Button>
    </div>
  )
}

/** Panel «Mapa del carril»: barrido con pantalla de carga, maqueta, confirmación y vigilancia de eventos */
export function LotMapPanel(props: LotMapPanelProps) {
  const { scanning, plan, imageUrl, spaces, placement, liveCars, events, watching, legacyProposed } = props

  const sortedSpaces = useMemo(() => [...spaces].sort((a, b) => a.number - b.number), [spaces])
  const confirmed = plan?.status === 'confirmed'

  // Cajón i del plano ↔ espacio i del carril (mismo orden con que se confirmó la maqueta)
  const stallStates = useMemo(() => {
    if (!plan || !confirmed) return undefined
    const stalls = [...plan.stalls].sort((a, b) => NUM(a.id) - NUM(b.id))
    const out: Record<string, SpaceStatus> = {}
    stalls.forEach((stall, index) => {
      const space = sortedSpaces[index]
      if (space) out[stall.id] = space.status
    })
    return out
  }, [plan, confirmed, sortedSpaces])

  const counts = useMemo(() => {
    const states: string[] = plan
      ? plan.stalls.map((s) => stallStates?.[s.id] ?? s.state)
      : sortedSpaces.filter((s) => s.roi).map((s) => s.status)
    const count = (k: string) => states.filter((s) => s === k).length
    return { occupied: count('occupied'), available: count('available'), unknown: states.length - count('occupied') - count('available') }
  }, [plan, stallStates, sortedSpaces])

  const mapping = useMemo(
    () => Object.fromEntries(sortedSpaces.map((s) => [s.id, s.roi ?? null])) as Record<string, Roi | null>,
    [sortedSpaces],
  )

  const hasLegacy = !plan && sortedSpaces.some((s) => s.roi)
  const view = placement && plan ? { x: placement.offset.x, y: placement.offset.y, w: plan.frameW, h: plan.frameH } : null

  const description = scanning
    ? 'Armando el mapa del lote…'
    : plan
      ? confirmed
        ? `Maqueta confirmada · ${plan.stalls.length} cajones`
        : `Propuesta sin confirmar · ${plan.stalls.length} cajones`
      : hasLegacy
        ? `${sortedSpaces.filter((s) => s.roi).length} de ${sortedSpaces.length} espacios con región definida.`
        : 'Todavía no hay mapa: genéralo desde el video con un clic.'

  return (
    <Card>
      <CardHeader
        title="Mapa del carril"
        description={description}
        action={
          <div className="flex items-center gap-3">
            <Button size="sm" variant="outline" onClick={props.onScan} disabled={props.busy || !props.canScan}>
              {props.busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ScanEye className="h-3.5 w-3.5" />}
              {plan || hasLegacy ? 'Rehacer mapa' : 'Generar mapa automático'}
            </Button>
            <Link to={props.editHref} className="text-sm text-primary">
              Editar mapeo
            </Link>
          </div>
        }
      />

      {props.message && !scanning && (
        <p role="status" className="mb-3 text-xs text-text-secondary">
          {props.message}
        </p>
      )}

      {scanning ? (
        <ScanLoader pct={scanning.pct} message={scanning.message} onCancel={props.onCancelScan} />
      ) : plan || hasLegacy ? (
        <>
          {plan && !confirmed && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              <span className="flex-1 min-w-[16rem]">
                Esta es una <strong>propuesta</strong>: los cajones punteados están deducidos. Revísala; cuando esté bien,
                confírmala y el sistema pasará a vigilar solo los eventos (autos que entran, salen o se estacionan mal).
              </span>
              <Button size="sm" onClick={props.onConfirm} disabled={props.busy}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirmar maqueta
              </Button>
            </div>
          )}
          {hasLegacy && legacyProposed && (
            <div className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border border-warning/40 bg-warning/10 px-3 py-2 text-sm">
              <span className="flex-1 min-w-[16rem]">Mapa propuesto automáticamente. Confírmalo cuando esté bien.</span>
              <Button size="sm" onClick={props.onConfirm} disabled={props.busy}>
                <CheckCircle2 className="h-3.5 w-3.5" /> Confirmar mapa
              </Button>
            </div>
          )}
          {confirmed && (
            <div className="mb-3 flex items-center gap-2 rounded-lg bg-success/10 px-3 py-2 text-sm text-success">
              <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>
                {watching
                  ? `Vigilando eventos en tiempo real. Un auto se reporta como mal estacionado solo tras ${props.dwellMinutes} min quieto.`
                  : 'Maqueta lista. Al conectar la cámara o el video, el sistema solo vigilará eventos.'}
              </span>
            </div>
          )}

          <MaquetaPlan
            spaces={plan ? [] : sortedSpaces}
            mapping={plan ? {} : mapping}
            plan={plan}
            planStalls={!!plan}
            imageUrl={plan ? imageUrl : null}
            stallStates={stallStates}
            cameraView={view}
            liveCars={watching && confirmed ? liveCars : null}
          />

          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            {(
              [
                ['occupied', 'Ocupado', 'text-danger'],
                ['available', 'Libre', 'text-success'],
                ['unknown', 'Indeterminado', 'text-warning'],
              ] as const
            ).map(([k, label, color]) => (
              <div key={k} className="rounded-lg bg-surface-muted px-2 py-2">
                <div className={cn('text-2xl font-bold tabular-nums', color)}>{counts[k]}</div>
                <div className="text-xs text-text-secondary">{label}</div>
              </div>
            ))}
          </div>

          {events.length > 0 && (
            <div className="mt-4">
              <p className="mb-1 text-sm font-medium text-ink">Eventos recientes</p>
              <ul className="space-y-1 text-sm" aria-live="polite">
                {events.slice(0, 8).map((event) => (
                  <li key={event.id} className="flex items-center gap-2 rounded-lg bg-surface-muted px-2.5 py-1.5">
                    <span
                      className={cn(
                        'h-2 w-2 shrink-0 rounded-full',
                        event.kind === 'occupied' && 'bg-danger',
                        event.kind === 'available' && 'bg-success',
                        event.kind === 'misplaced' && 'bg-warning',
                        event.kind === 'info' && 'bg-text-secondary',
                      )}
                      aria-hidden="true"
                    />
                    <span className="flex-1">{event.text}</span>
                    <time className="text-xs text-text-secondary tabular-nums">
                      {new Date(event.at).toLocaleTimeString('es-BO', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </time>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      ) : (
        <div className="rounded-lg bg-surface-muted p-6 text-center text-sm text-text-secondary">
          <p>Conecta la cámara o sube el video del dron y pulsa «Generar mapa automático».</p>
          <p className="mt-1">El sistema recorre todo el video (o gira con la cámara), detecta los autos, une las vistas y dibuja aquí la maqueta con los cajones.</p>
          <Link to="/maqueta" className="mt-3 inline-block text-primary">
            <RefreshCw className="mr-1 inline h-3.5 w-3.5" aria-hidden="true" />
            Ver la maqueta del lote de ejemplo
          </Link>
        </div>
      )}
    </Card>
  )
}
