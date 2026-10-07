import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { Camera, LayoutGrid, RotateCcw, Save, VideoOff } from 'lucide-react'
import { autoDistributeRois, clampRoi, normalizeAngle } from '../../core/vision'
import type { ParkingSpace, Roi } from '../../types'
import { cn } from '../../utils/cn'
import { Button } from '../ui/Button'

type Mapping = Record<string, Roi | null>

interface RoiEditorProps {
  cameraId: string
  spaces: ParkingSpace[]
  cameraNames: Record<string, string>
  onSave: (mapping: { spaceId: string; roi: Roi | null }[]) => Promise<void>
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
      space.roi && (!space.cameraId || space.cameraId === cameraId) ? { ...space.roi } : null,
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
  const videoRef = useRef<HTMLVideoElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const drag = useRef<{ id: string; mode: 'move' | 'resize'; startX: number; startY: number; roi: Roi } | null>(null)

  const [mapping, setMapping] = useState<Mapping>(() => initialMapping(cameraId, spaces))
  const [selected, setSelected] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const [showCamera, setShowCamera] = useState(false)
  const [cameraError, setCameraError] = useState('')

  const sorted = [...spaces].sort((a, b) => a.number - b.number)
  const mappedCount = Object.values(mapping).filter(Boolean).length
  const dirty = JSON.stringify(mapping) !== JSON.stringify(initialMapping(cameraId, spaces))

  // Firma de los espacios: cambia al cargar la lista o al guardar un mapeo,
  // pero no cuando solo cambia el estado (ocupado/disponible) de un espacio.
  const spacesSignature = spaces
    .map((space) => `${space.id}:${space.cameraId ?? ''}:${space.roi ? `${space.roi.x},${space.roi.y},${space.roi.w},${space.roi.h},${space.roi.angle ?? 0}` : ''}`)
    .join('|')

  useEffect(() => {
    setMapping(initialMapping(cameraId, spaces))
    setSelected(null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cameraId, spacesSignature])

  useEffect(() => {
    return () => {
      streamRef.current?.getTracks().forEach((track) => track.stop())
    }
  }, [])

  const toggleCamera = async () => {
    if (showCamera) {
      streamRef.current?.getTracks().forEach((track) => track.stop())
      streamRef.current = null
      setShowCamera(false)
      return
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true })
      streamRef.current = stream
      setShowCamera(true)
      setCameraError('')
      requestAnimationFrame(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream
          void videoRef.current.play()
        }
      })
    } catch (error) {
      setCameraError(
        error instanceof Error
          ? `No se pudo abrir la cámara de este dispositivo: ${error.message}`
          : 'No se pudo abrir la cámara de este dispositivo.',
      )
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
      // Solo se envían los espacios de esta cámara (o los libres). Si no,
      // guardar aquí borraría el mapeo que otra cámara ya tiene en el mismo
      // carril, porque esos espacios figuran como "sin región" en este editor.
      const own = Object.entries(mapping).filter(([spaceId, roi]) => {
        if (roi) return true
        const space = spaces.find((s) => s.id === spaceId)
        return !space?.cameraId || space.cameraId === cameraId
      })
      await onSave(own.map(([spaceId, roi]) => ({ spaceId, roi })))
    } finally {
      setSaving(false)
    }
  }

  const selectedRoi = selected ? mapping[selected] : null
  const selectedSpace = spaces.find((s) => s.id === selected)

  return (
    <div className="grid xl:grid-cols-3 gap-5">
      <div className="xl:col-span-2 space-y-3">
        <div className="relative rounded-lg overflow-hidden bg-black select-none touch-none">
          {showCamera && (
            <video
              ref={videoRef}
              muted
              playsInline
              className="absolute inset-0 w-full h-full object-cover"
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
            {!showCamera && (
              <g>
                <rect width={1600} height={900} fill="#2f3439" />
                {Array.from({ length: 12 }).map((_, i) => (
                  <rect key={i} x={i * 140 + 20} y={90} width={80} height={8} fill="#d1d5db" opacity={0.35} />
                ))}
                <rect x={0} y={820} width={1600} height={14} fill="#9ca3af" opacity={0.5} />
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
                    fill="#00aeef"
                    fillOpacity={active ? 0.35 : 0.18}
                    stroke={active ? '#ffffff' : '#00aeef'}
                    strokeWidth={active ? 6 : 4}
                    className={readOnly ? '' : 'cursor-move'}
                    onPointerDown={(event) => startDrag(event, space.id, 'move')}
                  />
                  <text
                    x={x + 12}
                    y={y + 38}
                    fill="#ffffff"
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
                      fill="#ffffff"
                      stroke="#00aeef"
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
          <Button size="sm" variant="outline" onClick={toggleCamera}>
            {showCamera ? <VideoOff className="h-3.5 w-3.5" /> : <Camera className="h-3.5 w-3.5" />}
            {showCamera ? 'Ocultar cámara' : 'Ver con la cámara de este equipo'}
          </Button>
          <p className="text-xs text-text-secondary flex-1 min-w-[220px]">
            Arrastra cada región sobre el espacio pintado; el cuadro blanco de la esquina ajusta su
            tamaño. El detector recorta exactamente estas regiones de cada fotograma.
          </p>
        </div>
        {cameraError && <p className="text-xs text-danger">{cameraError}</p>}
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
                  className="h-4 w-4 accent-[#00799f]"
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
                  {otherCamera && !mapping[space.id] && (
                    <span className="block text-xs text-text-secondary">Asignado a {otherCamera}</span>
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
                    className="mt-1 w-full h-8 px-2 rounded border border-border bg-surface text-ink text-xs"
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
                  className="mt-1 w-full accent-[#00799f]"
                />
                <p className="text-[11px] text-text-secondary mt-1">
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
