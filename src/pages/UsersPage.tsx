import { useState } from 'react'
import { Plus, Shield } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { SearchBar } from '../components/ui/SearchBar'
import { Card } from '../components/ui/Card'
import { Badge } from '../components/ui/Badge'
import { Button } from '../components/ui/Button'
import { UserAvatar } from '../components/ui/UserAvatar'
import { Alert } from '../components/ui/Alert'
import { MOCK_USERS } from '../mock/data'
import { ROLE_LABELS } from '../config/navigation'
import { formatDate } from '../utils/cn'
import type { UserRole } from '../types'

const roleBadgeVariant: Record<UserRole, 'primary' | 'warning' | 'neutral'> = {
  conductor: 'neutral',
  admin_carril: 'warning',
  admin_sistema: 'primary',
}

export function UsersPage() {
  const [search, setSearch] = useState('')
  const users = MOCK_USERS

  const filtered = users.filter(
    (u) =>
      u.displayName.toLowerCase().includes(search.toLowerCase()) ||
      u.email.toLowerCase().includes(search.toLowerCase()),
  )

  return (
    <div className="animate-fade-in">
      <PageHeader
        title="Usuarios"
        description="Administración de usuarios del sistema."
        action={
          <Button className="gap-2" disabled title="Disponible cuando el backend esté implementado">
            <Plus className="h-4 w-4" />
            Nuevo usuario
          </Button>
        }
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — la gestión real de usuarios se conectará con Firebase Authentication.
      </Alert>

      <div className="mb-4">
        <SearchBar
          value={search}
          onChange={setSearch}
          placeholder="Buscar usuarios..."
          className="max-w-sm"
        />
      </div>

      <Card padding="none">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-100 text-left">
                <th className="px-5 py-3 font-medium text-text-secondary">Usuario</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Correo</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Rol</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Estado</th>
                <th className="px-5 py-3 font-medium text-text-secondary">Registro</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((user) => (
                <tr
                  key={user.uid}
                  className="border-b border-gray-50 hover:bg-surface-muted/50 transition-colors"
                >
                  <td className="px-5 py-3.5">
                    <div className="flex items-center gap-3">
                      <UserAvatar name={user.displayName} photoURL={user.photoURL} size="sm" />
                      <span className="font-medium text-dark">{user.displayName}</span>
                    </div>
                  </td>
                  <td className="px-5 py-3.5 text-text-secondary">{user.email}</td>
                  <td className="px-5 py-3.5">
                    <Badge variant={roleBadgeVariant[user.role]}>
                      <Shield className="h-3 w-3 mr-1 inline" />
                      {ROLE_LABELS[user.role]}
                    </Badge>
                  </td>
                  <td className="px-5 py-3.5">
                    <Badge variant={user.active ? 'primary' : 'neutral'}>
                      {user.active ? 'Activo' : 'Inactivo'}
                    </Badge>
                  </td>
                  <td className="px-5 py-3.5 text-text-secondary">
                    {formatDate(user.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  )
}
