import { useState } from 'react'
import { Save } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { Button } from '../components/ui/Button'
import { Alert } from '../components/ui/Alert'
import { useToast } from '../contexts/ToastContext'
import { MOCK_SETTINGS } from '../mock/data'
import { APP_NAME } from '../config/app'
import type { SystemSettings } from '../types'

function Toggle({
  label,
  description,
  checked,
  onChange,
}: {
  label: string
  description?: string
  checked: boolean
  onChange: (v: boolean) => void
}) {
  return (
    <div className="flex items-center justify-between gap-4 py-3 border-b border-gray-50 last:border-0">
      <div>
        <p className="text-sm font-medium text-dark">{label}</p>
        {description && (
          <p className="text-xs text-text-secondary mt-0.5">{description}</p>
        )}
      </div>
      <button
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative h-6 w-11 rounded-full transition-colors duration-200 ${
          checked ? 'bg-primary' : 'bg-gray-200'
        }`}
      >
        <span
          className={`absolute top-0.5 left-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform duration-200 ${
            checked ? 'translate-x-5' : 'translate-x-0'
          }`}
        />
      </button>
    </div>
  )
}

export function SettingsPage() {
  const { toast } = useToast()
  const [settings, setSettings] = useState<SystemSettings>(MOCK_SETTINGS)
  const [saving, setSaving] = useState(false)

  const handleSave = async () => {
    setSaving(true)
    await new Promise((r) => setTimeout(r, 800))
    setSaving(false)
    toast('Configuración guardada (demostración)', 'success')
  }

  return (
    <div className="animate-fade-in max-w-2xl">
      <PageHeader
        title="Configuración"
        description="Configuración general del sistema."
      />

      <Alert variant="info" className="mb-4">
        Datos de demostración — la configuración se persistirá en Firestore cuando el backend esté
        disponible.
      </Alert>

      <Card className="mb-4">
        <CardHeader title="General" description={`Opciones del sistema ${APP_NAME}.`} />
        <div className="space-y-4">
          <Input
            label="Intervalo de actualización (segundos)"
            type="number"
            min={10}
            max={300}
            value={settings.refreshIntervalSeconds}
            onChange={(e) =>
              setSettings((s) => ({
                ...s,
                refreshIntervalSeconds: Number(e.target.value),
              }))
            }
            hint="Frecuencia de actualización de disponibilidad en el mapa."
          />
          <Input
            label="Zoom predeterminado del mapa"
            type="number"
            min={10}
            max={18}
            value={settings.mapDefaultZoom}
            onChange={(e) =>
              setSettings((s) => ({ ...s, mapDefaultZoom: Number(e.target.value) }))
            }
          />
          <Input
            label="Retención de datos (días)"
            type="number"
            min={30}
            max={365}
            value={settings.dataRetentionDays}
            onChange={(e) =>
              setSettings((s) => ({ ...s, dataRetentionDays: Number(e.target.value) }))
            }
            hint="Tiempo de conservación de registros históricos."
          />
        </div>
      </Card>

      <Card className="mb-4">
        <CardHeader title="Notificaciones y alertas" />
        <Toggle
          label="Notificaciones en la aplicación"
          description="Mostrar alertas y cambios de disponibilidad."
          checked={settings.notificationsEnabled}
          onChange={(v) => setSettings((s) => ({ ...s, notificationsEnabled: v }))}
        />
        <Toggle
          label="Alertas por correo electrónico"
          description="Enviar alertas críticas a administradores."
          checked={settings.emailAlertsEnabled}
          onChange={(v) => setSettings((s) => ({ ...s, emailAlertsEnabled: v }))}
        />
        <Toggle
          label="Modo contingencia"
          description="Permitir actualización manual cuando las cámaras fallen."
          checked={settings.contingencyModeEnabled}
          onChange={(v) => setSettings((s) => ({ ...s, contingencyModeEnabled: v }))}
        />
      </Card>

      <Button onClick={handleSave} loading={saving} className="gap-2">
        <Save className="h-4 w-4" />
        Guardar configuración
      </Button>
    </div>
  )
}
