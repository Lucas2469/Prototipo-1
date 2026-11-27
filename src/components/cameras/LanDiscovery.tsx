import { useState } from 'react'
import { Loader2, Radar, Video } from 'lucide-react'
import { agentService, type DiscoveredCamera } from '../../services/agent.service'
import { Alert } from '../ui/Alert'
import { AgentSetupHelp } from './AgentSetupHelp'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'

type Phase = 'idle' | 'checking' | 'offline' | 'scanning' | 'done' | 'error'

const KIND_LABEL: Record<DiscoveredCamera['kind'], string> = {
  mjpeg: 'Video en vivo',
  snapshot: 'Foto continua',
  rtsp: 'Cámara de seguridad (RTSP)',
  unknown: 'Cámara',
}

function CameraRow({ camera, onUse }: { camera: DiscoveredCamera; onUse: (url: string, name: string) => void }) {
  const [user, setUser] = useState('')
  const [pass, setPass] = useState('')
  const [path, setPath] = useState(camera.paths?.[0] ?? '')

  const [error, setError] = useState('')
  const use = async () => {
    const resolved: DiscoveredCamera =
      camera.protocol === 'rtsp' ? { ...camera, url: `rtsp://${camera.ip}:${camera.port}${path}` } : camera
    setError('')
    try {
      onUse(await agentService.openStream(resolved, user, pass), camera.name)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'El asistente no pudo abrir la cámara.')
    }
  }

  return (
    <li className="rounded-xl neu-raised-xs bg-surface p-3">
      <div className="flex flex-wrap items-center gap-3">
        <Video className="h-5 w-5 text-primary shrink-0" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink truncate">{camera.name}</p>
          <p className="text-xs text-text-secondary">
            {KIND_LABEL[camera.kind]} · {camera.ip}:{camera.port}
            {camera.onvif ? ' · ONVIF' : ''}
            {camera.requiresAuth ? ' · pide usuario y contraseña' : ''}
          </p>
        </div>
        <Button size="sm" onClick={() => void use()} disabled={camera.requiresAuth && !user}>
          Usar esta cámara
        </Button>
      </div>
      {camera.requiresAuth && (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <Input label="Usuario" value={user} onChange={(e) => setUser(e.target.value)} autoComplete="off" />
          <Input label="Contraseña" type="password" value={pass} onChange={(e) => setPass(e.target.value)} autoComplete="off" />
          {camera.paths && (
            <div className="flex flex-col gap-1.5">
              <label className="text-sm font-medium text-ink" htmlFor={`path-${camera.id}`}>Modelo de cámara</label>
              <select
                id={`path-${camera.id}`}
                value={path}
                onChange={(e) => setPath(e.target.value)}
                className="h-10 px-3 rounded-lg border border-border bg-surface text-sm text-ink"
              >
                {camera.paths.map((p) => (
                  <option key={p} value={p}>{p}</option>
                ))}
              </select>
            </div>
          )}
        </div>
      )}
      {error && <p className="mt-2 text-sm text-danger" role="alert">{error}</p>}
    </li>
  )
}

/** "Buscar cámaras en mi red": un clic, sin saber IPs. Necesita el asistente local abierto. */
export function LanDiscovery({ disabled, onUse }: { disabled?: boolean; onUse: (url: string, name: string) => void }) {
  const [phase, setPhase] = useState<Phase>('idle')
  const [cameras, setCameras] = useState<DiscoveredCamera[]>([])
  const [info, setInfo] = useState('')

  const search = async () => {
    setPhase('checking')
    const health = await agentService.health()
    if (!health) {
      setPhase('offline')
      return
    }
    setPhase('scanning')
    try {
      const result = await agentService.discover()
      setCameras(result.cameras)
      setInfo(`Se revisaron ${result.scanned} direcciones en ${(result.tookMs / 1000).toFixed(0)} s.`)
      setPhase('done')
    } catch {
      setPhase('error')
    }
  }

  return (
    <section className="mt-4 rounded-2xl neu-inset-sm bg-surface-muted/40 p-4" aria-labelledby="lan-title">
      <div className="flex flex-wrap items-center gap-3">
        <Radar className="h-5 w-5 text-primary" aria-hidden="true" />
        <h3 id="lan-title" className="font-medium text-ink flex-1">Buscar cámaras en mi red</h3>
        <Button size="sm" onClick={search} disabled={disabled || phase === 'checking' || phase === 'scanning'}>
          {phase === 'checking' || phase === 'scanning' ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Buscando…
            </>
          ) : (
            'Buscar'
          )}
        </Button>
      </div>
      <p className="mt-1 text-sm text-text-secondary">
        Encuentra solas las cámaras de seguridad (IP, DVR/NVR) conectadas a la misma red.
      </p>

      <div aria-live="polite">
        {phase === 'offline' && (
          <Alert variant="warning" className="mt-3" title="Falta el asistente de cámaras en esta PC">
            <AgentSetupHelp onRetry={() => void search()} />
          </Alert>
        )}
        {phase === 'error' && (
          <Alert variant="danger" className="mt-3">La búsqueda falló o tardó demasiado. Revisa la red e inténtalo otra vez.</Alert>
        )}
        {phase === 'done' && (
          <div className="mt-3">
            <p className="text-xs text-text-secondary mb-2">{info}</p>
            {cameras.length === 0 ? (
              <Alert variant="info">
                No se encontraron cámaras. Comprueba que estén encendidas y en la misma red Wi‑Fi o cable que esta computadora.
                Si aún no aparece, escribe su IP a mano (está en la app de la cámara o en la lista de equipos del router).
              </Alert>
            ) : (
              <ul className="space-y-2">
                {cameras.map((c) => (
                  <CameraRow key={c.id} camera={c} onUse={onUse} />
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </section>
  )
}
