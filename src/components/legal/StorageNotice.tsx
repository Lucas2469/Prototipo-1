import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LEGAL_VERSION } from '../../config/legal'
import { Button } from '../ui/Button'
import { useCurrentUserPassive } from '../../contexts/AuthContext'
import { cn } from '../../utils/cn'

const KEY = `aviso-almacenamiento-${LEGAL_VERSION}`

function seen(): boolean {
  try {
    return localStorage.getItem(KEY) === '1'
  } catch {
    return false
  }
}

/**
 * Aviso informativo de almacenamiento. La web solo usa almacenamiento ESENCIAL (sesión, tema), así que
 * no hay nada que aceptar o rechazar: el aviso informa y se oculta. Si algún día se agregan cookies de
 * analítica o publicidad, este componente debe pasar a pedir consentimiento ANTES de activarlas.
 */
export function StorageNotice() {
  const [hidden, setHidden] = useState(seen)
  // Con sesión iniciada, en el celular hay barra de navegación abajo: el aviso se apoya encima de ella.
  // Lectura pasiva: en la portada el aviso no debe descargar Firebase.
  const user = useCurrentUserPassive()
  if (hidden) return null
  const close = () => {
    try {
      localStorage.setItem(KEY, '1')
    } catch {
      // sin almacenamiento disponible: el aviso volverá a mostrarse, no es grave
    }
    setHidden(true)
  }
  return (
    <div
      role="region"
      aria-label="Aviso de almacenamiento"
      className={cn('fixed inset-x-0 z-(--z-header) p-3 sm:p-4 pointer-events-none', user ? 'bottom-20 lg:bottom-0' : 'bottom-0')}
    >
      <div className="toast-enter pointer-events-auto mx-auto flex max-w-3xl flex-col gap-3 rounded-2xl glass-strong p-4 text-sm text-ink sm:flex-row sm:items-center">
        <p className="flex-1 leading-relaxed">
          Esta web solo guarda en su navegador lo necesario para funcionar (su sesión y el tema elegido).{' '}
          <strong>No usa cookies de publicidad ni de analítica.</strong>{' '}
          <Link to="/privacidad#almacenamiento" className="text-primary underline">Más información</Link>
        </p>
        <Button size="sm" onClick={close} className="self-end sm:self-auto">
          Entendido
        </Button>
      </div>
    </div>
  )
}
