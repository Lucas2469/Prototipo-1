import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { FileJson, FileVideo, LayoutGrid, Loader2, RotateCcw, Save, Sparkles } from 'lucide-react'
import { autoMapSpaces, stableVehicles } from '../../core/autoMap'
import { autoDistributeRois, clampRoi, normalizeAngle } from '../../core/vision'
import { viewFor } from '../../core/spaceViews'
import { scanVehicles, type ScanSource } from '../../services/vehicleScan'
import { scanAerial } from '../../services/aerialScan'
import { assignStalls, parseMaqueta, type MaquetaData } from '../../core/maquetaImport'
import { MaquetaPlan } from './MaquetaPlan'
import type { ParkingSpace, Roi, SpaceStatus } from '../../types'
import { cn } from '../../utils/cn'
import { Button } from '../ui/Button'
import { PALETTE } from '../../config/palette'

type Mapping = Record<string, Roi | null>

interface RoiEditorProps {
  cameraId: string
  spaces: ParkingSpace[]
  cameraNames: Record<string, string>
  onSave: (mapping: { spaceId: string; roi: Roi | null; keepPolygon?: boolean; proposed?: boolean }[]) => Promise<void>
  readOnly?: boolean
  /**
   * Muestra el control de ángulo del cajón. Solo sirve con un modelo de caja
   * orientada (YOLOv8-OBB), que es el que puede comparar la inclinación del
   * vehículo con la del espacio pintado.
   */
  showAngle?: boolean
}

function initialMapping(cameraId: string, spaces: ParkingSpace[]): Mapping {
  return Object.fromEntries(
    spaces.map((space) => [
      space.id,
      // Región del cajón EN ESTA CÁMARA: la principal si es suya, o su vista adicional si el cajón es de otra cámara
      viewFor(space, cameraId)?.roi ? { ...viewFor(space, cameraId)!.roi! } : null,
    ]),
  )
}

/**
 * Editor del mapeo de espacios: dibuja la región de interés de cada cajón
 * sobre el encuadre de la cámara (perfil, módulo 5.4).
 */
export function RoiEditor({
  cameraId,
  spaces,
  cameraNames,
  onSave,
  readOnly = false,
  showAngle = false,
}: RoiEditorProps) {
  const svgRef = useRef<SVGSVGElement>(null)
  const bgVideoRef = useRef<HTMLVideoElement>(null)
  const bgImgRef = useRef<HTMLImageElement>(null)
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; startX: number; startY: number; roi: Roi } | null>(null)

  const [mapping, setMapping] = useState<Mapping>(() => initialMapping(cameraId, spaces))
  const [selected, setSelected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [cameraError, setCameraError] = useState('')
  const [scanState, setScanState] = useState<{ running: boolean; message: string; tone: 'info' | 'ok' | 'error' }>({
    running: false,
    message: '',
    tone: 'info',
  })
  const [background, setBackground] = useState<{ url: string; kind: 'image' | 'video' } | null>(null)
  /** Plano importado de mosaic_map.py: se dibuja sin deformar (barras arriba y abajo) */
  const [imported, setImported] = useState<{ data: MaquetaData; states: Record<string, SpaceStatus> } | null>(null)
  const [viewMode, setViewMode] = useState<'editor' | 'maqueta'>('editor')
  const [aerialMode, setAerialMode] = useState(false)
  const [proposedIds, setProposedIds] = useState<Set<string>>(new Set())

  const sorted = [...spaces].sort((a, b) => a.number - b.number)
  const mappedCount = Object.values(mapping).filter(Boolean).length
  const proposedCount = spaces.filter((s) => s.mappingStatus === 'proposed' && s.roi).length
  const dirty = JSON.stringify(mapping) !== JSON.stringify(initialMapping(cameraId, spaces))

  // Firma de los espacios: cambia al cargar la lista o al guardar un mapeo,
  // pero no cuando solo cambia el estado (ocupado/disponible) de un espacio.
  const spacesSignature = spaces
    .map((space) => `${space.id}:${space.cameraId ?? ''}:${space.roi ? `${space.roi.x},${space.roi.y},${space.roi.w},${space.roi.h},${space.roi.angle ?? 0}` : ''}:${JSON.stringify(space.views ?? {})}`)
    .join('|')

  useEffect(() => {
    setMapping(initialMapping(cameraId, spaces))
    setSelected(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraId, spacesSignature])

  // Libera el archivo de fondo al cambiarlo o al salir
  useEffect(() => {
    return () => {
      if (background) URL.revokeObjectURL(background.url)
    }
  }, [background])

  /** Usa un video o una foto del carril como fondo para dibujar los cajones (sin cámara) */
  const loadBackground = (file: File | undefined) => {
    if (!file) return
    const kind = file.type.startsWith('video/') ? 'video' : file.type.startsWith('image/') ? 'image' : null
    if (!kind) {
      setCameraError('Ese archivo no es una imagen ni un video.')
      return
    }
    setCameraError('')
    setBackground({ url: URL.createObjectURL(file), kind })
  }

  /**
   * Mapeo automático: revisa varios fotogramas del video/foto/cámara que se ve en
   * pantalla, detecta los vehículos que están quietos y deduce dónde están los
   * cajones (incluidos los vacíos). Es una propuesta: se puede ajustar antes de guardar.
   */
  const autoMap = async () => {
    const source: ScanSource | null =
      background?.kind === 'video' ? bgVideoRef.current : background?.kind === 'image' ? bgImgRef.current : null
    if (!source) {
      setScanState({ running: false, tone: 'error', message: 'Primero carga un video o una foto del carril (por ejemplo, una captura de la cámara IP).' })
      return
    }
    const ready = source instanceof HTMLVideoElement ? source.readyState >= 2 : source.complete && source.naturalWidth > 0
    if (!ready) {
      setScanState({ running: false, tone: 'error', message: 'La imagen todavía no está lista. Espera un segundo e inténtalo otra vez.' })
      return
    }

    const targets = sorted.filter((space) => !space.cameraId || space.cameraId === cameraId)
    if (targets.length === 0) {
      setScanState({ running: false, tone: 'error', message: 'Este carril no tiene espacios registrados para mapear.' })
      return
    }

    if (aerialMode) {
      await runAerial(source)
      return
    }

    setScanState({ running: true, tone: 'info', message: 'Cargando el modelo de detección…' })
    try {
      const { frames, engine } = await scanVehicles(source, {
        samples: 8,
        intervalMs: 1000,
        onProgress: (done, total, name) =>
          setScanState({ running: true, tone: 'info', message: `Analizando fotograma ${done} de ${total} con ${name}…` }),
      })
      const vehicles = stableVehicles(frames)
      const result = autoMapSpaces(vehicles, targets.length)

      // Sin autos con el modo normal: suele ser una vista aérea. Se reintenta con el modo aéreo.
      if (result.method === 'distribuido') {
        setScanState({ running: true, tone: 'info', message: 'No vi autos con el modo normal; pruebo la vista aérea (dron)…' })
        await runAerial(source)
        return
      }

      setMapping((current) => {
        const next = { ...current }
        targets.forEach((space, index) => {
          next[space.id] = result.rois[index] ?? null
        })
        return next
      })
      setSelected(null)

      setScanState({
        running: false,
        tone: result.method === 'vehiculos' ? 'ok' : 'error',
        message:
          result.method === 'vehiculos'
            ? `Listo con ${engine}: ${result.detected} vehículo(s) vistos y ${result.inferred} cajón(es) deducidos en ${result.rows} fila(s). Revisa que cada rectángulo calce con un cajón, ajusta lo necesario y guarda.`
            : 'No se detectó ningún vehículo, así que repartí los cajones en cuadrícula como punto de partida. Usa un fotograma donde se vean estacionados y vuelve a intentarlo, o ajústalos a mano.',
      })
    } catch (error) {
      console.error('Mapeo automático falló:', error)
      setScanState({
        running: false,
        tone: 'error',
        message: 'No se pudo analizar la imagen (si es un video externo, puede bloquear la lectura de sus píxeles). Prueba con un video o una foto descargados de la cámara.',
      })
    }
  }

  /**
   * Aplica un plano propuesto (de la importación o del análisis aéreo): reparte
   * los cajones entre los espacios del carril, deja el mapeo «propuesto» y
   * muestra la maqueta. Devuelve un resumen para el aviso al usuario.
   */
  const applyPlan = (data: MaquetaData, imageUrl?: string): { error: string } | { used: number; notes: string[] } => {
    const targets = sorted.filter((space) => !space.cameraId || space.cameraId === cameraId)
    if (targets.length === 0) return { error: 'Este carril no tiene espacios registrados para mapear.' }
    const result = assignStalls(data, targets.length)
    const ordered = [...data.stalls].sort((x, y) => x.id.localeCompare(y.id, undefined, { numeric: true }))
    const states: Record<string, SpaceStatus> = {}
    targets.forEach((space, index) => {
      if (ordered[index]) states[space.id] = ordered[index].state
    })
    setMapping((current) => {
      const next = { ...current }
      targets.forEach((space, index) => {
        next[space.id] = result.rois[index] ?? null
      })
      return next
    })
    setProposedIds(new Set(targets.slice(0, result.used).map((space) => space.id)))
    setImported({ data, states })
    if (imageUrl) {
      setBackground({ url: imageUrl, kind: 'image' })
    }
    setSelected(null)
    setViewMode('maqueta')
    const notes = [
      result.leftoverStalls > 0 ? `${result.leftoverStalls} cajón(es) de la propuesta no tienen espacio registrado y no se usaron` : '',
      result.leftoverSpaces > 0 ? `${result.leftoverSpaces} espacio(s) del carril quedaron sin región` : '',
    ].filter(Boolean)
    return { used: result.used, notes }
  }

  /**
   * Importa el resultado de `python mosaic_map.py` (maqueta.json y, si se elige,
   * mosaic.jpg como fondo).
   */
  const importMaqueta = async (files: FileList | null) => {
    if (!files || files.length === 0) return
    const list = Array.from(files)
    const jsonFile = list.find((f) => f.name.toLowerCase().endsWith('.json'))
    const imageFile = list.find((f) => f.type.startsWith('image/'))
    if (!jsonFile) {
      setScanState({ running: false, tone: 'error', message: 'Elige también el archivo maqueta.json (y, si quieres, mosaic.jpg).' })
      return
    }
    try {
      const parsed = parseMaqueta(JSON.parse(await jsonFile.text()))
      if ('error' in parsed) {
        setScanState({ running: false, tone: 'error', message: parsed.error })
        return
      }
      const applied = applyPlan(parsed.data, imageFile ? URL.createObjectURL(imageFile) : undefined)
      if ('error' in applied) {
        setScanState({ running: false, tone: 'error', message: applied.error })
        return
      }
      setScanState({
        running: false,
        tone: 'ok',
        message: `Importé ${applied.used} cajón(es) del plano de ${parsed.data.w}×${parsed.data.h}px.${applied.notes.length ? ` ${applied.notes.join('; ')}.` : ''} Son una propuesta: revísalos en «Editor» y en «Maqueta» y pulsa «Guardar mapeo».`,
      })
    } catch (error) {
      console.error('Importar maqueta falló:', error)
      setScanState({ running: false, tone: 'error', message: 'No pude leer ese archivo. Elige el maqueta.json que dejó mosaic_map.py.' })
    }
  }

  /**
   * Mapeo automático en vista aérea (dron): alinea fotogramas, detecta los autos
   * con las etiquetas que los modelos dan a un auto visto desde arriba, mide
   * las rayas y propone los cajones. Muestra el resultado en la maqueta.
   */
  const runAerial = async (source: ScanSource) => {
    setScanState({ running: true, tone: 'info', message: 'Analizando en vista aérea…' })
    try {
      const result = await scanAerial(source, {
        samples: 12,
        onProgress: (message) => setScanState({ running: true, tone: 'info', message }),
      })
      const applied = applyPlan(result.data, result.mosaicUrl)
      if ('error' in applied) {
        URL.revokeObjectURL(result.mosaicUrl)
        setScanState({ running: false, tone: 'error', message: applied.error })
        return
      }
      const empty = result.data.stalls.filter((st) => st.state === 'available').length
      setScanState({
        running: false,
        tone: 'ok',
        message: `Listo con ${result.engine}: ${result.vehicles} auto(s) en ${result.framesUsed} fotograma(s), ${applied.used} cajón(es) propuestos (${empty} deducidos sin auto)${result.angleDeg !== null ? `, rayas a ${result.angleDeg}°` : ''}. ${[...result.warnings, ...applied.notes].join(' ')} Revisa la maqueta, ajusta en «Editor» y pulsa «Guardar mapeo».`.trim(),
      })
    } catch (error) {
      console.error('Mapeo aéreo falló:', error)
      setScanState({
        running: false,
        tone: 'error',
        message: error instanceof Error ? error.message : 'No se pudo analizar el video en vista aérea.',
      })
    }
  }

  const toNormalized = (clientX: number, clientY: number) => {
    const rect = svgRef.current!.getBoundingClientRect()
    return { x: (clientX - rect.left) / rect.width, y: (clientY - rect.top) / rect.height }
  }

  const startDrag = (event: ReactPointerEvent, id: string, mode: 'move' | 'resize') => {
    if (readOnly) return
    const roi = mapping[id]
    if (!roi) return
    event.stopPropagation()
    ;(event.target as Element).setPointerCapture?.(event.pointerId)
    const point = toNormalized(event.clientX, event.clientY)
    drag.current = { id, mode, startX: point.x, startY: point.y, roi }
    setSelected(id)
  }

  const onPointerMove = (event: ReactPointerEvent) => {
    const current = drag.current
    if (!current) return
    const point = toNormalized(event.clientX, event.clientY)
    const dx = point.x - current.startX
    const dy = point.y - current.startY
    const next =
      current.mode === 'move'
        ? { ...current.roi, x: current.roi.x + dx, y: current.roi.y + dy }
        : { ...current.roi, w: current.roi.w + dx, h: current.roi.h + dy }
    setMapping((m) => ({ ...m, [current.id]: clampRoi(next) }))
  }

  const endDrag = () => {
    drag.current = null
  }

  const toggleSpace = (id: string, enabled: boolean) => {
    setMapping((m) => {
      if (!enabled) return { ...m, [id]: null }
      const index = sorted.findIndex((s) => s.id === id)
      const fallback = autoDistributeRois(sorted.length)[index]
      return { ...m, [id]: { ...(spaces.find((s) => s.id === id)?.roi ?? fallback) } }
    })
    if (enabled) setSelected(id)
  }

  const distribute = () => {
    const active = sorted.filter((space) => mapping[space.id])
    const rois = autoDistributeRois(active.length)
    setMapping((m) => {
      const next = { ...m }
      active.forEach((space, index) => {
        next[space.id] = rois[index]
      })
      return next
    })
  }

  const updateField = (id: string, field: 'x' | 'y' | 'w' | 'h', percent: string) => {
    const value = Number(percent) / 100
    if (Number.isNaN(value)) return
    setMapping((m) => (m[id] ? { ...m, [id]: clampRoi({ ...m[id]!, [field]: value }) } : m))
  }

  /** Inclinación del cajón: se compara con el ángulo del vehículo detectado */
  const updateAngle = (id: string, degrees: string) => {
    const value = Number(degrees)
    if (Number.isNaN(value)) return
    setMapping((m) => (m[id] ? { ...m, [id]: { ...m[id]!, angle: normalizeAngle(value) } } : m))
  }

  const handleSave = async () => {
    setSaving(true)
    try {
      // Se envían los cajones marcados y los que ESTA cámara tenía y se desmarcaron.
      // Un cajón de otra cámara que aquí no se marcó no se envía: así no se borra el mapeo ajeno.
      // Un cajón de otra cámara que aquí SÍ se marca se guarda como vista adicional (no se le quita).
      const own = Object.entries(mapping).filter(([spaceId, roi]) => {
        if (roi) return true
        const space = spaces.find((s) => s.id === spaceId)
        return !space?.cameraId || !!(space && viewFor(space, cameraId))
      })
      await onSave(
        own.map(([spaceId, roi]) => {
          const space = spaces.find((s) => s.id === spaceId)
          const current = space ? viewFor(space, cameraId) : null
          const unchanged = !!roi && !!current?.roi && JSON.stringify(roi) === JSON.stringify(current.roi)
          return { spaceId, roi, keepPolygon: unchanged && !!current?.polygon, ...(roi && proposedIds.has(spaceId) ? { proposed: true } : {}) }
        }),
      )
      setProposedIds(new Set())
    } finally {
      setSaving(false)
    }
  }

  const selectedRoi = selected ? mapping[selected] : null
  const selectedSpace = spaces.find((s) => s.id === selected)

  return (
    <div className="grid xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-3">
        {proposedCount > 0 && (
          <p role="status" className="text-xs rounded-lg px-3 py-2 bg-warning/10 text-warning">
            {proposedCount} espacio(s) fueron propuestos automáticamente y aún no se han revisado. Compruebe que cada
            recuadro cubra su cajón, ajuste lo que haga falta y pulse «Guardar» para confirmarlos.
          </p>
        )}
        <div className="inline-flex rounded-xl border border-border p-0.5 text-xs" role="group" aria-label="Vista del mapeo">
          {(
            [
              ['editor', 'Editor'],
              ['maqueta', 'Maqueta'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              aria-pressed={viewMode === mode}
              onClick={() => setViewMode(mode)}
              className={cn(
                'px-3 py-1.5 rounded-lg font-medium',
                viewMode === mode ? 'bg-primary text-white' : 'text-text-secondary hover:text-ink',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {viewMode === 'maqueta' && (
          <MaquetaPlan spaces={spaces} mapping={mapping} states={imported?.states} plan={imported?.data ?? null} />
        )}
        <div
          className={cn('relative rounded-lg overflow-hidden bg-black select-none touch-none', viewMode === 'maqueta' && 'hidden')}
        >
          {background?.kind === 'video' && (
            <video
              ref={bgVideoRef}
              src={background.url}
              muted
              loop
              autoPlay
              playsInline
              className="absolute inset-0 w-full h-full object-fill"
            />
          )}
          {background?.kind === 'image' && (
            <img
              ref={bgImgRef}
              src={background.url}
              alt=""
              className={cn('absolute inset-0 w-full h-full', imported ? 'object-contain' : 'object-fill')}
            />
          )}
          <svg
            ref={svgRef}
            viewBox="0 0 1600 900"
            preserveAspectRatio="none"
            className="relative block w-full aspect-video"
            onPointerMove={onPointerMove}
            onPointerUp={endDrag}
            onPointerLeave={endDrag}
            onPointerDown={() => setSelected(null)}
          >
            {!background && (
              <g>
                <rect width={1600} height={900} fill={PALETTE.graphite} />
                {Array.from({ length: 12 }).map((_, i) => (
                  <rect key={i} x={i * 140 + 20} y={90} width={80} height={8} fill={PALETTE.warmWhite} opacity={0.35} />
                ))}
                <rect x={0} y={820} width={1600} height={14} fill={PALETTE.muted} opacity={0.5} />
              </g>
            )}

            {sorted.map((space) => {
              const roi = mapping[space.id]
              if (!roi) return null
              const x = roi.x * 1600
              const y = roi.y * 900
              const w = roi.w * 1600
              const h = roi.h * 900
              const active = selected === space.id
              const angle = roi.angle ?? 0
              return (
                <g
                  key={space.id}
                  transform={angle ? `rotate(${angle} ${x + w / 2} ${y + h / 2})` : undefined}
                >
                  <rect
                    x={x}
                    y={y}
                    width={w}
                    height={h}
                    fill={PALETTE.brand}
                    fillOpacity={active ? 0.35 : 0.18}
                    stroke={active ? PALETTE.warmWhite : PALETTE.brand}
                    strokeWidth={active ? 6 : 4}
                    className={readOnly ? '' : 'cursor-move'}
                    onPointerDown={(event) => startDrag(event, space.id, 'move')}
                  />
                  <text
                    x={x + 12}
                    y={y + 38}
                    fill={PALETTE.warmWhite}
                    fontSize={30}
                    fontWeight={700}
                    fontFamily="monospace"
                    pointerEvents="none"
                  >
                    {space.label}
                  </text>
                  {!readOnly && (
                    <rect
                      x={x + w - 26}
                      y={y + h - 26}
                      width={32}
                      height={32}
                      fill={PALETTE.warmWhite}
                      stroke={PALETTE.brand}
                      strokeWidth={4}
                      className="cursor-nwse-resize"
                      onPointerDown={(event) => startDrag(event, space.id, 'resize')}
                    />
                  )}
                </g>
              )
            })}
          </svg>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!readOnly && (
            <Button size="sm" onClick={() => void autoMap()} disabled={scanState.running}>
              {scanState.running ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
              Mapear automáticamente
            </Button>
          )}
          {!readOnly && (
            <label className="inline-flex items-center gap-1.5 text-xs text-text-secondary cursor-pointer">
              <input
                type="checkbox"
                className="h-3.5 w-3.5 accent-primary"
                checked={aerialMode}
                onChange={(event) => setAerialMode(event.target.checked)}
              />
              Vista aérea (dron)
            </label>
          )}
          <label className="inline-flex">
            <span className="sr-only">Usar un video o una foto como fondo</span>
            <input
              type="file"
              accept="video/*,image/*"
              className="sr-only peer"
              onChange={(e) => {
                loadBackground(e.target.files?.[0])
                e.target.value = ''
              }}
            />
            <span className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-medium text-ink peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
              <FileVideo className="h-3.5 w-3.5" /> Usar un video o foto
            </span>
          </label>
          {!readOnly && (
            <label className="inline-flex">
              <span className="sr-only">Importar maqueta.json y mosaic.jpg</span>
              <input
                type="file"
                accept=".json,application/json,image/*"
                multiple
                className="sr-only peer"
                onChange={(e) => {
                  void importMaqueta(e.target.files)
                  e.target.value = ''
                }}
              />
              <span className="inline-flex cursor-pointer items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-xs font-medium text-ink peer-focus-visible:ring-2 peer-focus-visible:ring-primary">
                <FileJson className="h-3.5 w-3.5" /> Importar maqueta
              </span>
            </label>
          )}
          <p className="text-xs text-text-secondary flex-1 min-w-[220px]">
            Arrastra cada región sobre el espacio pintado; el cuadro blanco de la esquina ajusta su
            tamaño. El detector recorta exactamente estas regiones de cada fotograma.
          </p>
        </div>
        {cameraError && <p className="text-xs text-danger">{cameraError}</p>}
        {scanState.message && (
          <p
            role="status"
            className={cn(
              'text-xs rounded-lg px-3 py-2',
              scanState.tone === 'error' ? 'bg-danger/10 text-danger' : scanState.tone === 'ok' ? 'bg-success/10 text-success' : 'bg-primary/5 text-text-secondary',
            )}
          >
            {scanState.message}
          </p>
        )}
      </div>

      <div className="space-y-4">
        <div className="flex items-center justify-between gap-2">
          <p className="text-sm font-medium text-ink">
            {mappedCount} de {spaces.length} espacios mapeados
          </p>
          {!readOnly && (
            <Button size="sm" variant="outline" onClick={distribute} disabled={mappedCount === 0}>
              <LayoutGrid className="h-3.5 w-3.5" />
              Distribuir
            </Button>
          )}
        </div>

        <ul className="max-h-72 overflow-y-auto divide-y divide-border border border-border rounded-lg">
          {sorted.map((space) => {
            const otherCamera =
              space.cameraId && space.cameraId !== cameraId ? cameraNames[space.cameraId] : undefined
            return (
              <li
                key={space.id}
                className={cn('flex items-center gap-3 px-3 py-2 text-sm', selected === space.id && 'bg-primary/5')}
              >
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-primary"
                  checked={!!mapping[space.id]}
                  disabled={readOnly}
                  onChange={(event) => toggleSpace(space.id, event.target.checked)}
                  aria-label={`Monitorear espacio ${space.label}`}
                />
                <button
                  type="button"
                  className="flex-1 text-left"
                  onClick={() => mapping[space.id] && setSelected(space.id)}
                >
                  <span className="font-medium text-ink">Espacio {space.label}</span>
                  {otherCamera && (
                    <span className="block text-xs text-text-secondary">
                      {mapping[space.id]
                        ? `También lo ve ${otherCamera}: se combinan las dos lecturas`
                        : `Lo ve ${otherCamera}. Márquelo si esta cámara también lo ve`}
                    </span>
                  )}
                </button>
              </li>
            )
          })}
        </ul>

        {selectedRoi && selectedSpace && (
          <div className="p-3 rounded-lg bg-surface-muted border border-border">
            <p className="text-xs font-semibold text-ink mb-2">
              Región del espacio {selectedSpace.label} (% del fotograma)
            </p>
            <div className="grid grid-cols-4 gap-2">
              {(['x', 'y', 'w', 'h'] as const).map((field) => (
                <label key={field} className="text-xs text-text-secondary">
                  {field.toUpperCase()}
                  <input
                    type="number"
                    step="0.5"
                    disabled={readOnly}
                    value={Math.round(selectedRoi[field] * 1000) / 10}
                    onChange={(event) => updateField(selectedSpace.id, field, event.target.value)}
                    className="mt-1 w-full h-8 px-2 rounded border border-control-border bg-surface text-ink text-xs"
                  />
                </label>
              ))}
            </div>

            {showAngle && (
              <div className="mt-3">
                <label className="text-xs text-text-secondary" htmlFor="roi-angle">
                  Inclinación del cajón: {Math.round(selectedRoi.angle ?? 0)}°
                </label>
                <input
                  id="roi-angle"
                  type="range"
                  min={0}
                  max={179}
                  step={1}
                  disabled={readOnly}
                  value={selectedRoi.angle ?? 0}
                  onChange={(event) => updateAngle(selectedSpace.id, event.target.value)}
                  className="mt-1 w-full accent-primary"
                />
                <p className="text-xs text-text-secondary mt-1">
                  Gíralo hasta que coincida con las líneas pintadas. El detector compara este
                  ángulo con el del vehículo para avisar cuando queda torcido.
                </p>
              </div>
            )}
          </div>
        )}

        {!readOnly && (
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="flex-1"
              disabled={!dirty || saving}
              onClick={() => setMapping(initialMapping(cameraId, spaces))}
            >
              <RotateCcw className="h-4 w-4" />
              Deshacer
            </Button>
            <Button className="flex-1" disabled={!dirty} loading={saving} onClick={handleSave}>
              <Save className="h-4 w-4" />
              Guardar mapeo
            </Button>
          </div>
        )}
      </div>
    </div>
  )
}
