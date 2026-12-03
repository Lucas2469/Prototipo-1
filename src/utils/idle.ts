/**
 * Ejecuta `task` cuando la página terminó de cargar (evento load) y el navegador quedó libre
 * (requestIdleCallback; en Safari, que no lo tiene, un breve setTimeout). Devuelve una función para cancelar.
 */
export function whenLoadedAndIdle(task: () => void, timeoutMs = 2000): () => void {
  let cancelled = false
  let idleId: number | undefined
  let timerId: ReturnType<typeof setTimeout> | undefined

  const schedule = () => {
    if (cancelled) return
    if ('requestIdleCallback' in window) {
      idleId = window.requestIdleCallback(() => !cancelled && task(), { timeout: timeoutMs })
    } else {
      timerId = setTimeout(() => !cancelled && task(), 300)
    }
  }

  if (document.readyState === 'complete') schedule()
  else window.addEventListener('load', schedule, { once: true })

  return () => {
    cancelled = true
    window.removeEventListener('load', schedule)
    if (idleId !== undefined) window.cancelIdleCallback(idleId)
    if (timerId !== undefined) clearTimeout(timerId)
  }
}
