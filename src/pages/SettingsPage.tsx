import { useEffect, useId, useState } from 'react'
import { Database, Save, ShieldAlert } from 'lucide-react'
import { PageHeader } from '../components/layout/Header'
import { Alert } from '../components/ui/Alert'
import { Button } from '../components/ui/Button'
import { Card, CardHeader } from '../components/ui/Card'
import { Input } from '../components/ui/Input'
import { ConfirmDialog } from '../components/ui/Modal'
import { Select } from '../components/ui/Select'
import { Toggle } from '../components/ui/Toggle'
import { isFirebaseConfigured } from '../config/firebase'
import { getModel, modelsFor } from '../core/models'
import { useToast } from '../contexts/ToastContext'
import { useSettings } from '../hooks/useLiveData'
import { mockStore } from '../services/mock.store'
import { settingsService } from '../services/settings.service'
import type { SystemSettings } from '../types'

function Range({
  label,
  hint,
  value,
  min,
  max,
  step,
  format,
  onChange,
}: {
  label: string
  hint?: string
  value: number
  min: number
  max: number
  step: number
  format: (value: number) => string
  onChange: (value: number) => void
}) {
  const id = useId()
  return (
    <div>
      <div className="flex items-center justify-between">
        <label htmlFor={id} className="text-sm font-medium text-ink">{label}</label>
        <span className="text-sm font-semibold text-primary tabular-nums">{format(value)}</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full mt-2 accent-primary"
        id={id}
        aria-valuetext={format(value)}
        aria-describedby={hint ? `${id}-hint` : undefined}
      />
      {hint && <p id={`${id}-hint`} className="text-xs text-text-secondary">{hint}</p>}
    </div>
  )
}

export function SettingsPage() {
  const { toast } = useToast()
  const settings = useSettings()
  const [draft, setDraft] = useState<SystemSettings>(settings)
  const [saving, setSaving] = useState(false)
  const [confirmReset, setConfirmReset] = useState(false)

  useEffect(() => setDraft(settings), [settings])

  const set = <K extends keyof SystemSettings>(key: K, value: SystemSettings[K]) =>
    setDraft((current) => ({ ...current, [key]: value }))

  const dirty = JSON.stringify(draft) !== JSON.stringify(settings)

  const save = async () => {
    setSaving(true)
    try {
      await settingsService.update({
        ...draft,
        refreshIntervalSeconds: Math.min(300, Math.max(5, Math.round(draft.refreshIntervalSeconds || 30))),
      })
      toast('Configuración guardada.', 'success')
    } catch (error) {
      toast(error instanceof Error ? error.message : 'No se pudo guardar la configuración.', 'error')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="animate-fade-in max-w-3xl">
      <PageHeader title="Configuración" description="Parámetros generales de la plataforma." />

      <Alert
        variant={isFirebaseConfigured ? 'success' : 'info'}
        title={isFirebaseConfigured ? 'Firebase conectado' : 'Modo demostración'}
        className="mb-4"
      >
        {isFirebaseConfigured
          ? 'La autenticación y los datos se guardan en Firebase (Authentication + Firestore).'
          : 'Sin variables VITE_FIREBASE_* en .env: los datos se guardan solo en este navegador.'}
      </Alert>

      <Card className="mb-4">
        <CardHeader
          title="Visión artificial"
          description="Parámetros que usan el detector de Python y la detección del navegador."
        />
        <div className="space-y-5">
          <Range
            label="Confianza mínima de detección"
            hint="Las detecciones por debajo de este valor se descartan."
            value={draft.confidenceThreshold}
            min={0.1}
            max={0.95}
            step={0.05}
            format={(v) => v.toFixed(2)}
            onChange={(v) => set('confidenceThreshold', v)}
          />
          <Range
            label="Solapamiento mínimo vehículo–espacio"
            hint="Parte del espacio que debe cubrir el vehículo para marcarlo ocupado."
            value={draft.overlapThreshold}
            min={0.1}
            max={0.9}
            step={0.05}
            format={(v) => `${Math.round(v * 100)}%`}
            onChange={(v) => set('overlapThreshold', v)}
          />
          <Range
            label="Tolerancia de inclinación"
            hint="Cuánto puede desviarse el vehículo del ángulo del cajón antes de reportarlo como torcido. Solo se aplica con modelos de caja orientada (YOLOv8-OBB)."
            value={draft.angleToleranceDeg}
            min={5}
            max={60}
            step={5}
            format={(v) => `${v}°`}
            onChange={(v) => set('angleToleranceDeg', v)}
          />
          <Input
            label="Minutos quieto antes de reportar «mal estacionado»"
            type="number"
            min={0.5}
            max={60}
            step={0.5}
            value={draft.misplacedDwellMinutes ?? 3}
            onChange={(e) => set('misplacedDwellMinutes', Math.max(0.5, Number(e.target.value) || 3))}
            hint="Un auto que entra o sale se mueve; solo el que se queda quieto y mal puesto durante este tiempo se reporta."
          />
          <Input
            label="Intervalo de actualización (segundos)"
            type="number"
            min={5}
            max={300}
            value={draft.refreshIntervalSeconds}
            onChange={(e) => set('refreshIntervalSeconds', Number(e.target.value))}
            hint="Cada cuánto escribe el detector en la base de datos."
          />
          <Select
            label="Modelo sugerido para cámaras nuevas"
            value={draft.defaultModelKey}
            options={modelsFor('python', draft.defaultModelKey).map((model) => ({ value: model.key, label: model.label }))}
            onChange={(e) => set('defaultModelKey', e.target.value)}
            hint={getModel(draft.defaultModelKey).description}
          />
        </div>
      </Card>

      <Card className="mb-4">
        <CardHeader title="Notificaciones y mapa" />
        <Toggle
          label="Notificaciones del sistema"
          description="Avisos de disponibilidad, cámaras y vehículos mal estacionados."
          checked={draft.notificationsEnabled}
          onChange={(v) => set('notificationsEnabled', v)}
        />
        <Toggle
          label="Alertas por correo electrónico"
          description="Requiere configurar un servicio de correo (pendiente)."
          checked={draft.emailAlertsEnabled}
          onChange={(v) => set('emailAlertsEnabled', v)}
        />
        <Toggle
          label="Modo contingencia habilitado"
          description="Permite que los administradores actualicen espacios a mano."
          checked={draft.contingencyModeEnabled}
          onChange={(v) => set('contingencyModeEnabled', v)}
        />
        <Toggle
          label="Confirmar la maqueta automáticamente"
          description="Si el barrido de la cámara o del video termina completo y limpio, la maqueta se confirma sola y el sistema pasa a vigilar eventos. Apágalo para revisarla antes."
          checked={draft.autoConfirmMap !== false}
          onChange={(v) => set('autoConfirmMap', v)}
        />
        <div className="mt-3 space-y-5">
          <Range
            label="Radio para avisos de proximidad"
            value={draft.proximityRadiusMeters}
            min={100}
            max={1000}
            step={50}
            format={(v) => `${v} m`}
            onChange={(v) => set('proximityRadiusMeters', v)}
          />
          <Input
            label="Zoom inicial del mapa"
            type="number"
            min={10}
            max={18}
            value={draft.mapDefaultZoom}
            onChange={(e) => set('mapDefaultZoom', Number(e.target.value))}
          />
        </div>
      </Card>

      <div className="flex flex-wrap gap-3 mb-8">
        <Button onClick={save} loading={saving} disabled={!dirty}>
          <Save className="h-4 w-4" />
          Guardar configuración
        </Button>
        {dirty && (
          <Button variant="outline" onClick={() => setDraft(settings)}>
            Descartar cambios
          </Button>
        )}
      </div>

      <Card className="mb-4">
        <CardHeader title="Seguridad de la base de datos" />
        <div className="flex items-start gap-3 text-sm text-text-secondary">
          <ShieldAlert className="h-5 w-5 text-danger shrink-0 mt-0.5" />
          <div>
            <p className="text-ink font-medium">Reglas de Firestore</p>
            <p className="mt-1">
              El repositorio incluye <code className="font-mono text-xs">firestore.rules</code> con
              lectura pública de carriles y espacios, y escritura solo para administradores
              autenticados. Despliégalas con:
            </p>
            <pre className="mt-2 p-2 rounded-lg bg-surface-muted text-xs overflow-x-auto">
              firebase deploy --only firestore:rules
            </pre>
          </div>
        </div>
      </Card>

      {!isFirebaseConfigured && (
        <Card>
          <CardHeader title="Datos de demostración" />
          <p className="text-sm text-text-secondary mb-4">
            Restablece carriles, espacios, cámaras y notificaciones de prueba a su estado inicial.
          </p>
          <Button variant="danger" onClick={() => setConfirmReset(true)}>
            <Database className="h-4 w-4" />
            Restablecer datos de demostración
          </Button>
        </Card>
      )}

      <ConfirmDialog
        open={confirmReset}
        onClose={() => setConfirmReset(false)}
        onConfirm={() => {
          mockStore.reset()
          setConfirmReset(false)
          toast('Datos de demostración restablecidos.', 'success')
        }}
        title="Restablecer datos"
        message="Se perderán los cambios hechos en este navegador. ¿Deseas continuar?"
        confirmLabel="Restablecer"
      />
    </div>
  )
}
