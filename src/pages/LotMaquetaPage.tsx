import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FileJson, Film, RotateCcw } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { parseMaqueta, type MaquetaData } from '../core/maquetaImport'
import { OVERLAY, PALETTE } from '../config/palette'
import { scanAerial } from '../services/aerialScan'
import { cn } from '../utils/cn'
import type { SpaceStatus } from '../types'

type View = 'over' | 'maqueta' | 'foto'

interface Loaded {
  data: MaquetaData
  imageUrl: string | null
  reasons: Record<string, string>
  title: string
  detail: string
}

const COLOR: Record<SpaceStatus | string, string> = {
  available: OVERLAY.free,
  occupied: OVERLAY.occupied,
  unknown: OVERLAY.other,
}
const LABEL: Record<string, string> = { available: 'Libre', occupied: 'Ocupado', unknown: 'Indeterminado' }
const NUM = (s: string) => Number(s.replace(/\D/g, '')) || 0

function reasonsFrom(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {}
  const stalls = (raw as { stalls?: { id?: string; reason?: string; sconf?: number }[] })?.stalls
  if (Array.isArray(stalls)) {
    for (const s of stalls) {
      if (s?.id && s.reason) out[s.id] = `${s.reason}${typeof s.sconf === 'number' ? ` · confianza ${Math.round(s.sconf * 100)} %` : ''}`
    }
  }
  return out
}

/** Maqueta del lote: plano armado desde el video del dron, con cajones propuestos y estados */
export function LotMaquetaPage() {
  const [loaded, setLoaded] = useState<Loaded | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState('')
  const [view, setView] = useState<View>('over')
  const [show, setShow] = useState({ stalls: true, cars: true, lines: true })
  const [hover, setHover] = useState<string | null>(null)
  const jsonInput = useRef<HTMLInputElement>(null)
  const videoInput = useRef<HTMLInputElement>(null)
  const urlRef = useRef<string | null>(null)

  const setImage = (url: string | null, own: boolean) => {
    if (urlRef.current) URL.revokeObjectURL(urlRef.current)
    urlRef.current = own ? url : null
  }
  useEffect(() => () => { if (urlRef.current) URL.revokeObjectURL(urlRef.current) }, [])

  const loadDefault = useCallback(async () => {
    setError('')
    try {
      const res = await fetch('/lote/maqueta.json', { cache: 'no-cache' })
      if (!res.ok) throw new Error('No se encontró la maqueta incluida')
      const raw = await res.json()
      const parsed = parseMaqueta(raw)
      if ('error' in parsed) throw new Error(parsed.error)
      setImage(null, false)
      setLoaded({
        data: parsed.data,
        imageUrl: '/lote/mosaic.jpg',
        reasons: reasonsFrom(raw),
        title: 'parking_test.mp4 · video del dron',
        detail: `mosaico ${parsed.data.w} × ${parsed.data.h} px · detector YOLO11x modo aéreo (Python)`,
      })
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo cargar la maqueta.')
    }
  }, [])

  useEffect(() => { void loadDefault() }, [loadDefault])

  const importFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    setError('')
    const list = Array.from(files)
    const json = list.find((f) => f.name.toLowerCase().endsWith('.json'))
    const img = list.find((f) => /\.(jpe?g|png|webp)$/i.test(f.name))
    if (!json) return setError('Selecciona el maqueta.json (y, si quieres la foto, el mosaic.jpg).')
    try {
      const raw = JSON.parse(await json.text())
      const parsed = parseMaqueta(raw)
      if ('error' in parsed) return setError(parsed.error)
      const url = img ? URL.createObjectURL(img) : null
      setImage(url, true)
      setLoaded({
        data: parsed.data,
        imageUrl: url,
        reasons: reasonsFrom(raw),
        title: `Importada · ${json.name}`,
        detail: `mosaico ${parsed.data.w} × ${parsed.data.h} px`,
      })
      setView(url ? 'over' : 'maqueta')
    } catch {
      setError('No pude leer el archivo. Usa el maqueta.json que genera mosaic_map.py.')
    }
  }

  const fromVideo = async (files: FileList | null) => {
    const file = files?.[0]
    if (!file) return
    setError('')
    setBusy('Preparando el video…')
    const video = document.createElement('video')
    const src = URL.createObjectURL(file)
    try {
      video.src = src
      video.muted = true
      video.playsInline = true
      await new Promise<void>((ok, bad) => {
        video.onloadedmetadata = () => ok()
        video.onerror = () => bad(new Error('No pude abrir ese video.'))
      })
      const res = await scanAerial(video, { samples: 12, onProgress: setBusy })
      setImage(res.mosaicUrl, true)
      setLoaded({
        data: res.data,
        imageUrl: res.mosaicUrl,
        reasons: {},
        title: `${file.name} · generada en el navegador`,
        detail: `${res.framesUsed} de ${res.framesSampled} fotogramas · ${res.vehicles} autos · ${res.engine}`,
      })
      setView('over')
      if (res.warnings.length) setError(res.warnings.join(' '))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'No se pudo armar la maqueta.')
    } finally {
      URL.revokeObjectURL(src)
      setBusy('')
    }
  }

  const stalls = useMemo(
    () => (loaded ? [...loaded.data.stalls].sort((a, b) => NUM(a.id) - NUM(b.id)) : []),
    [loaded],
  )
  const counts = useMemo(() => {
    const c = { occupied: 0, available: 0, unknown: 0 }
    for (const s of stalls) c[s.state as keyof typeof c] += 1
    return c
  }, [stalls])

  const data = loaded?.data
  const photo = !!loaded?.imageUrl && view !== 'maqueta'
  const overlays = view !== 'foto'

  return (
    <div>
      <PageHeader
        title="Maqueta del lote"
        description="Plano reconstruido desde el video del dron: autos detectados y cajones propuestos con su estado."
        action={
          <div className="flex flex-wrap gap-2">
            <Button variant="secondary" onClick={() => jsonInput.current?.click()} disabled={!!busy}>
              <FileJson className="h-4 w-4" /> Importar resultado
            </Button>
            <Button variant="secondary" onClick={() => videoInput.current?.click()} disabled={!!busy}>
              <Film className="h-4 w-4" /> Generar desde video
            </Button>
            <Button variant="ghost" onClick={() => void loadDefault()} disabled={!!busy}>
              <RotateCcw className="h-4 w-4" /> Resultado incluido
            </Button>
            <input ref={jsonInput} type="file" multiple accept=".json,image/*" className="hidden" onChange={(e) => { void importFiles(e.target.files); e.target.value = '' }} />
            <input ref={videoInput} type="file" accept="video/*,image/*" className="hidden" onChange={(e) => { void fromVideo(e.target.files); e.target.value = '' }} />
          </div>
        }
      />

      {busy && <Alert variant="info" className="mb-4">{busy}</Alert>}
      {error && <Alert variant="warning" className="mb-4">{error}</Alert>}

      {loaded && data && (
        <>
          <p className="text-xs font-mono text-text-secondary mb-3">
            {loaded.title} · {loaded.detail} · estado: propuesta sin confirmar
          </p>

          <Card padding="sm" className="mb-4">
            <div className="flex flex-wrap items-center gap-2 mb-3">
              <div className="flex gap-1" role="group" aria-label="Vista">
                {([['foto', 'Foto'], ['over', 'Superpuesto'], ['maqueta', 'Maqueta']] as const).map(([m, label]) => (
                  <button
                    key={m}
                    type="button"
                    disabled={m !== 'maqueta' && !loaded.imageUrl}
                    aria-pressed={view === m}
                    onClick={() => setView(m)}
                    className={cn(
                      'px-3 py-1.5 rounded-lg text-sm font-medium disabled:opacity-40',
                      view === m ? 'bg-primary text-white' : 'bg-surface-muted text-text-secondary hover:text-ink',
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="flex gap-4 ml-auto text-sm">
                {([['stalls', 'Cajones'], ['cars', 'Vehículos'], ['lines', 'Rayas']] as const).map(([k, label]) => (
                  <label key={k} className="inline-flex items-center gap-1.5 cursor-pointer">
                    <input type="checkbox" checked={show[k]} onChange={(e) => setShow((s) => ({ ...s, [k]: e.target.checked }))} />
                    {label}
                  </label>
                ))}
              </div>
            </div>

            <svg
              viewBox={`0 0 ${data.w} ${data.h}`}
              className="block w-full rounded-lg"
              style={{ background: photo ? PALETTE.ink : PALETTE.graphite }}
              role="img"
              aria-label={`Maqueta con ${stalls.length} cajones`}
            >
              {photo && <image href={loaded.imageUrl!} x={0} y={0} width={data.w} height={data.h} />}
              {overlays && show.lines && data.lines.map((l, i) => (
                <line key={`l${i}`} x1={l[0]} y1={l[1]} x2={l[2]} y2={l[3]} stroke={photo ? '#ffffff' : PALETTE.warmWhite} strokeWidth={3} opacity={photo ? 0.5 : 0.35} strokeLinecap="round" />
              ))}
              {overlays && show.cars && data.cars.map((c, i) => {
                const [x, y, w, h] = c.box
                return photo ? (
                  <rect key={`c${i}`} x={x} y={y} width={w} height={h} fill="none" stroke={OVERLAY.vehicle} strokeWidth={3} strokeDasharray={c.partial ? '10 6' : undefined} />
                ) : (
                  <g key={`c${i}`} opacity={c.partial ? 0.7 : 1}>
                    <rect x={x + w * 0.05} y={y + h * 0.08} width={w * 0.9} height={h * 0.84} rx={Math.min(w, h) * 0.22} fill={PALETTE.steel} stroke={OVERLAY.vehicle} strokeWidth={3} strokeDasharray={c.partial ? '10 6' : undefined} />
                    <rect x={x + w * 0.3} y={y + h * 0.22} width={w * 0.34} height={h * 0.56} rx={6} fill={PALETTE.ink} opacity={0.6} />
                  </g>
                )
              })}
              {overlays && show.stalls && stalls.map((s) => {
                const pts = s.poly.map((p) => p.join(',')).join(' ')
                const cx = s.poly.reduce((a, p) => a + p[0], 0) / 4
                const cy = s.poly.reduce((a, p) => a + p[1], 0) / 4
                const col = COLOR[s.state] ?? OVERLAY.other
                const active = hover === s.id
                return (
                  <g key={s.id} onMouseEnter={() => setHover(s.id)} onMouseLeave={() => setHover(null)}>
                    <polygon points={pts} fill={col} fillOpacity={active ? 0.5 : 0.25} stroke={col} strokeWidth={active ? 5 : 3} strokeDasharray={s.source === 'extrapolated' ? '12 8' : undefined}>
                      <title>{`${s.id}: ${LABEL[s.state]}${s.source === 'extrapolated' ? ' (deducido, revisar)' : ''}`}</title>
                    </polygon>
                    <text x={cx} y={cy + 8} textAnchor="middle" fill="#fff" stroke="#000" strokeWidth={3} paintOrder="stroke" fontSize={24} fontWeight={700} fontFamily="monospace" pointerEvents="none">{s.id}</text>
                  </g>
                )
              })}
            </svg>

            <div className="flex flex-wrap gap-x-4 gap-y-1 mt-3 text-xs text-text-secondary">
              {(['occupied', 'available', 'unknown'] as const).map((k) => (
                <span key={k} className="inline-flex items-center gap-1.5">
                  <i className="inline-block h-2.5 w-2.5 rounded-sm" style={{ background: COLOR[k] }} />
                  {LABEL[k]}
                </span>
              ))}
              <span>línea continua: visto con auto · línea discontinua: deducido (revisar)</span>
            </div>
          </Card>

          <div className="grid grid-cols-3 gap-3 mb-4">
            {([['occupied', 'Ocupado'], ['available', 'Libre'], ['unknown', 'Indeterminado']] as const).map(([k, label]) => (
              <Card key={k} padding="sm">
                <div className="text-3xl font-bold tabular-nums" style={{ color: COLOR[k] }}>{counts[k]}</div>
                <div className="text-sm text-text-secondary">{label}</div>
              </Card>
            ))}
          </div>

          <Card padding="sm">
            <h2 className="text-sm font-semibold text-ink mb-2">Cajones propuestos ({stalls.length})</h2>
            <ul className="divide-y divide-border">
              {stalls.map((s) => (
                <li
                  key={s.id}
                  onMouseEnter={() => setHover(s.id)}
                  onMouseLeave={() => setHover(null)}
                  className={cn('flex items-center gap-3 py-2 px-1 rounded', hover === s.id && 'bg-surface-muted')}
                >
                  <span className="font-mono font-bold w-10">{s.id}</span>
                  <span className="flex-1 text-sm text-text-secondary">
                    {loaded.reasons[s.id] ?? (s.source === 'extrapolated' ? 'sin vehículo detectado (deducido)' : 'auto visto')}
                  </span>
                  <span className="text-xs font-semibold px-2 py-0.5 rounded-full" style={{ background: COLOR[s.state], color: OVERLAY.text }}>
                    {LABEL[s.state]}
                  </span>
                </li>
              ))}
            </ul>
          </Card>
        </>
      )}
    </div>
  )
}
