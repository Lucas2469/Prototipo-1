import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { KeyRound, ParkingCircle, Save, Shield } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Toggle } from '../components/ui/Toggle'
import { UserAvatar } from '../components/ui/UserAvatar'
import { ROLE_LABELS } from '../config/navigation'
import { passwordStrength } from '../core/validation'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { authService } from '../services/auth.service'
import { lanesService } from '../services/lanes.service'
import { DEFAULT_NOTIFICATION_PREFS, usersService } from '../services/users.service'
import type { Lane, NotificationPrefs } from '../types'
import { formatDate } from '../utils/cn'

export function ProfilePage() {
  const { user, refreshUser } = useAuth()
  const { toast } = useToast()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [phone, setPhone] = useState(user?.phone ?? '')
  const [saving, setSaving] = useState(false)
  const [lanes, setLanes] = useState<Lane[]>([])

  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [passwordError, setPasswordError] = useState('')
  const [changingPassword, setChangingPassword] = useState(false)

  useEffect(() => lanesService.subscribeLanes(setLanes), [])

  if (!user) return null

  const prefs: NotificationPrefs = user.notificationPrefs ?? DEFAULT_NOTIFICATION_PREFS
  const dirty = displayName !== user.displayName || phone !== (user.phone ?? '')
  const followed = lanes.filter((lane) => (user.followedLaneIds ?? []).includes(lane.id))
  const assigned = lanes.filter((lane) => (user.assignedLaneIds ?? []).includes(lane.id))

  const handleSave = async () => {
    setSaving(true)
    try {
      await usersService.update(user.uid, { displayName: displayName.trim(), phone: phone.trim() })
      await refreshUser()
      toast('Perfil actualizado.', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo actualizar el perfil.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const updatePrefs = async (patch: Partial<NotificationPrefs>) => {
    try {
      await usersService.update(user.uid, { notificationPrefs: { ...prefs, ...patch } })
      await refreshUser()
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudieron guardar las preferencias.', 'error')
    }
  }

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault()
    setPasswordError('')
    if (newPassword !== confirmPassword) {
      setPasswordError('Las contraseñas no coinciden.')
      return
    }
    setChangingPassword(true)
    try {
      await authService.changePassword(currentPassword, newPassword)
      toast('Contraseña actualizada.', 'success')
      setCurrentPassword('')
      setNewPassword('')
      setConfirmPassword('')
    } catch (err) {
      setPasswordError(err instanceof Error ? err.message : 'No se pudo cambiar la contraseña.')
    } finally {
      setChangingPassword(false)
    }
  }

  return (
    <div className="animate-fade-in">
      <PageHeader title="Perfil" description="Tu cuenta, preferencias de aviso y seguridad." />

      <div className="grid lg:grid-cols-2 gap-4 items-start">
        <div className="space-y-4">
          <Card>
            <div className="flex items-center gap-4">
              <UserAvatar name={user.displayName} photoURL={user.photoURL} size="lg" />
              <div className="min-w-0">
                <h2 className="text-lg font-semibold text-ink truncate">{user.displayName}</h2>
                <p className="text-sm text-text-secondary truncate">{user.email}</p>
                <Badge variant="primary" className="mt-1">{ROLE_LABELS[user.role]}</Badge>
              </div>
            </div>
            <p className="text-xs text-text-secondary mt-4">
              Cuenta creada el {formatDate(user.createdAt)}
              {user.lastLoginAt && ` · Último acceso ${formatDate(user.lastLoginAt)}`}
            </p>
          </Card>

          <Card>
            <CardHeader title="Datos personales" />
            <div className="space-y-4">
              <Input label="Nombre completo" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
              <Input
                label="Celular"
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="7XXXXXXX"
              />
              <Input
                label="Correo electrónico"
                value={user.email}
                disabled
                hint="El correo identifica la cuenta y no puede modificarse desde aquí."
              />
              <div className="flex items-center gap-2 text-sm text-text-secondary">
                <Shield className="h-4 w-4" />
                Rol: {ROLE_LABELS[user.role]}
                {user.role === 'admin_carril' && assigned.length > 0 && (
                  <span>· {assigned.length} carril(es) a tu cargo</span>
                )}
              </div>
              <Button onClick={handleSave} loading={saving} disabled={!dirty}>
                <Save className="h-4 w-4" />
                Guardar cambios
              </Button>
            </div>
          </Card>

          {user.role === 'conductor' && (
            <Card>
              <CardHeader
                title="Carriles que sigues"
                description="Recibes un aviso cuando cambia su disponibilidad."
              />
              {followed.length === 0 ? (
                <p className="text-sm text-text-secondary">
                  Todavía no sigues ningún carril.{' '}
                  <Link to="/map" className="text-primary hover:text-primary-dark">Ver el mapa</Link>
                </p>
              ) : (
                <ul className="divide-y divide-border">
                  {followed.map((lane) => (
                    <li key={lane.id} className="flex items-center gap-3 py-2.5">
                      <ParkingCircle className="h-4 w-4 text-primary shrink-0" />
                      <Link to={`/lanes/${lane.id}`} className="flex-1 min-w-0">
                        <span className="block text-sm font-medium text-ink truncate">{lane.name}</span>
                        <span className="block text-xs text-text-secondary">
                          {lane.availableSpaces} de {lane.totalSpaces} espacios disponibles
                        </span>
                      </Link>
                      <button
                        type="button"
                        className="text-xs text-text-secondary hover:text-danger"
                        onClick={async () => {
                          await usersService.toggleFollowLane(user, lane.id)
                          await refreshUser()
                        }}
                      >
                        Dejar de seguir
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          )}
        </div>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Notificaciones" description="Elige qué avisos quieres recibir." />
            {user.role === 'conductor' ? (
              <>
                <Toggle
                  label="Disponibilidad de carriles seguidos"
                  description="Aviso cuando se liberan espacios en un carril que sigues."
                  checked={prefs.availability}
                  onChange={(value) => updatePrefs({ availability: value })}
                />
                <Toggle
                  label="Avisos de proximidad"
                  description="Aviso cuando estás cerca de un carril con espacios libres."
                  checked={prefs.proximity}
                  onChange={(value) => updatePrefs({ proximity: value })}
                />
              </>
            ) : (
              <>
                <Toggle
                  label="Fallas de cámara"
                  description="Cuando una cámara deja de enviar detecciones."
                  checked={prefs.cameraFailures}
                  onChange={(value) => updatePrefs({ cameraFailures: value })}
                />
                <Toggle
                  label="Variaciones de disponibilidad"
                  description="Carriles que se llenan o quedan sin espacios."
                  checked={prefs.availability}
                  onChange={(value) => updatePrefs({ availability: value })}
                />
                <Toggle
                  label="Vehículos mal estacionados"
                  description="Reportes informativos generados por visión artificial."
                  checked={prefs.misplacedVehicles}
                  onChange={(value) => updatePrefs({ misplacedVehicles: value })}
                />
              </>
            )}
          </Card>

          <Card>
            <CardHeader title="Seguridad" description="Cambia tu contraseña de acceso." />
            {authService.isConfigured ? (
              <form onSubmit={handleChangePassword} className="space-y-4" noValidate>
                <Input
                  label="Contraseña actual"
                  type="password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  autoComplete="current-password"
                />
                <Input
                  label="Nueva contraseña"
                  type="password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  hint={newPassword ? `Seguridad: ${passwordStrength(newPassword).label}` : 'Mínimo 8 caracteres con letras y números.'}
                  autoComplete="new-password"
                />
                <Input
                  label="Confirmar nueva contraseña"
                  type="password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  autoComplete="new-password"
                />
                {passwordError && <p className="text-sm text-danger" role="alert">{passwordError}</p>}
                <Button
                  type="submit"
                  variant="secondary"
                  loading={changingPassword}
                  disabled={!currentPassword || !newPassword}
                >
                  <KeyRound className="h-4 w-4" />
                  Cambiar contraseña
                </Button>
              </form>
            ) : (
              <Alert variant="info">
                El cambio de contraseña requiere Firebase configurado (.env). En modo demostración las
                cuentas de prueba usan la contraseña <strong>demo1234</strong>.
              </Alert>
            )}
          </Card>
        </div>
      </div>
    </div>
  )
}
