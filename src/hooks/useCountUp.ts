import { useEffect, useRef, useState } from 'react'

/**
 * Número que sube suavemente hasta su valor (da sensación de "en vivo").
 * Si la persona pidió reducir movimiento, muestra el valor final de inmediato.
 */
export function useCountUp(target: number, durationMs = 700): number {
  const [shown, setShown] = useState(target)
  const from = useRef(target)

  useEffect(() => {
    const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (reduce || from.current === target) {
      from.current = target
      setShown(target)
      return
    }
    const start = from.current
    const t0 = performance.now()
    let frame = 0
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / durationMs)
      const eased = 1 - Math.pow(1 - p, 3)
      setShown(Math.round(start + (target - start) * eased))
      if (p < 1) frame = requestAnimationFrame(tick)
      else from.current = target
    }
    frame = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(frame)
      from.current = target
    }
  }, [target, durationMs])

  return shown
}
