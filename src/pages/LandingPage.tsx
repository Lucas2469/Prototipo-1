import { APP_NAME, APP_TAGLINE, APP_DESCRIPTION } from '../config/app'
import { AppLogo } from '../components/layout/AppLogo'
import { SiteFooter } from '../components/layout/SiteFooter'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { useSessionPreload } from '../contexts/AuthContext'
import { ButtonLink } from '../components/ui/Button'
import { PALETTE } from '../config/palette'
import { ParkingScene3D } from '../components/brand/ParkingScene3D'

/** Es una secuencia real (de la cámara al conductor): por eso va numerada */
const steps = [
  {
    title: 'La cámara mira el carril',
    description: 'Una cámara en el poste graba los cajones y un modelo YOLO reconoce cada vehículo.',
  },
  {
    title: 'El sistema decide cajón por cajón',
    description: 'Cada cajón queda libre, ocupado o sin información si algo lo tapa, y el cambio se publica en cuanto ocurre.',
  },
  {
    title: 'Ves el mapa antes de salir',
    description: 'Abres el mapa, eliges un carril con espacios libres y trazas la ruta desde donde estés.',
  },
]

/** El formulario de acceso, descargado en segundo plano junto con Firebase */
const preloadLoginPage = () => void import('./LoginPage')

export function LandingPage() {
  useDocumentTitle('Inicio')
  useSessionPreload(preloadLoginPage)
  return (
    <div className="min-h-dvh bg-dark text-white">
      <header className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-danger/5" />
        {/* Luces difusas detrás del vidrio */}
        <div className="glow-orb h-96 w-96 -left-24 top-10 bg-primary-light" aria-hidden="true" />
        <div className="glow-orb h-80 w-80 right-0 top-40 bg-info/70 [animation-delay:-6s]" aria-hidden="true" />
        <div className="absolute inset-0 opacity-5">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `radial-gradient(circle at 25% 25%, ${PALETTE.brand} 1px, transparent 1px),
                                radial-gradient(circle at 75% 75%, ${PALETTE.brand} 1px, transparent 1px)`,
              backgroundSize: '40px 40px',
            }}
          />
        </div>

        <nav aria-label="Acceso" className="relative mx-3 mt-3 flex max-w-6xl items-center justify-between rounded-2xl glass-dark px-4 py-2.5 sm:mx-6 xl:mx-auto">
          <AppLogo size="md" inverted />
          <ButtonLink to="/login" variant="ghost" className="text-white hover:bg-white/10">
            Iniciar sesión
          </ButtonLink>
        </nav>

        <div className="relative max-w-6xl mx-auto px-6 py-14 sm:py-20 lg:py-24 grid lg:grid-cols-2 gap-10 lg:gap-12 items-center">
          <div className="max-w-2xl animate-fade-in">
            <p className="text-primary-bright text-sm font-medium mb-4">Cercado de Cochabamba</p>
            <h1 className="text-4xl sm:text-5xl lg:text-6xl font-bold leading-tight mb-4 text-balance">
              {APP_NAME}
            </h1>
            <p className="text-xl lg:text-2xl text-primary-bright font-medium mb-4">
              {APP_TAGLINE}
            </p>
            <p className="text-white/70 text-lg leading-relaxed mb-8">
              {APP_DESCRIPTION}
            </p>
            <div className="flex flex-wrap gap-3">
              <ButtonLink to="/login" size="lg">
                Ver dónde estacionar
              </ButtonLink>
              <ButtonLink
                to="/register"
                size="lg"
                variant="outline"
                className="border-white/30 bg-transparent text-white hover:border-primary-bright hover:text-primary-bright"
              >
                Crear cuenta
              </ButtonLink>
            </div>
          </div>
          <ParkingScene3D className="max-w-xl mx-auto lg:max-w-none" />
        </div>
      </header>

      <main>
      <section id="como-funciona" className="relative overflow-hidden py-20 px-6 bg-dark-secondary scroll-mt-4" aria-labelledby="steps-title">
        <div className="glow-orb h-72 w-72 left-1/3 -top-20 bg-primary-light/60" aria-hidden="true" />
        <div className="relative max-w-6xl mx-auto">
          <h2 id="steps-title" className="text-2xl lg:text-3xl font-bold mb-12 max-w-2xl text-balance">
            Cómo sabe el sistema qué cajón está libre
          </h2>
          <ol className="grid gap-6 md:grid-cols-3">
            {steps.map((step, i) => (
              <li key={step.title} className="p-6 rounded-2xl glass-dark">
                <span className="block text-4xl font-bold text-primary-bright tabular-nums mb-4" aria-hidden="true">
                  {i + 1}
                </span>
                <h3 className="font-semibold mb-2">{step.title}</h3>
                <p className="text-sm text-white/70 leading-relaxed">{step.description}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      <section className="py-16 px-6" aria-labelledby="cta-title">
        <div className="max-w-2xl mx-auto text-center">
          <h2 id="cta-title" className="text-2xl font-bold mb-4 text-balance">¿Vas a estacionar en el centro?</h2>
          <p className="text-white/70 mb-8">
            Crea tu cuenta de conductor para ver la disponibilidad en tiempo real y seguir tus carriles de siempre.
          </p>
          <div className="flex flex-wrap justify-center gap-3">
            <ButtonLink to="/register" size="lg">
              Crear cuenta de conductor
            </ButtonLink>
            <ButtonLink
              to="/login"
              size="lg"
              variant="outline"
              className="border-white/30 bg-transparent text-white hover:border-primary-bright hover:text-primary-bright"
            >
              Iniciar sesión
            </ButtonLink>
          </div>
        </div>
      </section>

      </main>

      <SiteFooter />
    </div>
  )
}
