import { NavLink, useNavigate } from 'react-router-dom'
import {
  Hand,
  AlertTriangle,
  BarChart3,
  Bell,
  BellRing,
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

export function Sidebar({ open, onClose }: SidebarProps) {
  const { user, logout } = useAuth()
  const navigate = useNavigate()

  if (!user) return null

  const filteredItems = NAV_ITEMS.filter((item) =>
    (item.roles as readonly UserRole[]).includes(user.role),
  )

  const sections = [...new Set(filteredItems.map((item) => item.section))]

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-dark/50 z-40 lg:hidden"
          onClick={onClose}
          aria-hidden="true"
        />
      )}

      <aside
        className={cn(
          'fixed top-0 left-0 z-50 h-full w-64 bg-dark flex flex-col',
          'transition-transform duration-300 ease-in-out',
          'lg:translate-x-0 lg:static lg:z-auto',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex items-center justify-between p-4 border-b border-white/10">
          <AppLogo size="sm" inverted />
          <button
            onClick={onClose}
            className="lg:hidden text-white/60 hover:text-white p-1"
            aria-label="Cerrar menú"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto py-4 px-3">
          {sections.map((section) => (
            <div key={section} className="mb-4">
              <p className="px-3 mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-white/70">
                {section}
              </p>
              <ul className="space-y-0.5">
                {filteredItems
                  .filter((item) => item.section === section)
                  .map((item) => {
                    const Icon = iconMap[item.icon] ?? Map
                    return (
                      <li key={item.path}>
                        <NavLink
                          to={item.path}
                          onClick={onClose}
                          className={({ isActive }) =>
                            cn(
                              'flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-200',
                              isActive
                                ? 'bg-primary text-white shadow-sm'
                                : 'text-white/70 hover:text-white hover:bg-white/10',
                            )
                          }
                        >
                          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                          <span className="truncate">{item.label}</span>
                        </NavLink>
                      </li>
                    )
                  })}
              </ul>
            </div>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="flex items-center gap-3 mb-3 px-1">
            <div className="h-9 w-9 rounded-full bg-primary/20 flex items-center justify-center text-primary-bright font-semibold text-sm shrink-0">
              {user.displayName.charAt(0).toUpperCase()}
            </div>
            <div className="min-w-0">
              <p className="text-sm font-medium text-white truncate">{user.displayName}</p>
              <p className="text-xs text-white/70 truncate">{ROLE_LABELS[user.role]}</p>
            </div>
          </div>
          <button
            onClick={handleLogout}
            className="flex items-center gap-3 w-full px-3 py-2.5 rounded-lg text-sm font-medium text-white/70 hover:text-white hover:bg-white/10 transition-colors"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            Cerrar sesión
          </button>
        </div>
      </aside>
    </>
  )
}
