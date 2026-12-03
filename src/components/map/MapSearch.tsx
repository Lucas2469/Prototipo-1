import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Landmark, Loader2, MapPin, Search, X } from 'lucide-react'
import { matchLanes, parseCoordinates, type Place } from '../../core/geocoding'
import { geocodingService } from '../../services/geocoding.service'
import { cn } from '../../utils/cn'

interface LaneLike {
  name: string
  address?: string
  latitude: number
  longitude: number
}

interface MapSearchProps {
  onSelect: (place: Place) => void
  /** Se llama al borrar la búsqueda con la X */
  onClear?: () => void
  /** Carriles registrados: también se pueden buscar por nombre (sin conexión) */
  lanes?: LaneLike[]
  placeholder?: string
  /** Texto del lugar ya elegido (se muestra en el campo) */
  value?: string
  className?: string
}

const MIN_CHARS = 3
const DEBOUNCE_MS = 450

/**
 * Buscador de lugares para un mapa: escribe una calle, un sitio o unas coordenadas
 * y elige un resultado. Navegable con teclado (↑ ↓ Enter Esc).
 */
export function MapSearch({ onSelect, onClear, lanes, placeholder = 'Buscar calle, lugar o coordenadas…', value, className }: MapSearchProps) {
  const listId = useId()
  const [text, setText] = useState(value ?? '')
  const [results, setResults] = useState<Place[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState(false)
  const [active, setActive] = useState(-1)
  const [searched, setSearched] = useState('')
  const rootRef = useRef<HTMLDivElement>(null)
  const skipNext = useRef(false)

  // El campo muestra el lugar elegido desde fuera (por ejemplo, tras mover el pin)
  useEffect(() => {
    if (value !== undefined && value !== text) {
      skipNext.current = true
      setText(value)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value])

  const local = useMemo(() => (lanes ? matchLanes(text, lanes) : []), [lanes, text])

  useEffect(() => {
    if (skipNext.current) {
      skipNext.current = false
      return
    }
    const query = text.trim()
    setError('')
    const coordinates = parseCoordinates(query)
    if (coordinates) {
      setResults([{ ...coordinates, label: `${coordinates.latitude.toFixed(5)}, ${coordinates.longitude.toFixed(5)}`, detail: 'Coordenadas', source: 'coords' }])
      setSearched(query)
      setLoading(false)
      return
    }
    if (query.length < MIN_CHARS) {
      setResults([])
      setSearched('')
      setLoading(false)
      return
    }
    const controller = new AbortController()
    setLoading(true)
    const timer = window.setTimeout(async () => {
      try {
        const places = await geocodingService.search(query, controller.signal)
        if (controller.signal.aborted) return
        setResults(places)
        setSearched(query)
      } catch (e) {
        if (controller.signal.aborted) return
        setResults([])
        setError(e instanceof Error ? e.message : 'No se pudo buscar.')
        setSearched(query)
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }, DEBOUNCE_MS)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [text])

  // Clic fuera: cierra la lista
  useEffect(() => {
    const close = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    return () => document.removeEventListener('mousedown', close)
  }, [])

  const options: Place[] = [...local, ...results.filter((r) => !local.some((l) => l.label === r.label))]

  const choose = (place: Place) => {
    skipNext.current = true
    setText(place.label)
    setOpen(false)
    setActive(-1)
    onSelect(place)
  }

  const onKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setOpen(true)
      setActive((i) => Math.min(options.length - 1, i + 1))
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (event.key === 'Enter') {
      event.preventDefault() // dentro de un formulario no debe enviarlo
      const pick = options[active >= 0 ? active : 0]
      if (pick) choose(pick)
    } else if (event.key === 'Escape') {
      if (open) {
        event.stopPropagation() // no cierra el modal que lo contiene
        setOpen(false)
      }
    }
  }

  const clear = () => {
    skipNext.current = true
    setText('')
    setResults([])
    setSearched('')
    setError('')
    onClear?.()
  }

  const showList = open && (options.length > 0 || error || (searched && !loading && text.trim().length >= MIN_CHARS))

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <div className="relative">
        <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-secondary" aria-hidden="true" />
        <input
          type="text"
          role="combobox"
          aria-expanded={!!showList}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          aria-label="Buscar un lugar en el mapa"
          autoComplete="off"
          value={text}
          placeholder={placeholder}
          onChange={(e) => {
            setText(e.target.value)
            setOpen(true)
            setActive(-1)
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          className="h-10 w-full rounded-xl border border-control-border bg-surface pl-9 pr-9 text-sm text-ink shadow-md placeholder:text-text-secondary focus-visible:border-primary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        />
        <div className="absolute right-2 top-1/2 -translate-y-1/2">
          {loading ? (
            <Loader2 className="h-4 w-4 animate-spin text-text-secondary" aria-label="Buscando" />
          ) : text ? (
            <button type="button" onClick={clear} aria-label="Borrar búsqueda" className="-mr-1 inline-flex h-8 w-8 items-center justify-center rounded-lg text-text-secondary hover:bg-ink/10 hover:text-ink">
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : null}
        </div>
      </div>

      {showList && (
        <ul
          id={listId}
          role="listbox"
          className="absolute left-0 right-0 top-full z-[1100] mt-1 max-h-64 overflow-y-auto rounded-xl border border-border bg-surface py-1 shadow-lg"
        >
          {options.map((place, index) => (
            <li
              key={`${place.source}-${place.latitude}-${place.longitude}-${index}`}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === active}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => choose(place)}
              onMouseEnter={() => setActive(index)}
              className={cn('flex cursor-pointer items-start gap-2 px-3 py-2 text-sm', index === active ? 'bg-surface-muted' : '')}
            >
              {place.source === 'lane' ? (
                <Landmark className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
              ) : (
                <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-text-secondary" aria-hidden="true" />
              )}
              <span className="min-w-0">
                <span className="block truncate font-medium text-ink">{place.label}</span>
                {place.detail && place.detail !== place.label && (
                  <span className="block truncate text-xs text-text-secondary">{place.detail}</span>
                )}
              </span>
            </li>
          ))}
          {error && <li className="px-3 py-2 text-sm text-danger">{error}</li>}
          {!error && options.length === 0 && (
            <li className="px-3 py-2 text-sm text-text-secondary">Sin resultados para «{searched}». Prueba con otra calle o con coordenadas.</li>
          )}
        </ul>
      )}
    </div>
  )
}
