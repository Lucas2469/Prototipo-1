import { Link } from 'react-router-dom'
import { ArrowRight, Car, MapPin, Zap, Eye, BarChart3 } from 'lucide-react'
import { APP_NAME, APP_TAGLINE, APP_DESCRIPTION } from '../config/app'
import { AppLogo } from '../components/layout/AppLogo'
import { Button } from '../components/ui/Button'

const features = [
  {
    icon: MapPin,
    title: 'Geolocalización en tiempo real',
    description: 'Encuentra carriles cercanos y espacios disponibles antes de llegar.',
  },
  {
    icon: Eye,
    title: 'Visión artificial',
    description: 'Detección automática de ocupación mediante cámaras y YOLOv8.',
  },
  {
    icon: BarChart3,
    title: 'Estadísticas y reportes',
    description: 'Información para la toma de decisiones administrativas.',
  },
  {
    icon: Zap,
    title: 'Actualización continua',
    description: 'Disponibilidad actualizada en tiempo real desde el Cercado de Cochabamba.',
  },
]

export function LandingPage() {
  return (
    <div className="min-h-screen bg-dark text-white">
      {/* Hero */}
      <header className="relative overflow-hidden">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/10 via-transparent to-danger/5" />
        <div className="absolute inset-0 opacity-5">
          <div
            className="absolute inset-0"
            style={{
              backgroundImage: `radial-gradient(circle at 25% 25%, #00AEEF 1px, transparent 1px),
                                radial-gradient(circle at 75% 75%, #00AEEF 1px, transparent 1px)`,
              backgroundSize: '40px 40px',
            }}
          />
        </div>

        <nav className="relative flex items-center justify-between px-6 py-4 max-w-6xl mx-auto">
          <AppLogo size="md" inverted />
          <div className="flex items-center gap-3">
            <Link to="/login">
              <Button variant="ghost" className="text-white hover:bg-white/10">
                Iniciar sesión
              </Button>
            </Link>
            <Link to="/login">
              <Button>Acceder</Button>
            </Link>
          </div>
        </nav>

        <div className="relative max-w-6xl mx-auto px-6 py-20 lg:py-32">
          <div className="max-w-2xl animate-fade-in">
            <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full bg-primary/10 border border-primary/20 text-primary-bright text-sm font-medium mb-6">
              <Car className="h-4 w-4" />
              Estacionamiento tarifado · Cercado de Cochabamba
            </div>
            <h1 className="text-4xl lg:text-6xl font-bold leading-tight mb-4">
              {APP_NAME}
            </h1>
            <p className="text-xl lg:text-2xl text-primary-bright font-medium mb-4">
              {APP_TAGLINE}
            </p>
            <p className="text-white/70 text-lg leading-relaxed mb-8">
              {APP_DESCRIPTION}
            </p>
            <div className="flex flex-wrap gap-3">
              <Link to="/login">
                <Button size="lg" className="gap-2">
                  Comenzar
                  <ArrowRight className="h-5 w-5" />
                </Button>
              </Link>
              <Link to="/login">
                <Button size="lg" variant="outline" className="border-white/30 text-white hover:border-primary-bright hover:text-primary-bright">
                  Ver mapa
                </Button>
              </Link>
            </div>
          </div>
        </div>
      </header>

      {/* Features */}
      <section className="py-20 px-6 bg-dark-secondary">
        <div className="max-w-6xl mx-auto">
          <h2 className="text-2xl lg:text-3xl font-bold text-center mb-12">
            Tecnología al servicio de la movilidad urbana
          </h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {features.map((feature) => (
              <div
                key={feature.title}
                className="p-6 rounded-xl bg-white/5 border border-white/10 hover:border-primary/30 transition-colors duration-300 animate-fade-in"
              >
                <div className="h-10 w-10 rounded-lg bg-primary/10 flex items-center justify-center text-primary-bright mb-4">
                  <feature.icon className="h-5 w-5" />
                </div>
                <h3 className="font-semibold mb-2">{feature.title}</h3>
                <p className="text-sm text-white/70 leading-relaxed">{feature.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* CTA */}
      <section className="py-16 px-6">
        <div className="max-w-2xl mx-auto text-center">
          <h2 className="text-2xl font-bold mb-4">¿Listo para encontrar estacionamiento?</h2>
          <p className="text-white/70 mb-6">
            Accede al sistema y consulta la disponibilidad en tiempo real.
          </p>
          <Link to="/login">
            <Button size="lg">Iniciar sesión</Button>
          </Link>
        </div>
      </section>

      <footer className="border-t border-white/10 py-6 px-6 text-center text-sm text-white/60">
        <p>{APP_NAME} · Proyecto de grado · Cercado de Cochabamba</p>
      </footer>
    </div>
  )
}
