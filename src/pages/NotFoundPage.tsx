import { ArrowLeft, Home } from 'lucide-react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BrandMark } from '../components/brand/BrandMark'
import { AppLogo } from '../components/layout/AppLogo'
import { Button, ButtonLink } from '../components/ui/Button'
import { useAuth } from '../contexts/AuthContext'
import { useDocumentTitle } from '../hooks/useDocumentTitle'

/** Página 404: la dirección no existe. Dos salidas claras: volver o ir al inicio. */
export function NotFoundPage() {
  useDocumentTitle('Página no encontrada')
  const { user } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  return (
    <div className="min-h-dvh bg-surface-muted flex flex-col">
      <header className="p-4 lg:p-6">
        <AppLogo size="md" showText to={user ? '/home' : '/'} />
      </header>

      <main id="contenido-principal" className="flex-1 flex items-center justify-center px-4 pb-16">
        <section
          aria-labelledby="titulo-404"
          className="w-full max-w-xl rounded-3xl bg-surface neu-raised p-8 sm:p-10 text-center animate-fade-in"
        >
          <div className="text-primary mx-auto w-full max-w-sm" aria-hidden="true">
            <BrandMark spinning />
          </div>
          <p className="mt-6 text-sm font-semibold tracking-widest text-text-secondary">ERROR 404</p>
          <h1 id="titulo-404" className="mt-1 text-3xl font-bold text-ink">
            Te desviaste del carril
          </h1>
          <p className="mt-3 text-text-secondary">
            No encontramos la página <code className="rounded bg-surface-muted px-1.5 py-0.5 text-ink break-all">{location.pathname}</code>.
            Puede que el enlace esté mal escrito o que la página ya no exista.
          </p>
          <div className="mt-8 flex flex-wrap justify-center gap-3">
            <ButtonLink to={user ? '/home' : '/'} size="lg">
              <Home className="h-5 w-5" aria-hidden="true" /> Ir al inicio
            </ButtonLink>
            <Button variant="outline" size="lg" onClick={() => navigate(-1)}>
              <ArrowLeft className="h-5 w-5" aria-hidden="true" /> Volver
            </Button>
          </div>
        </section>
      </main>
    </div>
  )
}
