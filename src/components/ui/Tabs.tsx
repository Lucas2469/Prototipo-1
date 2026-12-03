import { useRef } from 'react'
import { cn } from '../../utils/cn'

export interface TabItem {
  id: string
  label: string
  count?: number
}

interface TabsProps {
  tabs: TabItem[]
  activeTab: string
  onChange: (id: string) => void
  className?: string
  /** Si se indica, cada pestaña recibe id=`${idPrefix}-tab-<id>` y aria-controls=`${idPrefix}-panel-<id>` */
  idPrefix?: string
  label?: string
}

export function Tabs({ tabs, activeTab, onChange, className, idPrefix, label }: TabsProps) {
  const refs = useRef<Record<string, HTMLButtonElement | null>>({})

  // Teclado (patrón WAI-ARIA): flechas, Inicio y Fin mueven entre pestañas
  const onKeyDown = (event: React.KeyboardEvent, index: number) => {
    const last = tabs.length - 1
    const next =
      event.key === 'ArrowRight' ? (index === last ? 0 : index + 1)
      : event.key === 'ArrowLeft' ? (index === 0 ? last : index - 1)
      : event.key === 'Home' ? 0
      : event.key === 'End' ? last
      : -1
    if (next < 0) return
    event.preventDefault()
    const id = tabs[next].id
    onChange(id)
    refs.current[id]?.focus()
  }

  return (
    <div
      className={cn('flex gap-1 p-1.5 bg-surface-muted rounded-xl neu-inset-sm overflow-x-auto', className)}
      role="tablist"
      aria-label={label}
    >
      {tabs.map((tab, index) => (
        <button
          key={tab.id}
          ref={(el) => {
            refs.current[tab.id] = el
          }}
          role="tab"
          id={idPrefix ? `${idPrefix}-tab-${tab.id}` : undefined}
          aria-controls={idPrefix ? `${idPrefix}-panel-${tab.id}` : undefined}
          aria-selected={activeTab === tab.id}
          tabIndex={activeTab === tab.id ? 0 : -1}
          onClick={() => onChange(tab.id)}
          onKeyDown={(event) => onKeyDown(event, index)}
          className={cn(
            'flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-200',
            activeTab === tab.id
              ? 'bg-surface text-ink neu-raised-xs'
              : 'text-text-secondary hover:text-ink',
          )}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span
              className={cn(
                'text-xs px-1.5 py-0.5 rounded-full',
                activeTab === tab.id ? 'bg-primary/10 text-primary' : 'bg-surface-muted text-text-secondary',
              )}
            >
              {tab.count}
            </span>
          )}
        </button>
      ))}
    </div>
  )
}
