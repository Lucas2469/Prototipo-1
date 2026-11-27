import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../utils/cn'

export interface DropdownItem {
  label: string
  onClick: () => void
  variant?: 'default' | 'danger'
  disabled?: boolean
  icon?: React.ReactNode
  /** Texto de ayuda (por ejemplo, por qué la opción está deshabilitada) */
  hint?: string
  /** Dibuja una línea separadora encima de la opción */
  separatorBefore?: boolean
}

interface DropdownProps {
  trigger: React.ReactNode
  items: DropdownItem[]
  align?: 'left' | 'right'
}

const GAP = 4
const MARGIN = 8

/**
 * Menú desplegable. Se dibuja en un portal con posición fija para que no lo recorten
 * contenedores con overflow (tablas, tarjetas con scroll) y se abre hacia arriba si no
 * hay espacio debajo.
 */
export function Dropdown({ trigger, items, align = 'right' }: DropdownProps) {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef<HTMLDivElement>(null)
  const menuRef = useRef<HTMLDivElement>(null)

  const close = useCallback(() => setOpen(false), [])

  // Coloca el menú junto al botón (antes de pintar, sin parpadeo)
  useLayoutEffect(() => {
    if (!open || !wrapRef.current || !menuRef.current) return
    const trig = wrapRef.current.getBoundingClientRect()
    const menu = menuRef.current.getBoundingClientRect()
    const spaceBelow = window.innerHeight - trig.bottom - MARGIN
    const spaceAbove = trig.top - MARGIN
    const openUp = menu.height + GAP > spaceBelow && spaceAbove > spaceBelow
    let top = openUp ? trig.top - menu.height - GAP : trig.bottom + GAP
    let left = align === 'right' ? trig.right - menu.width : trig.left
    left = Math.max(MARGIN, Math.min(left, window.innerWidth - menu.width - MARGIN))
    top = Math.max(MARGIN, Math.min(top, window.innerHeight - menu.height - MARGIN))
    menuRef.current.style.top = `${top}px`
    menuRef.current.style.left = `${left}px`
    menuRef.current.focus({ preventScroll: true })
  }, [open, align, items.length])

  useEffect(() => {
    if (!open) return
    const onMouseDown = (e: MouseEvent) => {
      const target = e.target as Node
      if (wrapRef.current?.contains(target) || menuRef.current?.contains(target)) return
      close()
    }
    // Cierra al desplazar la página solo si el botón realmente se movió
    // (el propio navegador puede disparar un scroll al abrir/enfocar el menú).
    const startTop = wrapRef.current?.getBoundingClientRect().top ?? 0
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return
      const top = wrapRef.current?.getBoundingClientRect().top ?? startTop
      if (Math.abs(top - startTop) > 1) close()
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close()
    }
    document.addEventListener('mousedown', onMouseDown)
    document.addEventListener('keydown', onKey)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', close)
    return () => {
      document.removeEventListener('mousedown', onMouseDown)
      document.removeEventListener('keydown', onKey)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', close)
    }
  }, [open, close])

  // Flechas arriba/abajo para recorrer las opciones
  const onMenuKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return
    e.preventDefault()
    const buttons = Array.from(
      menuRef.current?.querySelectorAll<HTMLButtonElement>('button:not([disabled])') ?? [],
    )
    if (buttons.length === 0) return
    const index = buttons.indexOf(document.activeElement as HTMLButtonElement)
    const next = e.key === 'ArrowDown' ? index + 1 : index - 1
    buttons[(next + buttons.length) % buttons.length].focus()
  }

  return (
    <div ref={wrapRef} className="relative inline-block">
      <div onClick={() => setOpen((v) => !v)}>{trigger}</div>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            role="menu"
            tabIndex={-1}
            onKeyDown={onMenuKeyDown}
            style={{ position: 'fixed', top: 0, left: 0 }}
            className="z-(--z-menu) min-w-[220px] max-w-[300px] py-1 bg-surface rounded-xl neu-raised-sm animate-fade-in outline-none"
          >
            {items.map((item) => (
              <div key={item.label}>
                {item.separatorBefore && <div className="my-1 border-t border-border" role="separator" />}
                <button
                  type="button"
                  role="menuitem"
                  disabled={item.disabled}
                  title={item.hint}
                  onClick={() => {
                    item.onClick()
                    close()
                  }}
                  className={cn(
                    'w-full px-3 py-2 text-left text-sm transition-colors flex items-center gap-2.5 focus:outline-none',
                    item.variant === 'danger'
                      ? 'text-danger hover:bg-danger/5 focus:bg-danger/5'
                      : 'text-ink hover:bg-surface-muted focus:bg-surface-muted',
                    item.disabled && 'opacity-50 cursor-not-allowed',
                  )}
                >
                  {item.icon && (
                    <span className="shrink-0 [&>svg]:h-4 [&>svg]:w-4" aria-hidden="true">
                      {item.icon}
                    </span>
                  )}
                  <span>{item.label}</span>
                </button>
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  )
}
