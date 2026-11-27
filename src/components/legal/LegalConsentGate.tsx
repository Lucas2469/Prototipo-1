import { useState } from 'react'
import { Link } from 'react-router-dom'
import { LEGAL_VERSION } from '../../config/legal'
import { buildAcceptance, isAdminRole, needsLegalAcceptance } from '../../core/legal'
import { useAuth } from '../../contexts/AuthContext'
import { usersService } from '../../services/users.service'
import { Button } from '../ui/Button'
import { Modal } from '../ui/Modal'

/**
 * Pide aceptar la versión vigente de la política y los términos a quien todavía no la aceptó
 * (cuentas creadas con Google, cuentas anteriores a esta versión o una versión nueva). A los
 * administradores les pide además el compromiso como responsables de las cámaras.
 * La aceptación queda registrada en el perfil con la versión y la fecha.
 */
export function LegalConsentGate() {
  const { user, refreshUser, logout } = useAuth()
  const [accepted, setAccepted] = useState(false)
  const [commitment, setCommitment] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  if (!user || !needsLegalAcceptance(user, LEGAL_VERSION)) return null
  const admin = isAdminRole(user.role)
  const ready = accepted && (!admin || commitment)

  const save = async () => {
    setSaving(true)
    setError('')
    try {
      await usersService.acceptLegal(user.uid, buildAcceptance(user.role, LEGAL_VERSION))
      await refreshUser()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo guardar la aceptación. Inténtelo de nuevo.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <Modal open onClose={() => undefined} title="Antes de continuar" description={`Versión ${LEGAL_VERSION} de los documentos`}>
      <div className="space-y-4 text-sm">
        <label className="flex items-start gap-2">
          <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} />
          <span>
            Leí y acepto los{' '}
            <Link to="/terminos" target="_blank" className="text-primary underline">Términos y condiciones</Link> y la{' '}
            <Link to="/privacidad" target="_blank" className="text-primary underline">Política de privacidad</Link>.
          </span>
        </label>
        {admin && (
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-0.5 h-4 w-4 accent-primary" checked={commitment} onChange={(e) => setCommitment(e.target.checked)} />
            <span>
              Como administrador, me comprometo a usar las cámaras solo para medir la ocupación, a señalizar las zonas
              videovigiladas, a no compartir capturas fuera del sistema y a proteger las contraseñas de las cámaras
              (punto 5 de los términos).
            </span>
          </label>
        )}
        {error && <p className="text-danger" role="alert">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={() => void logout()} disabled={saving}>
            Cerrar sesión
          </Button>
          <Button onClick={() => void save()} disabled={!ready} loading={saving}>
            Aceptar y continuar
          </Button>
        </div>
      </div>
    </Modal>
  )
}
