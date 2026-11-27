import {
  createContext,
  useCallback,
  useContext,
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

const variantStyles: Record<ToastVariant, { bg: string; icon: typeof Info }> = {
  success: { bg: 'border-primary/30 bg-surface', icon: CheckCircle },
  error: { bg: 'border-danger/30 bg-surface', icon: AlertCircle },
  info: { bg: 'border-border bg-surface', icon: Info },
}

const iconColors: Record<ToastVariant, string> = {
  success: 'text-primary',
  error: 'text-danger',
  info: 'text-text-secondary',
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([])

  const toast = useCallback((message: string, variant: ToastVariant = 'info') => {
    const id = crypto.randomUUID()
    setToasts((prev) => [...prev, { id, message, variant }])
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id))
    }, 4000)
  }, [])

  const dismiss = (id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id))
  }

  return (
    <ToastContext.Provider value={{ toast }}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-(--z-toast) flex flex-col gap-2 max-w-sm w-full pointer-events-none"
        aria-live="polite"
      >
        {toasts.map((t) => {
          const styles = variantStyles[t.variant]
          const Icon = styles.icon
          return (
            <div
              key={t.id}
              className={cn(
                'pointer-events-auto flex items-center gap-3 p-4 rounded-xl border shadow-lg animate-fade-in',
                styles.bg,
              )}
              role="status"
            >
              <Icon className={cn('h-5 w-5 shrink-0', iconColors[t.variant])} />
              <p className="text-sm text-ink flex-1">{t.message}</p>
              <button
                onClick={() => dismiss(t.id)}
                className="p-1 rounded hover:bg-surface-muted text-text-secondary shrink-0"
                aria-label="Cerrar"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          )
        })}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be used within ToastProvider')
  return ctx
}
