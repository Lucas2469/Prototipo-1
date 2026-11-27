import { useMemo, useState } from 'react'
import {
  Car,
  Check,
  ChevronDown,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  MoreHorizontal,
  Pencil,
  RefreshCw,
  SearchX,
  Shield,
  ShieldCheck,
  Trash2,
  UserCheck,
  UserPlus,
  UserX,
  Users,
} from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { Dropdown, type DropdownItem } from '../components/ui/Dropdown'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRegion, SkeletonTable } from '../components/ui/Skeleton'
import { IconButton } from '../components/ui/IconButton'
import { Input } from '../components/ui/Input'
import { Modal } from '../components/ui/Modal'
import { SearchBar } from '../components/ui/SearchBar'
import { Select } from '../components/ui/Select'
import { UserAvatar } from '../components/ui/UserAvatar'
import { ROLE_LABELS } from '../config/navigation'
import {
  filterUsers,
  generatePassword,
  relativeTime,
  summarizeUsers,
  type StatusFilter,
} from '../core/users'
import { hasErrors, validateRegistration } from '../core/validation'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { useLanes, useUsersState } from '../hooks/useLiveData'
import { authService } from '../services/auth.service'
import { usersService } from '../services/users.service'
import type { AppUser, Lane, UserRole } from '../types'
import { copyText } from '../utils/clipboard'
import { cn, formatDate } from '../utils/cn'

const ROLES: UserRole[] = ['conductor', 'admin_carril', 'admin_sistema']
const ROLE_VARIANT: Record<UserRole, 'neutral' | 'warning' | 'primary'> = {
  conductor: 'neutral',
  admin_carril: 'warning',
  admin_sistema: 'primary',
}
const ROLE_HELP: Record<UserRole, string> = {
  conductor:
    'Consulta el mapa y la disponibilidad de los carriles, traza rutas, sigue carriles y recibe avisos.',
  admin_carril:
    'Gestiona tarifas, horarios, espacios, cámaras y la contingencia manual; ve alertas, reportes y vehículos mal estacionados.',
  admin_sistema:
    'Todo lo anterior, y además crea y administra usuarios y cambia la configuración del sistema.',
}

type RoleFilter = 'all' | UserRole

/* ------------------------------ piezas pequeñas ------------------------------ */

function RoleBadge({ role }: { role: UserRole }) {
  return (
    <Badge variant={ROLE_VARIANT[role]} className="gap-1 whitespace-nowrap">
      <Shield className="h-3 w-3" aria-hidden="true" />
      {ROLE_LABELS[role]}
    </Badge>
  )
}

function StatusPill({ active }: { active: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-ink whitespace-nowrap">
      <span aria-hidden="true" className={cn('h-2 w-2 rounded-full', active ? 'bg-primary' : 'bg-danger')} />
      {active ? 'Activo' : 'Inactivo'}
    </span>
  )
}

function CopyButton({ text, label }: { text: string; label: string }) {
  const [copied, setCopied] = useState(false)
  const onCopy = async () => {
    if (await copyText(text)) {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    }
  }
  return (
    <IconButton label={copied ? 'Copiado' : label} size="sm" onClick={onCopy}>
      {copied ? <Check className="h-4 w-4 text-primary" /> : <Copy className="h-4 w-4" />}
    </IconButton>
  )
}

/** Texto de la columna "Carriles" según el rol */
function lanesLabel(target: AppUser, lanes: Lane[]): string {
  if (target.role === 'admin_sistema') return 'Todos los carriles'
  if (target.role === 'conductor') {
    const count = (target.followedLaneIds ?? []).length
    return count === 0 ? 'Sin carriles seguidos' : `${count} carril${count === 1 ? '' : 'es'} seguido${count === 1 ? '' : 's'}`
  }
  const assigned = target.assignedLaneIds ?? []
  if (assigned.length === 0) return 'Todos los carriles'
  return (
    lanes
      .filter((l) => assigned.includes(l.id))
      .map((l) => l.name.replace('Carril ', ''))
      .join(', ') || `${assigned.length} carril${assigned.length === 1 ? '' : 'es'}`
  )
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
      <div className="flex items-center justify-between mb-1.5">
        <p className="text-sm font-medium text-ink">Carriles a cargo</p>
        {lanes.length > 0 && (
          <div className="flex gap-3 text-xs">
            <button
              type="button"
              className="text-primary hover:text-primary-dark font-medium"
              onClick={() => onChange(lanes.map((l) => l.id))}
            >
              Todos
            </button>
            <button
              type="button"
              className="text-text-secondary hover:text-ink font-medium"
              onClick={() => onChange([])}
            >
              Ninguno
            </button>
          </div>
        )}
      </div>
      <div className="max-h-44 overflow-y-auto rounded-lg border border-border p-2 space-y-1">
        {lanes.map((lane) => (
          <label key={lane.id} className="flex items-center gap-2 text-sm cursor-pointer px-1 text-ink">
            <input
              type="checkbox"
              className="h-4 w-4 accent-primary"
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

/* ---------------------------------- modales ---------------------------------- */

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
    <Modal open onClose={onClose} title="Editar usuario" description={`${target.email} · alta el ${formatDate(target.createdAt)}`}>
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
          hint={isSelf ? 'No puedes cambiar tu propio rol.' : ROLE_HELP[role]}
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
  const [showPassword, setShowPassword] = useState(false)
  const [errors, setErrors] = useState<Record<string, string | undefined>>({})
  const [serverError, setServerError] = useState('')
  const [loading, setLoading] = useState(false)
  const [created, setCreated] = useState<{ profile: AppUser; password: string } | null>(null)

  const set = (field: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((current) => ({ ...current, [field]: e.target.value }))

  const generate = () => {
    setForm((current) => ({ ...current, password: generatePassword() }))
    setShowPassword(true)
    setErrors((current) => ({ ...current, password: undefined }))
  }

  const reset = () => {
    setForm({ displayName: '', email: '', phone: '', password: '' })
    setAssigned([])
    setErrors({})
    setServerError('')
    setShowPassword(false)
    setCreated(null)
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    setServerError('')
    const nextErrors = validateRegistration({ ...form, confirmPassword: form.password })
    setErrors(nextErrors)
    if (hasErrors(nextErrors)) return
    setLoading(true)
    try {
      const profile = await usersService.createByAdmin({ ...form, role, assignedLaneIds: assigned })
      toast('Cuenta creada.', 'success')
      setCreated({ profile, password: form.password })
    } catch (err) {
      setServerError(err instanceof Error ? err.message : 'No se pudo crear la cuenta.')
    } finally {
      setLoading(false)
    }
  }

  if (created) {
    const { profile, password } = created
    return (
      <Modal open onClose={onClose} title="Cuenta creada" description={`${profile.displayName} · ${ROLE_LABELS[profile.role]}`}>
        <div className="space-y-4">
          <Alert variant="success">
            Entrégale estos datos a la persona por un canal seguro. Con ellos podrá iniciar sesión.
          </Alert>
          <dl className="rounded-lg border border-border divide-y divide-border text-sm">
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <dt className="text-xs text-text-secondary">Correo</dt>
                <dd className="font-medium text-ink break-all">{profile.email}</dd>
              </div>
              <CopyButton text={profile.email} label="Copiar correo" />
            </div>
            <div className="flex items-center justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <dt className="text-xs text-text-secondary">Contraseña temporal</dt>
                <dd className="font-mono font-medium text-ink break-all">{password}</dd>
              </div>
              <CopyButton text={password} label="Copiar contraseña" />
            </div>
          </dl>
          <p className="text-xs text-text-secondary">
            Esta contraseña no se volverá a mostrar. La persona puede cambiarla desde su perfil.
          </p>
          <div className="flex flex-wrap justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={async () => {
                if (await copyText(`Correo: ${profile.email}\nContraseña temporal: ${password}`)) {
                  toast('Datos copiados.', 'success')
                }
              }}
            >
              <Copy className="h-4 w-4" />
              Copiar ambos
            </Button>
            <Button type="button" variant="outline" onClick={reset}>Crear otro</Button>
            <Button type="button" onClick={onClose}>Listo</Button>
          </div>
        </div>
      </Modal>
    )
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
        <div>
          <Input
            label="Contraseña temporal"
            type={showPassword ? 'text' : 'password'}
            value={form.password}
            onChange={set('password')}
            error={errors.password}
            hint="Mínimo 8 caracteres con letras y números. La persona puede cambiarla desde su perfil."
            autoComplete="new-password"
          />
          <div className="flex gap-2 mt-2">
            <Button type="button" variant="outline" size="sm" onClick={generate}>
              <RefreshCw className="h-3.5 w-3.5" />
              Generar contraseña
            </Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setShowPassword((v) => !v)}>
              {showPassword ? <EyeOff className="h-3.5 w-3.5" /> : <Eye className="h-3.5 w-3.5" />}
              {showPassword ? 'Ocultar' : 'Mostrar'}
            </Button>
          </div>
        </div>
        <Select
          label="Rol"
          value={role}
          onChange={(e) => setRole(e.target.value as UserRole)}
          options={ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] }))}
          hint={ROLE_HELP[role]}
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
              elimínala también en la consola de Firebase (Authentication → Usuarios).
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

/* ----------------------------------- página ----------------------------------- */

/** Gestión de usuarios, roles y permisos (perfil, módulo 5.1) */
export function UsersPage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const { users, loading, error } = useUsersState()
  const lanes = useLanes()
  const [search, setSearch] = useState('')
  const [roleFilter, setRoleFilter] = useState<RoleFilter>('all')
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
  const [editing, setEditing] = useState<AppUser | null>(null)
  const [creating, setCreating] = useState(false)
  const [deleting, setDeleting] = useState<AppUser | null>(null)

  const summary = useMemo(() => summarizeUsers(users), [users])
  const filtered = useMemo(
    () => filterUsers(users, { search, role: roleFilter, status: statusFilter }),
    [users, search, roleFilter, statusFilter],
  )
  const hasFilters = search.trim() !== '' || roleFilter !== 'all' || statusFilter !== 'all'
  const clearFilters = () => {
    setSearch('')
    setRoleFilter('all')
    setStatusFilter('all')
  }

  const toggleActive = async (target: AppUser) => {
    try {
      await usersService.setActive(target.uid, !target.active, user?.uid)
      toast(target.active ? 'Cuenta desactivada.' : 'Cuenta activada.', 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo actualizar la cuenta.', 'error')
    }
  }

  const resetPassword = async (target: AppUser) => {
    try {
      await authService.sendPasswordReset(target.email)
      toast(`Correo de restablecimiento enviado a ${target.email}.`, 'success')
    } catch (err) {
      toast(err instanceof Error ? err.message : 'No se pudo enviar el correo.', 'error')
    }
  }

  const actionsFor = (target: AppUser): DropdownItem[] => {
    const isSelf = target.uid === user?.uid
    const selfHint = 'No puedes hacerlo sobre tu propia cuenta.'
    return [
      { label: 'Editar datos, rol y carriles', icon: <Pencil />, onClick: () => setEditing(target) },
      ...(authService.isConfigured
        ? [
            {
              label: 'Enviar restablecimiento de contraseña',
              icon: <KeyRound />,
              onClick: () => resetPassword(target),
            },
          ]
        : []),
      {
        label: target.active ? 'Desactivar cuenta' : 'Activar cuenta',
        icon: target.active ? <UserX /> : <UserCheck />,
        disabled: isSelf,
        hint: isSelf ? selfHint : undefined,
        onClick: () => toggleActive(target),
      },
      {
        label: 'Eliminar usuario',
        icon: <Trash2 />,
        variant: 'danger',
        separatorBefore: true,
        disabled: isSelf,
        hint: isSelf ? selfHint : undefined,
        onClick: () => setDeleting(target),
      },
    ]
  }

  const rowActions = (target: AppUser) => (
    <div className="flex items-center justify-end gap-1">
      <IconButton label={`Editar a ${target.displayName}`} size="sm" onClick={() => setEditing(target)}>
        <Pencil className="h-4 w-4" />
      </IconButton>
      <Dropdown
        trigger={
          <IconButton label={`Más acciones de ${target.displayName}`} size="sm">
            <MoreHorizontal className="h-4 w-4" />
          </IconButton>
        }
        items={actionsFor(target)}
      />
    </div>
  )

  const tiles: Array<{
    key: string
    label: string
    value: number
    sub?: string
    icon: React.ReactNode
    role: RoleFilter
  }> = [
    {
      key: 'all',
      label: 'Total de usuarios',
      value: summary.total,
      sub: `${summary.active} activos · ${summary.inactive} inactivos`,
      icon: <Users className="h-5 w-5" />,
      role: 'all',
    },
    {
      key: 'admin_sistema',
      label: 'Administradores del sistema',
      value: summary.byRole.admin_sistema,
      icon: <ShieldCheck className="h-5 w-5" />,
      role: 'admin_sistema',
    },
    {
      key: 'admin_carril',
      label: 'Administradores de carril',
      value: summary.byRole.admin_carril,
      icon: <Shield className="h-5 w-5" />,
      role: 'admin_carril',
    },
    {
      key: 'conductor',
      label: 'Conductores',
      value: summary.byRole.conductor,
      icon: <Car className="h-5 w-5" />,
      role: 'conductor',
    },
  ]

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

      {error && (
        <Alert variant="danger" title="No se pudo cargar la lista de usuarios" className="mb-4">
          {error}. Revisa que las reglas de Firestore estén publicadas y que tu perfil tenga el rol{' '}
          <code className="font-mono text-xs">admin_sistema</code> y <code className="font-mono text-xs">active: true</code>.
        </Alert>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-5">
        {tiles.map((tile) => {
          const selected = tile.role !== 'all' && roleFilter === tile.role
          return (
            <button
              key={tile.key}
              type="button"
              aria-pressed={tile.role === 'all' ? undefined : selected}
              onClick={() => setRoleFilter(tile.role === 'all' || selected ? 'all' : tile.role)}
              className={cn(
                'text-left rounded-xl border bg-surface p-4 shadow-sm transition-colors',
                selected ? 'border-primary ring-1 ring-primary' : 'border-border hover:border-primary/50',
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <p className="text-sm font-medium text-text-secondary">{tile.label}</p>
                <span className="text-primary shrink-0" aria-hidden="true">{tile.icon}</span>
              </div>
              <p className="text-2xl font-bold text-ink mt-1 tabular-nums">{tile.value}</p>
              {tile.sub && <p className="text-xs text-text-secondary mt-0.5">{tile.sub}</p>}
            </button>
          )
        })}
      </div>

      <div className="flex flex-col sm:flex-row gap-3 mb-3">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Buscar por nombre o correo..."
          className="sm:max-w-sm flex-1"
        />
        <Select
          aria-label="Filtrar por rol"
          value={roleFilter}
          onChange={(e) => setRoleFilter(e.target.value as RoleFilter)}
          options={[
            { value: 'all', label: 'Todos los roles' },
            ...ROLES.map((r) => ({ value: r, label: ROLE_LABELS[r] })),
          ]}
          className="sm:max-w-[220px]"
        />
        <Select
          aria-label="Filtrar por estado"
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          options={[
            { value: 'all', label: 'Todos los estados' },
            { value: 'active', label: 'Solo activos' },
            { value: 'inactive', label: 'Solo inactivos' },
          ]}
          className="sm:max-w-[190px]"
        />
      </div>

      <div className="flex items-center justify-between mb-3 text-sm text-text-secondary" aria-live="polite">
        <span>
          {loading ? 'Cargando…' : `Mostrando ${filtered.length} de ${users.length} usuario${users.length === 1 ? '' : 's'}`}
        </span>
        {hasFilters && (
          <button type="button" onClick={clearFilters} className="text-primary hover:text-primary-dark font-medium">
            Limpiar filtros
          </button>
        )}
      </div>

      <Card padding="none">
        {loading ? (
          <SkeletonRegion label="Cargando usuarios">
            <SkeletonTable rows={5} columns={5} className="border-0 rounded-none" />
          </SkeletonRegion>
        ) : filtered.length === 0 ? (
          users.length === 0 ? (
            <EmptyState
              icon={<Users className="h-7 w-7" />}
              title="Aún no hay usuarios"
              description="Crea la primera cuenta para empezar."
              action={{ label: 'Crear usuario', onClick: () => setCreating(true) }}
            />
          ) : (
            <EmptyState
              icon={<SearchX className="h-7 w-7" />}
              title="Sin resultados"
              description="Ningún usuario coincide con la búsqueda o los filtros."
              action={{ label: 'Limpiar filtros', onClick: clearFilters }}
            />
          )
        ) : (
          <>
            {/* Escritorio: tabla */}
            <div className="hidden md:block overflow-x-auto">
              <table className="w-full text-sm">
                <caption className="sr-only">Usuarios del sistema</caption>
                <thead>
                  <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-text-secondary">
                    <th scope="col" className="px-3 xl:px-5 py-3 font-medium">Usuario</th>
                    <th scope="col" className="px-3 xl:px-5 py-3 font-medium">Rol</th>
                    <th scope="col" className="px-3 xl:px-5 py-3 font-medium">Carriles</th>
                    <th scope="col" className="px-3 xl:px-5 py-3 font-medium">Estado</th>
                    <th scope="col" className="px-3 xl:px-5 py-3 font-medium">Último acceso</th>
                    <th scope="col" className="px-3 xl:px-5 py-3 font-medium text-right"><span className="sr-only">Acciones</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.map((target) => {
                    const isSelf = target.uid === user?.uid
                    const lanesText = lanesLabel(target, lanes)
                    return (
                      <tr
                        key={target.uid}
                        className={cn(
                          'border-b border-border last:border-0 hover:bg-surface-muted/50',
                          !target.active && 'bg-surface-muted/60',
                          isSelf && 'bg-primary/5',
                        )}
                      >
                        <td className="px-3 xl:px-5 py-3">
                          <div className="flex items-center gap-3 min-w-0">
                            <UserAvatar name={target.displayName} size="sm" />
                            <div className="min-w-0">
                              <p className="font-medium text-ink truncate">
                                {target.displayName}
                                {isSelf && <Badge variant="primary" className="ml-2">Tú</Badge>}
                              </p>
                              <p className="text-xs text-text-secondary truncate">{target.email}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 xl:px-5 py-3"><RoleBadge role={target.role} /></td>
                        <td className="px-3 xl:px-5 py-3 text-xs text-text-secondary max-w-56">
                          <span className="block truncate" title={lanesText}>{lanesText}</span>
                        </td>
                        <td className="px-3 xl:px-5 py-3"><StatusPill active={target.active} /></td>
                        <td className="px-3 xl:px-5 py-3 text-xs text-text-secondary">
                          <span title={target.lastLoginAt ? formatDate(target.lastLoginAt) : undefined} className="block text-ink">
                            {relativeTime(target.lastLoginAt)}
                          </span>
                          <span className="block">Alta: {formatDate(target.createdAt)}</span>
                        </td>
                        <td className="px-3 xl:px-5 py-3">{rowActions(target)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>

            {/* Móvil: tarjetas */}
            <ul className="md:hidden divide-y divide-border">
              {filtered.map((target) => {
                const isSelf = target.uid === user?.uid
                return (
                  <li key={target.uid} className={cn('p-4', !target.active && 'bg-surface-muted/60', isSelf && 'bg-primary/5')}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex items-center gap-3 min-w-0">
                        <UserAvatar name={target.displayName} size="sm" />
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">
                            {target.displayName}
                            {isSelf && <Badge variant="primary" className="ml-2">Tú</Badge>}
                          </p>
                          <p className="text-xs text-text-secondary truncate">{target.email}</p>
                        </div>
                      </div>
                      {rowActions(target)}
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                      <RoleBadge role={target.role} />
                      <StatusPill active={target.active} />
                    </div>
                    <p className="mt-2 text-xs text-text-secondary">
                      {lanesLabel(target, lanes)} · Último acceso: {relativeTime(target.lastLoginAt)}
                    </p>
                  </li>
                )
              })}
            </ul>
          </>
        )}
      </Card>

      <details className="group mt-5 rounded-2xl neu-raised-xs bg-surface">
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-5 py-3 text-sm font-medium text-ink">
          ¿Qué puede hacer cada rol?
          <ChevronDown className="h-4 w-4 text-text-secondary transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <dl className="divide-y divide-border border-t border-border text-sm">
          {([...ROLES].reverse() as UserRole[]).map((role) => (
            <div key={role} className="px-5 py-3 sm:grid sm:grid-cols-[220px_1fr] sm:gap-4">
              <dt className="mb-1 sm:mb-0"><RoleBadge role={role} /></dt>
              <dd className="text-text-secondary">{ROLE_HELP[role]}</dd>
            </div>
          ))}
        </dl>
      </details>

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
