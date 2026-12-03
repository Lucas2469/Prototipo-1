import { useState, type FormEvent } from 'react'
import { Link, Navigate, useNavigate } from 'react-router-dom'
import { UserPlus } from 'lucide-react'
import { APP_NAME, NO_PAYMENT_NOTICE } from '../config/app'
import { hasErrors, passwordStrength, validateRegistration, type ValidationErrors } from '../core/validation'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { AppLogo } from '../components/layout/AppLogo'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { GoogleButton } from '../components/auth/GoogleButton'
import { authService } from '../services/auth.service'
import { cn } from '../utils/cn'
import { BrandMark } from '../components/brand/BrandMark'

/** Registro de conductores (perfil, módulo 5.1) */
export function RegisterPage() {
  useDocumentTitle('Crear cuenta')
  const { user, register } = useAuth()
  const { toast } = useToast()
  const navigate = useNavigate()
  const [form, setForm] = useState({
    displayName: '',
    email: '',
    phone: '',
    password: '',
    confirmPassword: '',
  })
  const [acceptTerms, setAcceptTerms] = useState(false)
  const [errors, setErrors] = useState<ValidationErrors>({})
  const [serverError, setServerError] = useState('')
  const [loading, setLoading] = useState(false)

  if (user && !loading) {
    return <Navigate to={user.role === 'conductor' ? '/map' : '/dashboard'} replace />
  }

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: e.target.value }))

  const strength = passwordStrength(form.password)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setServerError('')
    const nextErrors = validateRegistration({ ...form, acceptTerms })
    setErrors(nextErrors)
    if (hasErrors(nextErrors)) return

    setLoading(true)
    try {
      await register(form)
      toast('Cuenta creada correctamente. ¡Bienvenido!', 'success')
      navigate('/map', { replace: true })
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'No se pudo crear la cuenta.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="min-h-dvh flex">
      <div className="hidden lg:flex lg:w-1/2 bg-dark relative overflow-hidden items-center justify-center p-12">
        <div className="absolute inset-0 bg-gradient-to-br from-primary/20 via-transparent to-danger/10" />
        <div className="glow-orb h-96 w-96 -left-20 -top-10 bg-primary-light" aria-hidden="true" />
        <div className="glow-orb h-80 w-80 -right-10 bottom-0 bg-info/60 [animation-delay:-7s]" aria-hidden="true" />
        <div className="relative text-center max-w-md animate-fade-in glass-dark rounded-3xl px-10 py-12">
          <AppLogo size="lg" showText={false} className="mx-auto mb-6" inverted />
          <h2 className="text-3xl font-bold text-white mb-3">{APP_NAME}</h2>
          <p className="text-white/70 leading-relaxed">
            Consulta la disponibilidad de los carriles del estacionamiento tarifado del municipio de
            Cercado y recibe avisos cuando se liberen espacios.
          </p>
          <BrandMark animate className="w-72 max-w-full mx-auto mt-10 text-primary-bright" />
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center overflow-hidden p-6">
        <div className="glow-orb h-80 w-80 -right-16 top-0 bg-primary-light/50" aria-hidden="true" />
        <div className="glow-orb h-72 w-72 -left-10 bottom-0 bg-info/25 [animation-delay:-9s]" aria-hidden="true" />
        <div className="relative w-full max-w-md page-enter">
          <div className="lg:hidden mb-8 flex justify-center">
            <AppLogo size="md" />
          </div>

          <Card padding="lg" variant="glass">
            <h1 className="text-2xl font-bold text-ink mb-1">Crear cuenta de conductor</h1>
            <p className="text-sm text-text-secondary mb-6">
              El registro es para conductores. Las cuentas administrativas las asigna el
              administrador del sistema.
            </p>

            {!authService.isConfigured && (
              <Alert variant="warning" className="mb-4">
                Firebase no está configurado (.env). La cuenta se creará solo en este navegador, en
                modo demostración.
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <Input
                label="Nombre completo"
                value={form.displayName}
                onChange={set('displayName')}
                error={errors.displayName}
                autoComplete="name"
              />
              <Input
                label="Correo electrónico"
                type="email"
                value={form.email}
                onChange={set('email')}
                error={errors.email}
                autoComplete="email"
              />
              <Input
                label="Celular (opcional)"
                type="tel"
                value={form.phone}
                onChange={set('phone')}
                error={errors.phone}
                placeholder="7XXXXXXX"
                autoComplete="tel"
              />
              <div>
                <Input
                  label="Contraseña"
                  type="password"
                  value={form.password}
                  onChange={set('password')}
                  error={errors.password}
                  hint="Mínimo 8 caracteres, combinando letras y números."
                  autoComplete="new-password"
                />
                {form.password && (
                  <div className="mt-2 flex items-center gap-2">
                    <div className="flex-1 grid grid-cols-5 gap-1">
                      {Array.from({ length: 5 }).map((_, i) => (
                        <span
                          key={i}
                          className={cn(
                            'h-1.5 rounded-full',
                            i < strength.score ? 'bg-primary' : 'bg-border',
                          )}
                        />
                      ))}
                    </div>
                    <span className="text-xs text-text-secondary w-20 text-right">{strength.label}</span>
                  </div>
                )}
              </div>
              <Input
                label="Confirmar contraseña"
                type="password"
                value={form.confirmPassword}
                onChange={set('confirmPassword')}
                error={errors.confirmPassword}
                autoComplete="new-password"
              />

              <label className="flex items-start gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={acceptTerms}
                  onChange={(e) => setAcceptTerms(e.target.checked)}
                  className="h-4 w-4 mt-0.5 accent-primary"
                />
                <span className="text-xs text-text-secondary leading-relaxed">
                  Leí y acepto los{' '}
                  <Link to="/terminos" target="_blank" className="text-primary underline">Términos y condiciones</Link> y la{' '}
                  <Link to="/privacidad" target="_blank" className="text-primary underline">Política de privacidad</Link>.
                  Entiendo que la plataforma solo informa la disponibilidad de los carriles. {NO_PAYMENT_NOTICE}
                </span>
              </label>
              {errors.acceptTerms && <p className="text-xs text-danger -mt-2">{errors.acceptTerms}</p>}

              {serverError && (
                <div className="p-3 rounded-lg bg-danger/10 border border-danger/20 text-sm text-danger" role="alert">
                  {serverError}
                </div>
              )}

              <Button type="submit" fullWidth size="lg" loading={loading}>
                <UserPlus className="h-4 w-4" />
                Crear cuenta
              </Button>
            </form>

            <div className="mt-4">
              <GoogleButton
                label="Registrarme con Google"
                disabled={loading}
                onSuccess={() => {
                  toast('Sesión iniciada con Google. ¡Bienvenido!', 'success')
                  navigate('/map', { replace: true })
                }}
              />
            </div>

            <p className="text-sm text-text-secondary text-center mt-5">
              ¿Ya tienes cuenta?{' '}
              <Link to="/login" className="text-primary font-medium hover:text-primary-dark">
                Inicia sesión
              </Link>
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
