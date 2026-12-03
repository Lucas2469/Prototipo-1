import { useState } from 'react'
import { Router } from 'lucide-react'
import { LOCAL_CAMERA_PRESETS, buildLocalCameraUrl, isValidHost } from '../../core/cameraUrls'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Select } from '../ui/Select'

/** Arma la URL de una cámara de seguridad de la red local sin saber rutas de memoria. */
export function LocalCameraForm({ onUse, disabled }: { onUse: (url: string) => void; disabled?: boolean }) {
  const [presetId, setPresetId] = useState(LOCAL_CAMERA_PRESETS[0].id)
  const [host, setHost] = useState('')
  const [port, setPort] = useState('')
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [path, setPath] = useState('')
  const preset = LOCAL_CAMERA_PRESETS.find((p) => p.id === presetId)!
  const hostError = host && !isValidHost(host) ? 'Escribe solo la IP, por ejemplo 192.168.1.20' : undefined

  const apply = () => {
    const built = buildLocalCameraUrl({
      presetId,
      host,
      port: port ? Number(port) : undefined,
      user,
      pass,
      customPath: path,
    })
    if (built) onUse(built.url)
  }

  return (
    <details className="mt-4 rounded-2xl bg-ink/4 ring-1 ring-inset ring-ink/8 p-4 group">
      <summary className="flex cursor-pointer items-center gap-2 text-sm font-medium text-ink">
        <Router className="h-4 w-4 text-primary" aria-hidden="true" />
        Cámara de seguridad en mi red local (HTTP / MJPEG)
      </summary>
      <div className="mt-4 grid gap-3 sm:grid-cols-2">
        <Select
          label="Tipo de cámara"
          value={presetId}
          onChange={(e) => setPresetId(e.target.value)}
          options={LOCAL_CAMERA_PRESETS.map((p) => ({ value: p.id, label: p.label }))}
          hint={preset.note}
          disabled={disabled}
        />
        <Input label="Dirección IP" placeholder="192.168.1.20" value={host} onChange={(e) => setHost(e.target.value)} error={hostError} disabled={disabled} inputMode="decimal" />
        <Input label="Puerto (opcional)" placeholder={String(preset.port)} value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ''))} disabled={disabled} inputMode="numeric" />
        {presetId === 'custom' && (
          <Input label="Ruta" placeholder="/video.mjpg" value={path} onChange={(e) => setPath(e.target.value)} disabled={disabled} />
        )}
        <Input label="Usuario (si lo pide)" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" disabled={disabled} />
        <Input label="Contraseña (si la pide)" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" disabled={disabled} />
      </div>
      <p className="mt-3 text-xs text-text-secondary">
        La PC y la cámara deben estar en la misma red. Si tu cámara solo ofrece RTSP (rtsp://…), conviértela a MJPEG con una
        herramienta como go2rtc o usa el script de Python.
      </p>
      <div className="mt-3">
        <Button size="sm" onClick={apply} disabled={disabled || !isValidHost(host)}>
          Usar esta dirección
        </Button>
      </div>
    </details>
  )
}
