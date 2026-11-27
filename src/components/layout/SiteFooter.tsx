import { Link } from 'react-router-dom'
import { APP_NAME, PROJECT_INFO } from '../../config/app'
import { cn } from '../../utils/cn'

const LINKS = [
  { label: 'Características', href: '/#caracteristicas', internal: false },
  { label: 'Iniciar sesión', href: '/login', internal: true },
  { label: 'Crear cuenta', href: '/register', internal: true },
  { label: 'Privacidad', href: '/privacidad', internal: true },
  { label: 'Términos', href: '/terminos', internal: true },
] as const

/** Pie de página público: pocos enlaces (ley de Hick), todos con destino real. */
export function SiteFooter({ className }: { className?: string }) {
  const linkClass =
    'rounded text-white/80 underline-offset-4 hover:text-white hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-bright'
  return (
    <footer className={cn('border-t border-white/10 py-8 px-6 text-sm text-white/70', className)}>
      <div className="max-w-6xl mx-auto flex flex-col items-center gap-4 text-center sm:flex-row sm:justify-between sm:text-left">
        <p>
          {APP_NAME} · Proyecto de grado · {PROJECT_INFO.university} · {PROJECT_INFO.place}
        </p>
        <nav aria-label="Pie de página">
          <ul className="flex flex-wrap justify-center gap-x-5 gap-y-2">
            {LINKS.map((link) => (
              <li key={link.href}>
                {link.internal ? (
                  <Link to={link.href} className={linkClass}>
                    {link.label}
                  </Link>
                ) : (
                  <a href={link.href} className={linkClass}>
                    {link.label}
                  </a>
                )}
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </footer>
  )
}
