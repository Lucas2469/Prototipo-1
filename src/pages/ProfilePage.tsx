import { useState } from 'react'
import { Shield } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { UserAvatar } from '../components/ui/UserAvatar'
import { useAuth } from '../contexts/AuthContext'
import { useToast } from '../contexts/ToastContext'
import { ROLE_LABELS } from '../config/navigation'

export function ProfilePage() {
  const { user } = useAuth()
  const { toast } = useToast()
  const [displayName, setDisplayName] = useState(user?.displayName ?? '')
  const [saving, setSaving] = useState(false)

  if (!user) return null

  const handleSave = async () => {
    setSaving(true)
    await new Promise((r) => setTimeout(r, 800))
    setSaving(false)
    toast('Perfil actualizado (demostración)', 'success')
  }

  return (
    <div className="animate-fade-in max-w-2xl">
      <PageHeader
        title="Perfil"
        description="Información de tu cuenta."
      />

      <Card className="mb-4">
        <div className="flex items-center gap-4">
          <UserAvatar name={user.displayName} photoURL={user.photoURL} size="lg" />
          <div>
            <h2 className="text-lg font-semibold text-dark">{user.displayName}</h2>
            <p className="text-sm text-text-secondary">{user.email}</p>
            <Badge variant="primary" className="mt-1">
              {ROLE_LABELS[user.role]}
            </Badge>
          </div>
        </div>
      </Card>

      <Card>
        <CardHeader title="Editar perfil" />
        <div className="space-y-4">
          <Input
            label="Nombre"
            value={displayName}
            onChange={(e) => setDisplayName(e.target.value)}
          />
          <Input
            label="Correo electrónico"
            value={user.email}
            disabled
            hint="El correo no puede modificarse desde aquí."
          />
          <div className="flex items-center gap-2 text-sm text-text-secondary">
            <Shield className="h-4 w-4" />
            Rol: {ROLE_LABELS[user.role]}
          </div>
          <Button onClick={handleSave} loading={saving}>
            Guardar cambios
          </Button>
        </div>
      </Card>
    </div>
  )
}
