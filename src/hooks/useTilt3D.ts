import { useCallback, useRef, type PointerEvent } from 'react'
import { useMediaQuery } from './useMediaQuery'

/**
 * Inclinación 3D que sigue al puntero (ver `.tilt-3d` en index.css).
 *
 * Solo se activa con un puntero preciso que puede "pasar por encima" (mouse o lápiz) y sin la
 * preferencia «reducir movimiento». En táctil no hace nada: allí el gesto es desplazar la página.
 * Escribe variables CSS en el elemento, sin re-renderizar React.
 */
export function useTilt3D<T extends HTMLElement>({ max = 7, lift = -3 }: { max?: number; lift?: number } = {}) {
  const enabled = useMediaQuery('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)')
  const frame = useRef(0)

  const onPointerMove = useCallback(
    (e: PointerEvent<T>) => {
      if (!enabled || e.pointerType === 'touch') return
      const el = e.currentTarget
      const { clientX, clientY } = e
      cancelAnimationFrame(frame.current)
      frame.current = requestAnimationFrame(() => {
        const r = el.getBoundingClientRect()
        if (r.width === 0 || r.height === 0) return
        const x = (clientX - r.left) / r.width // 0..1
        const y = (clientY - r.top) / r.height
        el.style.setProperty('--tilt-ry', `${((x - 0.5) * 2 * max).toFixed(2)}deg`)
        el.style.setProperty('--tilt-rx', `${((0.5 - y) * 2 * max).toFixed(2)}deg`)
        el.style.setProperty('--tilt-gx', `${(x * 100).toFixed(1)}%`)
        el.style.setProperty('--tilt-gy', `${(y * 100).toFixed(1)}%`)
        el.style.setProperty('--tilt-lift', `${lift}px`)
        el.dataset.tilting = ''
      })
    },
    [enabled, max, lift],
  )

  const onPointerLeave = useCallback((e: PointerEvent<T>) => {
    cancelAnimationFrame(frame.current)
    const el = e.currentTarget
    for (const v of ['--tilt-rx', '--tilt-ry', '--tilt-lift']) el.style.removeProperty(v)
    delete el.dataset.tilting
  }, [])

  return { enabled, handlers: enabled ? { onPointerMove, onPointerLeave } : {} }
}
