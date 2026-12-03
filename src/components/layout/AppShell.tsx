import { Suspense, useEffect, useRef, useState } from 'react'
import { Outlet, Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '../../contexts/AuthContext'
import { useUnreadCount } from '../../hooks/useLiveData'
import { NAV_ITEMS } from '../../config/navigation'
import { PageSkeleton } from '../ui/Skeleton'
import { AppLoader } from '../brand/AppLoader'
import { BottomNav } from './BottomNav'
import { Header } from './Header'
import { Sidebar } from './Sidebar'
import { LegalConsentGate } from '../legal/LegalConsentGate'

const APP_NAME = 'Estacionamiento Inteligente'

/** Nombre legible de la pantalla actual (para el título de la pestaña y el aviso a lectores de pantalla) */
function titleFor(pathname: string): string {
  const exact = NAV_ITEMS.find((item) => item.path === pathname)
  if (exact) return exact.label
  const parent = [...NAV_ITEMS].sort((a, b) => b.path.length - a.path.length).find((item) => pathname.startsWith(item.path + '/'))
  return parent?.label ?? 'Inicio'
}

export function AppShell() {
  const { user, loading } = useAuth()
  const [sidebarOpen, setSidebarOpen] = useState(false)
  const location = useLocation()
  const mainRef = useRef<HTMLElement>(null)
  const firstRender = useRef(true)
  const [announcement, setAnnouncement] = useState('')
  // Una sola suscripción a las notificaciones para la barra superior y la inferior
  const unreadCount = useUnreadCount()

  // Al cambiar de pantalla: actualiza el título, anuncia el cambio y lleva el foco al contenido
  useEffect(() => {
    const title = titleFor(location.pathname)
    document.title = `${title} · ${APP_NAME}`
    if (firstRender.current) {
      firstRender.current = false
      return
    }
    setAnnouncement(`Pantalla: ${title}`)
    mainRef.current?.focus({ preventScroll: true })
    window.scrollTo?.({ top: 0 })
  }, [location.pathname])

  if (loading) {
    return (
      <AppLoader fullScreen message="Iniciando sesión…" />
    )
  }

  if (!user) {
    const next = location.pathname + location.search
    return <Navigate to={next && next !== '/' ? `/login?next=${encodeURIComponent(next)}` : '/login'} replace />
  }

  return (
    <div className="min-h-dvh flex">
      {/* Fondo de luces en movimiento detrás de las tarjetas de vidrio */}
      <div className="aurora" aria-hidden="true">
        <span />
      </div>
      <LegalConsentGate />
      <a href="#contenido-principal" className="skip-link">
        Saltar al contenido
      </a>
      <Sidebar open={sidebarOpen} onClose={() => setSidebarOpen(false)} />
      <div className="flex-1 flex flex-col min-w-0">
        <Header unreadCount={unreadCount} />
        <main
          id="contenido-principal"
          ref={mainRef}
          tabIndex={-1}
          aria-label={titleFor(location.pathname)}
          className="flex-1 p-4 pb-28 lg:p-6 lg:pb-6 overflow-auto"
        >
          <div key={location.pathname} className="page-enter">
            <Suspense fallback={<PageSkeleton />}>
              <Outlet />
            </Suspense>
          </div>
        </main>
      </div>
      <BottomNav unreadCount={unreadCount} onMenuClick={() => setSidebarOpen(true)} />
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </div>
  )
}
