import { useMemo, useState } from 'react'
import { MoreHorizontal, Shield, Trash2, UserPlus } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Dropdown } from '../components/ui/Dropdown'
import { IconButton } from '../components/ui/IconButton'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SearchBar } from '../components/ui/SearchBar'
import { Select } from '../components/ui/Select'
import { UserAvatar } from '../components/ui/UserAvatar'
import { ROLE_LABELS } from '../config/navigation'
import { hasErrors, validateRegistration } from '../core/validation'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useLanes, useUsers } from '../hooks/useLiveData'
import { authService } from '../services/auth.service'
import { usersService } from '../services/users.service'
import type { AppUser, Lane, UserRole } from '../types'
import { formatDate } from '../utils/cn'

const ROLES: UserRole[] = ['conductor', 'admin_carril', 'admin_sistema']
const ROLE_VARIANT: Record<UserRole, 'neutral' | 'warning' | 'primary'> = {
  conductor: 'neutral',
  admin_carril: 'warning',
  admin_sistema: 'primary',
}

function LaneChecklist({
  lanes,
  value,
  onChange,
}: {
  lanes: Lane[]
  value: string[]
  onChange: (ids: string[]) => void
}) {
  return (
    <div>
      <p className="text-sm font-medium text-ink mb-1.5">Carriles a cargo</p>
      <div className="max-h-44 overflow-y-auto rounded-lg border border-border p-2 space-y-1">
        {lanes.map((lane) => (
          <label key={lane.id} className="flex items-center gap-2 text-sm cursor-pointer px-1 text-ink">
            <input
              type="checkbox"
              className="h-4 w-4 accent-[#00799f]"
              checked={value.includes(lane.id)}
              onChange={() =>
                onChange(
                  value.includes(lane.id) ? value.filter((id) => id !== lane.id) : [...value, lane.id],
                )
              }
            />
            {lane.name}
          </label>
        ))}
        {lanes.length === 0 && <p className="text-xs text-text-secondary px-1">No hay carriles registrados.</p>}
      </div>
      <p className="text-xs text-text-secondary mt-1">
        Si no seleccionas ninguno, el administrador de carril verá todos.
      </p>
    </div>
  )
}

function EditUserModal({
  target,
  lanes,
  isSelf,
  actingUid,
  onClose,
}: {
  target: AppUser
  lanes: Lane[]
  isSelf: boolean
  actingUid?: string
  onClose: () => void
}) {
  const { toast } = useToast()
  const [role, setRole] = useState<UserRole>(target.role)
  const [assigned, setAssigned] = useState<string[]>(target.assignedLaneIds ?? [])
  const [displayName, setDisplayName] = useState(target.displayName)
  const [phone, setPhone] = useState(target.phone ?? '')
  const [loading, setLoading] = useState(false)

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)
    try {
      if (role !== target.role) await usersService.assertChange(target.uid, { role }, actingUid)
      await usersService.update(target.uid, {
        displayName: displayName.trim(),
        phone: phone.trim() || undefined,
        role,
        assignedLaneIds: role === 'admin_carril' ? assigned : [],
      })
      toast('Usuario actualizado.', 'success')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo actualizar el usuario.', 'error')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Editar usuario" description={target.email}>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Nombre completo" value={displayName} onChange={(e) => setDisplayName(e.target.value)} />
        <Input
          label="Celular (opcional)"
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="7XXXXXXX"
        />
        <Select
          label="Rol"
          value={role}
          disabled={isSelf}
          onChange={(e) => setRole(e.target.value as UserRole)}
          options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          hint={isSelf ? 'No puedes cambiar tu propio rol.' : undefined}
        />
        {role === 'admin_carril' && <LaneChecklist lanes={lanes} value={assigned} onChange={setAssigned} />}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={loading}>Guardar cambios</Button>
        </div>
      </form>
    </Modal>
  )
}

/** CREATE: el administrador del sistema da de alta una cuenta con el rol que necesite */
function CreateUserModal({ lanes, onClose }: { lanes: Lane[]; onClose: () => void }) {
  const { toast } = useToast()
  const [form, setForm] = useState({ displayName: '', email: '', phone: '', password: '' })
  const [role, setRole] = useState<UserRole>('admin_carril')
  const [assigned, setAssigned] = useState<string[]>([])
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [serverError, setServerError] = useState('')
  const [loading, setLoading] = useState(false)

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: e.target.value }))

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setServerError('')
    const nextErrors = validateRegistration({ ...form, confirmPassword: form.password })
    setErrors(nextErrors)
    if (hasErrors(nextErrors)) return
    setLoading(true)
    try {
      await usersService.createByAdmin({ ...form, role, assignedLaneIds: assigned })
      toast('Cuenta creada. Entrégale el correo y la contraseña temporal a la persona.', 'success')
      onClose()
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'No se pudo crear la cuenta.')
    } finally {
      setLoading(false)
    }
  }

  return (
    <Modal
      open
      onClose={onClose}
      title="Crear usuario"
      description="Crea la cuenta y su perfil con el rol elegido. Tu sesión no se cierra."
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Input label="Nombre completo" value={form.displayName} onChange={set('displayName')} error={errors.displayName} />
        <Input label="Correo electrónico" type="email" value={form.email} onChange={set('email')} error={errors.email} />
        <Input
          label="Celular (opcional)"
          type="tel"
          value={form.phone}
          onChange={set('phone')}
          error={errors.phone}
          placeholder="7XXXXXXX"
        />
        <Input
          label="Contraseña temporal"
          type="text"
          value={form.password}
          onChange={set('password')}
          error={errors.password}
          hint="Mínimo 8 caracteres con letras y números. La persona puede cambiarla desde su perfil."
          autoComplete="off"
        />
        <Select
          label="Rol"
          value={role}
          onChange={(e) => setRole(e.target.value as UserRole)}
          options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
        />
        {role === 'admin_carril' && <LaneChecklist lanes={lanes} value={assigned} onChange={setAssigned} />}
        {serverError && (
          <div className="p-3 rounded-lg bg-danger/10 border border-danger/20 text-sm text-danger" role="alert">
            {serverError}
          </div>
        )}
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="submit" loading={loading}>
            <UserPlus className="h-4 w-4" />
            Crear usuario
          </Button>
        </div>
      </form>
    </Modal>
  )
}

/** DELETE: confirmación antes de eliminar el perfil */
function DeleteUserModal({
  target,
  actingUid,
  onClose,
}: {
  target: AppUser
  actingUid?: string
  onClose: () => void
}) {
  const { toast } = useToast()
  const [loading, setLoading] = useState(false)

  const confirm = async () => {
    setLoading(true)
    try {
      await usersService.remove(target.uid, actingUid)
      toast('Usuario eliminado.', 'success')
      onClose()
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo eliminar el usuario.', 'error')
      setLoading(false)
    }
  }

  return (
    <Modal open onClose={onClose} title="Eliminar usuario" description={`${target.displayName} · ${target.email}`}>
      <div className="space-y-4">
        <Alert variant="warning">
          Se eliminará su perfil y dejará de poder entrar al sistema. Si solo quieres suspender el
          acceso, usa <strong>Desactivar cuenta</strong>, que se puede revertir.
          {authService.isConfigured && (
            <>
              {' '}La cuenta de Authentication no se borra desde aquí; si quieres liberar el correo,
              elimínala también en la consola de Firebase (Authentication → Users).
            </>
          )}
        </Alert>
        <div className="flex justify-end gap-3">
          <Button type="button" variant="outline" onClick={onClose}>Cancelar</Button>
          <Button type="button" variant="danger" loading={loading} onClick={confirm}>
            <Trash2 className="h-4 w-4" />
            Eliminar usuario
          </Button>
        </div>
      </div>
    </Modal>
  )
}

/** Gestión de usuarios, roles y permisos (perfil, módulo 5.1) */
export function UsersPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const users = useUsers()
  const lanes = useLanes()
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState('all')
  const [editing, setEditing] = useState<AppUser | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<AppUser | null>(null)

  const filtered = useMemo(() => {
    const term = search.toLowerCase()
    return users.filter(
      (u) =>
        (roleFilter === 'all' || u.role === roleFilter) &&
        (u.displayName.toLowerCase().includes(term) || u.email.toLowerCase().includes(term)),
    )
  }, [users, search, roleFilter])

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Usuarios"
        description="Alta, edición, roles y baja de cuentas del sistema."
        action={
          <Button onClick={() => setCreating(true)}>
            <UserPlus className="h-4 w-4" />
            Crear usuario
          </Button>
        }
      />

      {!authService.isConfigured && (
        <Alert variant="warning" className="mb-4">
          Modo demostración: estos usuarios son locales. Con Firebase configurado, la lista muestra
          las cuentas reales de la colección <code className="font-mono text-xs">users</code>.
        </Alert>
      )}

      <div className="flex flex-col sm:flex-row gap-3 mb-4">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Buscar por nombre o correo..."
          className="sm:max-w-sm flex-1"
        />
        <Select
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value)}
          options={[
            { value: 'all', label: 'Todos los roles' },
            ...ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
          ]}
          className="sm:max-w-xs"
        />
      </div>

      <Card padding="none">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border text-left">
                <th className="px-5 py-3 font-medium text-text-secondary">Usuario</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Rol</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Carriles</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Estado</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Último acceso</th>
                <th className="px-5 py-3" />
              </tr>
            </thead>
            <tbody>
              {filtered.map((target) => {
                const isSelf = target.uid === user?.uid
                const assigned = target.assignedLaneIds ?? []
                return (
                  <tr key={target.uid} className="border-b border-border last:border-0 hover:bg-surface-muted/50">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <UserAvatar name={target.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="font-medium text-ink">
                            {target.displayName}
                            {isSelf && <span className="text-xs text-text-secondary"> (tú)</span>}
                          </p>
                          <p className="text-xs text-text-secondary">{target.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={ROLE_VARIANT[target.role]}>
                        <Shield className="h-3 w-3 mr-1 inline" />
                        {ROLE_LABELS[target.role]}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-xs text-text-secondary max-w-56">
                      {target.role === 'admin_carril'
                        ? assigned.length === 0
                          ? 'Todos'
                          : lanes
                              .filter((l) => assigned.includes(l.id))
                              .map((l) => l.name.replace('Carril ', ''))
                              .join(', ')
                        : target.role === 'conductor'
                          ? `${(target.followedLaneIds ?? []).length} seguido(s)`
                          : 'Todos'}
                    </td>
                    <td className="px-5 py-3">
                      <Badge variant={target.active ? 'primary' : 'neutral'}>
                        {target.active ? 'Activo' : 'Inactivo'}
                      </Badge>
                    </td>
                    <td className="px-5 py-3 text-xs text-text-secondary whitespace-nowrap">
                      {target.lastLoginAt ? formatDate(target.lastLoginAt) : 'Nunca'}
                    </td>
                    <td className="px-5 py-3">
                      <Dropdown
                        trigger={
                          <IconButton label="Acciones del usuario" size="sm">
                            <MoreHorizontal className="h-4 w-4" />
                          </IconButton>
                        }
                        items={[
                          { label: 'Editar datos, rol y carriles', onClick: () => setEditing(target) },
                          ...(authService.isConfigured
                            ? [
                                {
                                  label: 'Enviar restablecimiento de contraseña',
                                  onClick: async () => {
                                    try {
                                      await authService.sendPasswordReset(target.email)
                                      toast(`Correo de restablecimiento enviado a ${target.email}.`, 'success')
                                    } catch (error) {
                                      toast(
                                        error instanceof Error ? error.message : 'No se pudo enviar el correo.',
                                        'error',
                                      )
                                    }
                                  },
                                },
                              ]
                            : []),
                          {
                            label: target.active ? 'Desactivar cuenta' : 'Activar cuenta',
                            variant: target.active ? ('danger' as const) : ('default' as const),
                            disabled: isSelf,
                            onClick: async () => {
                              try {
                                await usersService.setActive(target.uid, !target.active, user?.uid)
                                toast(target.active ? 'Cuenta desactivada.' : 'Cuenta activada.', 'success')
                              } catch (error) {
                                toast(
                                  error instanceof Error ? error.message : 'No se pudo actualizar la cuenta.',
                                  'error',
                                )
                              }
                            },
                          },
                          {
                            label: 'Eliminar usuario',
                            variant: 'danger' as const,
                            disabled: isSelf,
                            onClick: () => setDeleting(target),
                          },
                        ]}
                      />
                    </td>
                  </tr>
                )
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-5 py-10 text-center text-sm text-text-secondary">
                    No se encontraron usuarios con ese filtro.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      {editing && (
        <EditUserModal
          target={editing}
          lanes={lanes}
          isSelf={editing.uid === user?.uid}
          actingUid={user?.uid}
          onClose={() => setEditing(null)}
        />
      )}
      {creating && <CreateUserModal lanes={lanes} onClose={() => setCreating(false)} />}
      {deleting && <DeleteUserModal target={deleting} actingUid={user?.uid} onClose={() => setDeleting(null)} />}
    </div>
  )
}
