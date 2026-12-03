import { useState, type FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, Mail } from 'lucide-react'
import { APP_NAME } from '../config/app'
import { validateEmail } from '../core/validation'
import { AppLogo } from '../components/layout/AppLogo'
import { useDocumentTitle } from '../hooks/useDocumentTitle'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { authService } from '../services/auth.service'
import { BrandMark } from '../components/brand/BrandMark'

/** Recuperación de credenciales (perfil, módulo 5.1) */
export function ForgotPasswordPage() {
  useDocumentTitle('Recuperar contraseña')
  const [email, setEmail] = useState('')
  const [sent, setSent] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    setError('')
    const emailError = validateEmail(email)
    if (emailError) {
      setError(emailError)
      return
    }

    setLoading(true)
    try {
      await authService.sendPasswordReset(email)
      setSent(true)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo enviar el correo.')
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
            Te enviamos un enlace seguro para que definas una contraseña nueva.
          </p>
          <BrandMark animate className="w-72 max-w-full mx-auto mt-10 text-primary-bright" />
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center overflow-hidden p-6">
        <div className="glow-orb h-80 w-80 -right-16 top-0 bg-primary-light/50" aria-hidden="true" />
        <div className="glow-orb h-72 w-72 -left-10 bottom-0 bg-info/25 [animation-delay:-9s]" aria-hidden="true" />
        <div className="relative w-full max-w-md page-enter">
          <Card padding="lg" variant="glass">
            <div className="h-12 w-12 rounded-xl bg-primary/10 text-primary flex items-center justify-center mb-4">
              <KeyRound className="h-6 w-6" />
            </div>
            <h1 className="text-2xl font-bold text-ink mb-1">Recuperar contraseña</h1>

            {sent ? (
              <>
                <Alert variant="success" className="mt-4">
                  Si <strong>{email}</strong> corresponde a una cuenta registrada, recibirás un correo
                  con el enlace para restablecer tu contraseña. Revisa también la carpeta de spam.
                </Alert>
                <Button className="mt-4" fullWidth variant="outline" onClick={() => setSent(false)}>
                  Enviar a otro correo
                </Button>
              </>
            ) : (
              <>
                <p className="text-sm text-text-secondary mb-6">
                  Ingresa el correo de tu cuenta y te enviaremos el enlace de restablecimiento.
                </p>
                <form onSubmit={handleSubmit} className="space-y-4" noValidate>
                  <Input
                    label="Correo electrónico"
                    type="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    autoComplete="email"
                  />
                  {error && <Alert variant="danger">{error}</Alert>}
                  <Button type="submit" fullWidth size="lg" loading={loading}>
                    <Mail className="h-4 w-4" />
                    Enviar enlace
                  </Button>
                </form>
              </>
            )}

            <p className="text-sm text-text-secondary text-center mt-6">
              <Link to="/login" className="text-primary hover:text-primary-dark">
                ← Volver a iniciar sesión
              </Link>
            </p>
          </Card>
        </div>
      </div>
    </div>
  )
}
