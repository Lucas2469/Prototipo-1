import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { CheckCircle, AlertCircle, Info, X } from 'lucide-react'
import { cn } from '../utils/cn'

type ToastVariant = 'success' | 'error' | 'info'

interface Toast {
  id: string
  message: string
  variant: ToastVariant
}

interface ToastContextValue {
  toast: (message: string, variant?: ToastVariant) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

/** Un error necesita más tiempo de lectura que una confirmación (WCAG 2.2.1) */
const DURATION: Record<ToastVariant, number> = { success: 4000, info: 5000, error: 8000 }
/** Más de tres avisos a la vez dejan de leerse: se descartan los más antiguos */
const MAX_VISIBLE = 3

// El color nunca va solo: cada aviso lleva icono y, para lectores de pantalla, su tipo en texto
const styles: Record<ToastVariant, { icon: typeof Info; color: string; bar: string; label: string }> = {
  success: { icon: CheckCircle, color: 'text-success', bar: 'bg-success', label: 'Listo' },
  error: { icon: AlertCircle, color: 'text-danger', bar: 'bg-danger', label: 'Error' },
  info: { icon: Info, color: 'text-info', bar: 'bg-info', label: 'Aviso' },
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  const { icon: Icon, color, bar, label } = styles[toast.variant]
  const [paused, setPaused] = useState(false)
  const remaining = useRef(DURATION[toast.variant])
  const startedAt = useRef(0)

  // El tiempo se detiene mientras el puntero o el foco están sobre el aviso
  useEffect(() => {
    if (paused) return
    startedAt.current = Date.now()
    const timer = setTimeout(() => onDismiss(toast.id), remaining.current)
    return () => {
      clearTimeout(timer)
      remaining.current -= Date.now() - startedAt.current
    }
  }, [paused, toast.id, onDismiss])

  return (
    <div
      className="toast-drop pointer-events-auto relative flex items-start gap-3 overflow-hidden rounded-xl glass-strong py-3 pl-4 pr-2"
      onPointerEnter={() => setPaused(true)}
      onPointerLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <span className={cn('absolute inset-y-0 left-0 w-1', bar)} aria-hidden="true" />
      <Icon className={cn('mt-0.5 h-5 w-5 shrink-0', color)} aria-hidden="true" />
      <p className="flex-1 py-0.5 text-sm text-ink">
        <span className="sr-only">{label}: </span>
        {toast.message}
      </p>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-text-secondary transition-colors hover:bg-ink/10 hover:text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        aria-label="Cerrar aviso"
      >
        <X className="h-4 w-4" aria-hidden="true" />
      </button>
    </div>
  )
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const toast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = crypto.randomUUID()
    setToasts((prev) => [...prev, { id, message, variant }].slice(-MAX_VISIBLE))
  }, [])

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }, [])

  // Valor estable: un aviso nuevo no re-renderiza las pantallas que solo llaman a toast()
  const value = useMemo(() => ({ toast }), [toast])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {/* Arriba, justo debajo de la barra superior: así no tapa la barra inferior del celular ni el
          aviso de almacenamiento, y aparece cerca de donde la vista suele estar */}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-3 top-[4.5rem] z-(--z-toast) flex flex-col gap-2 sm:inset-x-auto sm:right-4 sm:w-full sm:max-w-sm"
      >
        {toasts.map((t) => (
          <ToastItem key={t.id} toast={t} onDismiss={dismiss} />
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
