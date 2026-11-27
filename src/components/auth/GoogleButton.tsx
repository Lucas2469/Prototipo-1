import { useState } from 'react'
import { useAuth } from '../../contexts/AuthContext'
import { authService } from '../../services/auth.service'
import { Button } from '../ui/Button'

/** Logotipo de Google (colores oficiales, requeridos por sus pautas de marca) */
function GoogleG() {
  return (
    <svg viewBox="0 0 48 48" className="h-5 w-5" aria-hidden="true" focusable="false">
      <path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.5 5.4 2.6 13.2l7.9 6.1C12.4 13.6 17.7 9.5 24 9.5z" />
      <path fill="#4285F4" d="M46.1 24.5c0-1.6-.1-3.1-.4-4.5H24v9h12.4c-.5 2.9-2.2 5.3-4.7 7l7.3 5.7c4.3-4 6.8-9.9 6.8-17.2z" />
      <path fill="#FBBC05" d="M10.5 28.7a14.5 14.5 0 0 1 0-9.4l-7.9-6.1a24 24 0 0 0 0 21.6l7.9-6.1z" />
      <path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.3-5.7c-2 1.4-4.9 2.3-8.6 2.3-6.3 0-11.6-4.1-13.5-9.8l-7.9 6.1C6.5 42.6 14.6 48 24 48z" />
    </svg>
  )
}

interface GoogleButtonProps {
  label: string
  /** Se ejecuta al terminar con éxito (por ejemplo, para navegar) */
  onSuccess?: () => void
  disabled?: boolean
}

/** Botón «Continuar con Google»; solo aparece si Firebase está configurado */
export function GoogleButton({ label, onSuccess, disabled }: GoogleButtonProps) {
  const { loginWithGoogle } = useAuth()
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  if (!authService.isConfigured) return null

  const handleClick = async () => {
    setError('')
    setLoading(true)
    try {
      await loginWithGoogle()
      onSuccess?.()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo iniciar sesión con Google.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center gap-3" aria-hidden="true">
        <span className="h-px flex-1 bg-border" />
        <span className="text-xs text-text-secondary">o</span>
        <span className="h-px flex-1 bg-border" />
      </div>
      <Button type="button" variant="outline" fullWidth size="lg" loading={loading} disabled={disabled} onClick={handleClick}>
        {!loading && <GoogleG />}
        {label}
      </Button>
      {error && (
        <div className="p-3 rounded-lg bg-danger/10 border border-danger/20 text-sm text-danger" role="alert">
          {error}
        </div>
      )}
    </div>
  )
}
