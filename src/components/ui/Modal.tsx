import { useEffect, useId, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { cn } from '../../utils/cn'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { IconButton } from './IconButton'
import { Button } from './Button'

interface ModalProps {
  open: boolean
  onClose: () => void
  title: string
  description?: string
  children: ReactNode
  size?: 'sm' | 'md' | 'lg'
}

const sizeClasses = {
  sm: 'max-w-md',
  md: 'max-w-lg',
  lg: 'max-w-2xl',
}

export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  size = 'md',
}: ModalProps) {
  const titleId = useId()
  const descId = useId()
  const dialogRef = useRef<HTMLDivElement>(null)

  // Accesibilidad del diálogo: Escape cierra, el foco queda atrapado dentro,
  // y al cerrar vuelve al elemento que lo abrió.
  useFocusTrap(dialogRef, open, onClose)

  // Sin desplazamiento de la página detrás del diálogo
  useEffect(() => {
    if (!open) return
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = ''
    }
  }, [open])

  if (!open) return null

  // Portal a <body>: así ningún ancestro con transform/overflow recorta el diálogo
  return createPortal(
    <div className="fixed inset-0 z-(--z-modal) flex items-center justify-center p-4">
      <div
        className="absolute inset-0 bg-overlay backdrop-blur-md animate-fade-in"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cn(
          'relative w-full outline-none glass-strong rounded-2xl dialog-enter max-h-[calc(100dvh-2rem)] flex flex-col',
          sizeClasses[size],
        )}
      >
        <div className="flex items-start justify-between p-5 border-b border-border shrink-0">
          <div>
            <h2 id={titleId} className="text-lg font-semibold text-ink">
              {title}
            </h2>
            {description && (
              <p id={descId} className="text-sm text-text-secondary mt-0.5">{description}</p>
            )}
          </div>
          <IconButton label="Cerrar" onClick={onClose} data-modal-close="">
            <X className="h-5 w-5" aria-hidden="true" />
          </IconButton>
        </div>
        <div className="p-5 overflow-y-auto overscroll-contain">{children}</div>
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({
  open,
  onClose,
  onConfirm,
  title,
  message,
  confirmLabel = 'Confirmar',
  cancelLabel = 'Cancelar',
  variant = 'danger',
  loading = false,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  title: string
  message: string
  confirmLabel?: string
  cancelLabel?: string
  variant?: 'danger' | 'primary'
  loading?: boolean
}) {
  return (
    <Modal open={open} onClose={onClose} title={title} size="sm">
      <p className="text-sm text-text-secondary mb-6">{message}</p>
      {/* Cancelar a la izquierda y la acción a la derecha; en el celular, la acción queda arriba
          (más cerca del pulgar) y ambos ocupan todo el ancho */}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end sm:gap-3">
        <Button variant="ghost" onClick={onClose} disabled={loading} className="w-full sm:w-auto">
          {cancelLabel}
        </Button>
        <Button variant={variant} onClick={onConfirm} loading={loading} className="w-full sm:w-auto">
          {confirmLabel}
        </Button>
      </div>
    </Modal>
  )
}
