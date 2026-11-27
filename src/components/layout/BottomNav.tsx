import { Bell, Camera, LayoutDashboard, Map, Menu, User, type LucideIcon } from 'lucide-react'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useUnreadCount } from '../../hooks/useLiveData'
import { cn } from '../../utils/cn'

interface Destination {
  label: string
  path: string
  icon: LucideIcon
}

const ADMIN: Destination[] = [
  { label: 'Dashboard', path: '/dashboard', icon: LayoutDashboard },
  { label: 'Mapa', path: '/map', icon: Map },
  { label: 'Cámaras', path: '/cameras', icon: Camera },
  { label: 'Alertas', path: '/alerts', icon: Bell },
]

const DRIVER: Destination[] = [
  { label: 'Mapa', path: '/map', icon: Map },
  { label: 'Avisos', path: '/notifications', icon: Bell },
  { label: 'Perfil', path: '/profile', icon: User },
]

const itemBase =
  'flex flex-1 flex-col items-center justify-center gap-0.5 min-h-14 rounded-2xl px-1 text-[11px] font-medium transition-all duration-(--duration-base) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary'

/**
 * Barra inferior del celular: los 3 o 4 destinos más usados + «Menú», que abre el mismo menú
 * lateral de la web. Máximo cinco opciones a la vista (ley de Hick); el resto, dentro del menú.
 */
export function BottomNav({ onMenuClick }: { onMenuClick: () => void }) {
  const { user } = useAuth()
  const unread = useUnreadCount()
  if (!user) return null
  const items = user.role === 'conductor' ? DRIVER : ADMIN

  return (
    <nav
      aria-label="Navegación rápida"
      className="lg:hidden fixed bottom-0 inset-x-0 z-(--z-header) bg-surface rounded-t-3xl shadow-[0_-10px_20px_-12px_var(--neu-dark)] px-2 pt-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]"
    >
      <ul className="flex items-stretch gap-1">
        {items.map(({ label, path, icon: Icon }) => (
          <li key={path} className="flex flex-1">
            <NavLink
              to={path}
              className={({ isActive }) =>
                cn(itemBase, isActive ? 'text-primary neu-inset-sm font-semibold' : 'text-text-secondary hover:text-ink')
              }
            >
              <span className="relative">
                <Icon className="h-5 w-5" aria-hidden="true" />
                {path === '/notifications' && unread > 0 && (
                  <span className="absolute -top-1 -right-2 h-2.5 w-2.5 rounded-full bg-danger" aria-hidden="true" />
                )}
              </span>
              <span>{label}</span>
              {path === '/notifications' && unread > 0 && <span className="sr-only">, {unread} sin leer</span>}
            </NavLink>
          </li>
        ))}
        <li className="flex flex-1">
          <button type="button" onClick={onMenuClick} aria-label="Abrir menú" className={cn(itemBase, 'text-text-secondary hover:text-ink')}>
            <Menu className="h-5 w-5" aria-hidden="true" />
            <span>Menú</span>
          </button>
        </li>
      </ul>
    </nav>
  )
}
