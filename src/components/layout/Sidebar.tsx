import { useEffect, useRef, useState } from 'react'
import { NavLink, useLocation, useNavigate } from 'react-router-dom'
import {
  Hand,
  AlertTriangle,
  BarChart3,
  Bell,
  BellRing,
  ChevronDown,
  Camera,
  Clock,
  DollarSign,
  FileText,
  Grid3x3,
  LayoutDashboard,
  LogOut,
  Map,
  ParkingCircle,
  Settings,
  TrendingUp,
  User,
  Users,
  X,
} from 'lucide-react'
import { NAV_ITEMS } from '../../config/navigation'
import { ROLE_LABELS } from '../../config/navigation'
import { useAuth } from '../../contexts/AuthContext'
import { useFocusTrap } from '../../hooks/useFocusTrap'
import { useMediaQuery } from '../../hooks/useMediaQuery'
import type { UserRole } from '../../types'
import { cn } from '../../utils/cn'
import { AppLogo } from './AppLogo'

const iconMap: Record<string, React.ElementType> = {
  LayoutDashboard,
  Hand,
  Map,
  Users,
  ParkingCircle,
  Grid3x3,
  DollarSign,
  Clock,
  Camera,
  BarChart3,
  AlertTriangle,
  Bell,
  FileText,
  TrendingUp,
  BellRing,
  User,
  Settings,
}

interface SidebarProps {
  open: boolean
  onClose: () => void
}

/**
 * Secciones que siempre se ven completas (son pocas). El resto se pliega: así el menú
 * muestra pocas opciones a la vez (ley de Hick) y la sección actual queda abierta.
 */
const ALWAYS_OPEN = new Set(['Principal', 'Usuario'])

export function Sidebar({ open, onClose }: SidebarProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const isDesktop = useMediaQuery('(min-width: 1024px)')
  const closeRef = useRef<HTMLButtonElement>(null)
  const asideRef = useRef<HTMLElement>(null)

  const filteredItems = user
    ? NAV_ITEMS.filter((item) => (item.roles as readonly UserRole[]).includes(user.role))
    : []
  const sections = [...new Set(filteredItems.map((item) => item.section))]

  const activeSection = filteredItems.find(
    (item) => location.pathname === item.path || location.pathname.startsWith(item.path + '/'),
  )?.section
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set(activeSection ? [activeSection] : []))

  // La sección de la pantalla actual siempre queda abierta
  useEffect(() => {
    if (activeSection) setExpanded((prev) => (prev.has(activeSection) ? prev : new Set(prev).add(activeSection)))
  }, [activeSection])

  const hidden = !isDesktop && !open

  // Menú móvil abierto = diálogo: foco en «Cerrar», Tab no sale del menú, Escape lo cierra
  // y el foco vuelve al botón «Menú». En escritorio el menú es parte de la página: sin trampa.
  const isDialog = !isDesktop && open
  useFocusTrap(asideRef, isDialog, onClose, closeRef)

  if (!user) return null

  const toggle = (section: string) =>
    setExpanded((prev) => {
      const next = new Set(prev)
      if (next.has(section)) next.delete(section)
      else next.add(section)
      return next
    })

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <>
      {open && !isDesktop && (
        <div className="fixed inset-0 bg-overlay backdrop-blur-sm z-(--z-overlay) animate-fade-in" onClick={onClose} aria-hidden="true" />
      )}

      <aside
        ref={asideRef}
        // "inert" saca el menú cerrado del orden de tabulación y del árbol de accesibilidad
        inert={hidden}
        role={isDialog ? 'dialog' : undefined}
        aria-modal={isDialog || undefined}
        aria-label={isDialog ? 'Menú' : undefined}
        className={cn(
          'fixed top-0 left-0 z-(--z-sidebar) h-full w-64 flex flex-col',
          // Vidrio oscuro: la luz del fondo se transparenta apenas
          'bg-dark/88 backdrop-blur-xl backdrop-saturate-150 border-r border-white/6',
          'transition-transform duration-(--duration-slow) ease-(--ease-standard)',
          'lg:translate-x-0 lg:sticky lg:top-0 lg:h-dvh lg:shrink-0 lg:z-auto',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <AppLogo size="sm" inverted to="/home" />
          <button
            ref={closeRef}
            onClick={onClose}
            className="lg:hidden text-white/70 hover:text-white h-10 w-10 inline-flex items-center justify-center rounded-lg"
            aria-label="Cerrar menú"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </button>
        </div>

        <nav aria-label="Navegación principal" className="flex-1 overflow-y-auto py-4 px-3">
          {sections.map((section) => {
            const collapsible = !ALWAYS_OPEN.has(section)
            const isOpen = !collapsible || expanded.has(section)
            const listId = `nav-${section.toLowerCase().normalize('NFD').replace(/[^a-z]/g, '')}`
            const items = filteredItems.filter((item) => item.section === section)
            return (
              <div key={section} className="mb-3">
                {collapsible ? (
                  <button
                    type="button"
                    onClick={() => toggle(section)}
                    aria-expanded={isOpen}
                    aria-controls={listId}
                    className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold uppercase tracking-wider text-white/70 hover:text-white hover:bg-white/10 transition-colors"
                  >
                    <span>
                      {section} <span className="font-normal normal-case tracking-normal">({items.length})</span>
                    </span>
                    <ChevronDown
                      className={cn('h-4 w-4 transition-transform duration-(--duration-base)', isOpen && 'rotate-180')}
                      aria-hidden="true"
                    />
                  </button>
                ) : (
                  <p className="px-3 mb-1.5 text-xs font-semibold uppercase tracking-wider text-white/70">{section}</p>
                )}
                <ul id={listId} hidden={!isOpen} className="space-y-0.5 mt-0.5">
                  {items.map((item) => {
                    const Icon = iconMap[item.icon] ?? Map
                    return (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          onClick={onClose}
                          className={({ isActive }) =>
                            cn(
                              'group/nav relative flex items-center gap-3 px-3 py-2.5 min-h-10 rounded-lg text-sm font-medium transition-[color,background-color,box-shadow,transform] duration-(--duration-base) ease-(--ease-standard)',
                              isActive
                                ? 'bg-primary text-on-primary shadow-[0_6px_20px_-6px_var(--color-primary-light)] before:absolute before:left-0 before:top-2 before:bottom-2 before:w-1 before:rounded-r-full before:bg-primary-bright'
                                : 'text-white/70 hover:text-white hover:bg-white/10 hover:translate-x-1',
                            )
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0 transition-transform duration-(--duration-base) group-hover/nav:scale-115" aria-hidden="true" />
                          <span className="truncate">{item.label}</span>
                        </NavLink>
                      </li>
                    )
                  })}
                </ul>
              </div>
            )
          })}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="flex items-center gap-3 mb-3 px-1">
            <div
              className="h-9 w-9 rounded-full bg-primary/20 flex items-center justify-center text-primary-bright font-semibold text-sm shrink-0"
              aria-hidden="true"
            >
              {user.displayName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{user.displayName}</p>
              <p className="text-xs text-white/70 truncate">{ROLE_LABELS[user.role]}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 w-full px-3 py-2.5 min-h-10 rounded-lg text-sm font-medium text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      </aside>
    </>
  )
}
