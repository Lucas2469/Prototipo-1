import { useState, type FormEvent } from 'react'
import { Link, Navigate, useSearchParams } from 'react-router-dom'
import { safeNextPath } from '../core/safeLinks'
import { APP_NAME } from '../config/app'
import { useAuth } from '../contexts/AuthContext'
import { authService } from '../services/auth.service'
import { ROLE_LABELS } from '../config/navigation'
import { AppLogo } from '../components/layout/AppLogo'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Card } from '../components/ui/Card'
import { GoogleButton } from '../components/auth/GoogleButton'
import { PALETTE } from '../config/palette'
import { BrandMark } from '../components/brand/BrandMark'

export function LoginPage() {
  useDocumentTitle('Iniciar sesión')
  const { user, login } = useAuth()
  const [searchParams] = useSearchParams()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(true)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  if (user) {
    // Si venía de un enlace (por ejemplo el QR de una cámara), vuelve a él tras iniciar sesión
    const redirect = safeNextPath(searchParams.get('next')) ?? (user.role === 'conductor' ? '/map' : '/dashboard')
    return <Navigate to={redirect} replace />
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')

    if (!email.trim()) {
      setError('Ingresa tu correo electrónico.')
      return
    }
    if (!password) {
      setError('Ingresa tu contraseña.')
      return
    }

    setLoading(true)
    try {
      await login(email.trim(), password, remember)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Error al iniciar sesión.')
    } finally {
      setLoading(false)
    }
  }

  const demoCredentials = authService.getDemoCredentials()

  return (
    <div className="min-h-dvh flex">
      {/* Panel izquierdo — decorativo */}
      <div className="hidden lg:flex lg:w-1/2 bg-dark relative overflow-hidden items-center justify-center p-12">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-transparent to-danger/10" />
        <div
          className="absolute inset-0 opacity-5"
          style={{
            backgroundImage: `radial-gradient(circle, ${PALETTE.brand} 1px, transparent 1px)`,
            backgroundSize: '30px 30px',
          }}
        />
        <div className="glow-orb h-96 w-96 -left-20 -top-10 bg-primary-light" aria-hidden="true" />
        <div className="glow-orb h-80 w-80 -right-10 bottom-0 bg-info/60 [animation-delay:-7s]" aria-hidden="true" />
        <div className="relative text-center max-w-md animate-fade-in glass-dark rounded-3xl px-10 py-12">
          <AppLogo size="lg" showText={false} className="mx-auto mb-6" inverted />
          <h2 className="text-3xl font-bold text-white mb-3">{APP_NAME}</h2>
          <p className="text-white/60 leading-relaxed">
            Encuentra dónde estacionar antes de llegar. Información en tiempo real del estacionamiento tarifado en el Cercado de Cochabamba.
          </p>
          <BrandMark animate className="w-72 max-w-full mx-auto mt-10 text-primary-bright" />
        </div>
      </div>

      {/* Panel derecho — formulario */}
      <div className="relative flex-1 flex items-center justify-center overflow-hidden p-6">
        {/* Luces muy suaves detrás del formulario de vidrio */}
        <div className="glow-orb h-80 w-80 -right-16 top-0 bg-primary-light/50" aria-hidden="true" />
        <div className="glow-orb h-72 w-72 -left-10 bottom-0 bg-info/25 [animation-delay:-9s]" aria-hidden="true" />
        <div className="relative w-full max-w-md page-enter">
          <div className="lg:hidden mb-8 flex justify-center">
            <AppLogo size="md" />
          </div>

          <Card padding="lg" variant="glass">
            <h1 className="text-2xl font-bold text-ink mb-1">Iniciar sesión</h1>
            <p className="text-sm text-text-secondary mb-6">
              Ingresa tus credenciales para acceder al sistema.
            </p>

            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Correo electrónico"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu@correo.com"
                autoComplete="email"
                disabled={loading}
              />
              <Input
                label="Contraseña"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                autoComplete="current-password"
                disabled={loading}
              />

              <div className="flex items-center justify-between">
                <label className="flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={remember}
                    onChange={(e) => setRemember(e.target.checked)}
                    className="h-4 w-4 rounded border-control-border accent-primary"
                  />
                  <span className="text-sm text-text-secondary">Recordarme</span>
                </label>
                <Link
                  to="/forgot-password"
                  className="text-sm text-primary hover:text-primary-dark transition-colors"
                >
                  ¿Olvidaste tu contraseña?
                </Link>
              </div>

              {error && (
                <div
                  className="p-3 rounded-lg bg-danger/10 border border-danger/20 text-sm text-danger"
                  role="alert"
                >
                  {error}
                </div>
              )}

              <Button type="submit" fullWidth loading={loading} size="lg">
                Iniciar sesión
              </Button>
            </form>

            <div className="mt-4">
              <GoogleButton label="Continuar con Google" disabled={loading} />
            </div>
          </Card>

          {!authService.isConfigured && (
            <Card className="mt-4" padding="sm" variant="glass">
              <p className="text-xs font-medium text-text-secondary mb-2 px-1">
                Credenciales de demostración (modo desarrollo):
              </p>
              <div className="space-y-1">
                {demoCredentials.map((cred) => (
                  <button
                    key={cred.email}
                    type="button"
                    onClick={() => {
                      setEmail(cred.email)
                      setPassword(cred.password)
                    }}
                    className="w-full min-h-10 text-left px-3 py-2 rounded-lg text-xs hover:bg-ink/6 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  >
                    <span className="font-medium text-ink">{ROLE_LABELS[cred.role]}</span>
                    <span className="text-text-secondary block">{cred.email}</span>
                  </button>
                ))}
              </div>
            </Card>
          )}

          <p className="text-center text-sm text-text-secondary mt-6">
            ¿Eres conductor y no tienes cuenta?{' '}
            <Link to="/register" className="text-primary font-medium hover:text-primary-dark">
              Regístrate
            </Link>
          </p>

          <p className="text-center text-sm text-text-secondary mt-3">
            <Link to="/" className="text-primary hover:text-primary-dark transition-colors">
              ← Volver al inicio
            </Link>
          </p>
          <p className="text-center text-xs text-text-secondary mt-3">
            <Link to="/privacidad" className="underline hover:text-ink">Privacidad</Link> ·{' '}
            <Link to="/terminos" className="underline hover:text-ink">Términos</Link>
          </p>
        </div>
      </div>
    </div>
  )
}
