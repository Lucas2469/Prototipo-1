import { useEffect, useState } from 'react'
import { Camera as CameraIcon, CheckCircle2, Film, Loader2, PenLine, RefreshCw, Search, ShieldCheck, Wifi, X } from 'lucide-react'
import { buildRtspUrl, candidatePaths, CAMERA_BRANDS, getBrand, guessBrand, hasEmbeddedCredentials, isValidCameraHost } from '../../core/cameraBrands'
import { detectorCommand } from '../../core/cameraSources'
import { DISCOVERY_LIMITS, troubleshoot } from '../../core/cameraTroubleshooting'
import { AgentSetupHelp } from './AgentSetupHelp'
import { DEFAULT_MODEL_KEY, getModel, modelsFor } from '../../core/models'
import { agentService, type DiscoveredCamera, type DiscoverResult, type ProbeResult } from '../../services/agent.service'
import { camerasService } from '../../services/cameras.service'
import type { Camera, Lane, SystemSettings } from '../../types'
import { cn } from '../../utils/cn'
import { Alert } from '../ui/Alert'
import { Badge } from '../ui/Badge'
import { Button } from '../ui/Button'
import { Input } from '../ui/Input'
import { Modal } from '../ui/Modal'
import { Select } from '../ui/Select'

type Method = 'search' | 'manual' | 'file'
type AgentState = 'checking' | 'ok' | 'missing'

interface Draft {
  protocol: 'rtsp' | 'http'
  brandId: string
  host: string
  port: string
  /** Ruta escrita a mano en «Opciones avanzadas» (vacía = la de la marca) */
  customPath: string
  user: string
  pass: string
  filePath: string
}

const EMPTY: Draft = { protocol: 'rtsp', brandId: 'hikvision', host: '', port: '554', customPath: '', user: 'admin', pass: '', filePath: '' }

interface AddCameraWizardProps {
  lanes: Lane[]
  settings: SystemSettings
  onClose: () => void
  onCreated: (camera: Camera) => void
}

/**
 * Asistente para agregar una cámara de seguridad, pensado para alguien sin conocimientos de redes:
 *  1. Elegir: buscar en la red (recomendado), escribir los datos o usar un video de prueba.
 *  2. Datos mínimos: marca, IP, usuario y contraseña (la ruta RTSP se completa sola).
 *  3. Prueba REAL de la conexión con el asistente local (abre el video y lee una imagen).
 *     Sin una prueba exitosa la cámara no se puede activar.
 *  4. Carril, zona, nombre y modelo. La contraseña se guarda SOLO en esta PC, nunca en la base de datos.
 */
export function AddCameraWizard({ lanes, settings, onClose, onCreated }: AddCameraWizardProps) {
  const [step, setStep] = useState(0)
  const [method, setMethod] = useState<Method>('search')
  const [draft, setDraft] = useState<Draft>(EMPTY)
  const [agent, setAgent] = useState<AgentState>('checking')
  const [discovery, setDiscovery] = useState<{ running: boolean; result?: DiscoverResult; error?: string }>({ running: false })
  const [probe, setProbe] = useState<{ state: 'idle' | 'testing' | 'done'; result?: ProbeResult }>({ state: 'idle' })
  const [name, setName] = useState('')
  const [zone, setZone] = useState('')
  const [laneId, setLaneId] = useState(lanes[0]?.id ?? '')
  const [modelKey, setModelKey] = useState(settings.defaultModelKey || DEFAULT_MODEL_KEY)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [created, setCreated] = useState<{ camera: Camera; credentials: 'saved' | 'not_needed' | 'failed' } | null>(null)

  const brand = getBrand(draft.brandId)
  const path = draft.customPath.trim() || (draft.protocol === 'rtsp' ? brand.rtspPaths[0] : '/')
  const builtUrl =
    method === 'file'
      ? draft.filePath.trim()
      : draft.protocol === 'rtsp'
        ? buildRtspUrl(draft.host, draft.port, path)
        : `http://${draft.host.trim()}${draft.port && draft.port !== '80' ? `:${draft.port}` : ''}${path.startsWith('/') ? path : `/${path}`}`
  const finalUrl = probe.result?.ok && probe.result.url ? probe.result.url : builtUrl
  const model = getModel(modelKey)

  const checkAgent = async () => {
    setAgent('checking')
    setAgent((await agentService.health()) ? 'ok' : 'missing')
  }
  useEffect(() => {
    void checkAgent()
  }, [])
  // Con el asistente abierto, un aviso cada 2 min evita que se cierre por inactividad mientras se configura;
  // si ya no responde (se cerró), se vuelve a mostrar el botón para abrirlo.
  useEffect(() => {
    if (agent !== 'ok') return
    const timer = window.setInterval(() => {
      void agentService.health().then((health) => {
        if (!health) setAgent('missing')
      })
    }, 120_000)
    return () => window.clearInterval(timer)
  }, [agent])
  // Mientras falte el asistente, se vuelve a buscar solo cada 3 s: al abrirlo, la pantalla sigue sin pulsar nada
  useEffect(() => {
    if (agent !== 'missing') return
    const timer = window.setInterval(() => {
      void agentService.health().then((health) => {
        if (health) setAgent('ok')
      })
    }, 3000)
    return () => window.clearInterval(timer)
  }, [agent])

  const choose = (next: Method) => {
    setMethod(next)
    setDraft(EMPTY)
    setProbe({ state: 'idle' })
    setStep(1)
  }

  const runDiscovery = async () => {
    setDiscovery({ running: true })
    try {
      setDiscovery({ running: false, result: await agentService.discover() })
    } catch (err) {
      setDiscovery({ running: false, error: err instanceof Error ? err.message : 'No se pudo buscar.' })
    }
  }

  const pickDiscovered = (camera: DiscoveredCamera) => {
    const url = new URL(camera.url.replace(/^rtsp:/, 'http:'))
    setDraft({
      ...EMPTY,
      protocol: camera.protocol,
      brandId: guessBrand(camera.name),
      host: camera.ip,
      port: String(camera.port),
      // HTTP: la ruta que respondió; RTSP: la deja vacía para que se prueben las de la marca
      customPath: camera.protocol === 'http' ? `${url.pathname}${url.search}` : '',
      user: camera.requiresAuth ? 'admin' : '',
    })
    setName(camera.name)
    setMethod('manual')
  }

  const detailsError = (): string => {
    if (method === 'file') return draft.filePath.trim() ? '' : 'Escriba la ruta del video de prueba.'
    if (!isValidCameraHost(draft.host)) return 'Escriba la IP de la cámara, por ejemplo 192.168.1.64 (sin rtsp:// ni barras).'
    if (hasEmbeddedCredentials(builtUrl)) return 'Escriba el usuario y la contraseña en sus casillas, no dentro de la dirección.'
    return ''
  }

  const runProbe = async () => {
    setProbe({ state: 'testing' })
    if (agent !== 'ok') {
      setProbe({ state: 'done', result: { ok: false, code: 'agent_missing', message: 'El asistente de cámaras no está abierto en esta PC.' } })
      return
    }
    try {
      const result = await agentService.probe({
        url: builtUrl,
        user: draft.user.trim(),
        pass: draft.pass,
        // Sin ruta escrita a mano, se prueban las rutas de la marca (y las comunes) hasta encontrar la buena
        paths: draft.protocol === 'rtsp' && !draft.customPath.trim() ? candidatePaths(draft.brandId) : undefined,
      })
      setProbe({ state: 'done', result })
    } catch (err) {
      setProbe({ state: 'done', result: { ok: false, code: 'agent_missing', message: err instanceof Error ? err.message : 'Sin respuesta del asistente.' } })
    }
  }

  // Entrar al paso de prueba la ejecuta sola (un clic menos)
  useEffect(() => {
    if (step === 2 && method !== 'file' && probe.state === 'idle') void runProbe()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const save = async () => {
    setError('')
    setSaving(true)
    try {
      const lane = lanes.find((l) => l.id === laneId)
      const camera = await camerasService.register({
        name: name.trim() || `Cámara ${draft.host || 'de prueba'} · ${lane?.name ?? ''}`,
        zone: zone.trim() || undefined,
        laneId,
        laneName: lane?.name ?? '',
        streamUrl: finalUrl,
        resolution: probe.result?.width ? `${probe.result.width}x${probe.result.height}` : undefined,
        connectionType: method === 'file' ? 'file' : draft.protocol === 'rtsp' ? 'rtsp' : 'ip',
        modelKey,
        username: method === 'file' ? undefined : draft.user.trim() || undefined,
        requiresPassword: method !== 'file' && !!draft.pass,
        source: 'python',
      })
      let credentials: 'saved' | 'not_needed' | 'failed' = 'not_needed'
      if (method !== 'file' && draft.pass) {
        try {
          await agentService.saveCredentials(camera.id, draft.user.trim(), draft.pass)
          credentials = 'saved'
        } catch {
          credentials = 'failed'
        }
      }
      setCreated({ camera, credentials })
      setStep(4)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar la cámara.')
    } finally {
      setSaving(false)
    }
  }

  const titles = ['¿Cómo agregamos la cámara?', 'Datos de la cámara', 'Prueba de conexión', 'Carril y nombre', 'Lista']
  const ok = probe.result?.ok === true

  return (
    <Modal open onClose={onClose} title="Agregar cámara" description={`Paso ${Math.min(step + 1, 4)} de 4 — ${titles[step]}`} size="lg">
      <div className="flex gap-1.5 mb-5" aria-hidden>
        {titles.slice(0, 4).map((title, index) => (
          <span key={title} className={cn('h-1 flex-1 rounded-full', index <= step ? 'bg-primary' : 'bg-border')} />
        ))}
      </div>

      {/* Paso 1 — método */}
      {step === 0 && (
        <div className="space-y-2">
          {(
            [
              { id: 'search', icon: Search, title: 'Buscar cámaras en mi red', badge: 'Recomendado', text: 'El sistema busca las cámaras conectadas al mismo router que esta PC. Solo hace falta el usuario y la contraseña de la cámara.' },
              { id: 'manual', icon: PenLine, title: 'Escribir los datos de la cámara', text: 'Si ya sabe la IP de la cámara (está en su app o en el router). Elige la marca y el sistema completa el resto.' },
              { id: 'file', icon: Film, title: 'Video de prueba (sin cámara)', text: 'Una grabación del estacionamiento para probar la detección. Para verla en el navegador use «Conectar cámara → Video de prueba».' },
            ] as const
          ).map((option) => (
            <button
              key={option.id}
              type="button"
              onClick={() => choose(option.id)}
              className="w-full flex items-start gap-3 p-3 rounded-lg border border-border text-left hover:border-primary hover:bg-primary/5 transition-colors"
            >
              <span className="h-9 w-9 rounded-lg bg-surface-muted text-primary flex items-center justify-center shrink-0">
                <option.icon className="h-5 w-5" />
              </span>
              <span className="min-w-0">
                <span className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-ink text-sm">{option.title}</span>
                  {'badge' in option && <Badge variant="success">{option.badge}</Badge>}
                </span>
                <span className="block text-xs text-text-secondary mt-0.5">{option.text}</span>
              </span>
            </button>
          ))}
          <p className="text-xs text-text-secondary pt-2">
            Compatibles: cámaras IP y grabadores (DVR/NVR) con RTSP u ONVIF, o con video HTTP/MJPEG, conectados por cable o Wi‑Fi a la misma red.
            Requisitos recomendados: docs/REQUISITOS-CAMARAS.md.
          </p>
        </div>
      )}

      {/* Paso 2 — búsqueda o datos */}
      {step === 1 && (
        <div className="space-y-4">
          {method !== 'file' && agent !== 'ok' && (
            <Alert variant={agent === 'checking' ? 'info' : 'warning'} title={agent === 'checking' ? 'Buscando el asistente de cámaras…' : 'Falta el asistente de cámaras en esta PC'}>
              {agent === 'missing' && <AgentSetupHelp onRetry={() => void checkAgent()} />}
            </Alert>
          )}

          {method === 'search' && agent === 'ok' && (
            <div className="space-y-3">
              <Button onClick={() => void runDiscovery()} loading={discovery.running}>
                <Search className="h-4 w-4" /> {discovery.result ? 'Buscar de nuevo' : 'Buscar cámaras'}
              </Button>
              {discovery.running && <p className="text-xs text-text-secondary">Revisando la red local (puede tardar hasta 30 segundos)…</p>}
              {discovery.error && <Alert variant="danger">{discovery.error}</Alert>}
              {discovery.result && (
                <>
                  <p className="text-xs text-text-secondary">
                    Se revisaron {discovery.result.scanned} direcciones en {discovery.result.networks.join(', ') || 'la red local'}.
                  </p>
                  {discovery.result.cameras.length === 0 ? (
                    <Alert variant="warning" title="No se encontró ninguna cámara">
                      <ul className="list-disc pl-5 space-y-1 text-sm">
                        {DISCOVERY_LIMITS.map((t) => (
                          <li key={t}>{t}</li>
                        ))}
                      </ul>
                      <Button size="sm" variant="outline" className="mt-2" onClick={() => setMethod('manual')}>
                        <PenLine className="h-3.5 w-3.5" /> Escribir la IP a mano
                      </Button>
                    </Alert>
                  ) : (
                    <ul className="divide-y divide-border border border-border rounded-lg">
                      {discovery.result.cameras.map((camera) => (
                        <li key={camera.id} className="flex items-center gap-3 p-3">
                          <Wifi className="h-4 w-4 text-primary shrink-0" />
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-medium text-ink">{camera.name}</span>
                            <span className="block text-xs text-text-secondary">
                              {camera.ip}:{camera.port} · {camera.protocol.toUpperCase()}
                              {camera.onvif ? ' · ONVIF' : ''}
                              {camera.requiresAuth ? ' · pide contraseña' : ''}
                            </span>
                          </span>
                          <Button size="sm" onClick={() => pickDiscovered(camera)}>Usar esta</Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </>
              )}
            </div>
          )}

          {method === 'manual' && (
            <div className="space-y-3">
              <div className="grid sm:grid-cols-2 gap-3">
                <Select
                  label="Marca de la cámara"
                  value={draft.brandId}
                  onChange={(e) => setDraft({ ...draft, brandId: e.target.value, port: String(getBrand(e.target.value).rtspPort), customPath: '' })}
                  options={CAMERA_BRANDS.map((b) => ({ value: b.id, label: b.label }))}
                />
                <Input label="IP de la cámara" value={draft.host} onChange={(e) => setDraft({ ...draft, host: e.target.value })} placeholder="192.168.1.64" />
              </div>
              {brand.note && <p className="text-xs text-text-secondary">{brand.note}</p>}
              <div className="grid sm:grid-cols-2 gap-3">
                <Input label="Usuario de la cámara" value={draft.user} onChange={(e) => setDraft({ ...draft, user: e.target.value })} autoComplete="off" />
                <Input
                  label="Contraseña de la cámara"
                  type="password"
                  value={draft.pass}
                  onChange={(e) => setDraft({ ...draft, pass: e.target.value })}
                  autoComplete="new-password"
                  hint="Se guarda solo en esta PC (cifrada en Windows), nunca en la base de datos."
                />
              </div>
              <details className="rounded-lg border border-border p-3">
                <summary className="text-sm font-medium text-ink cursor-pointer">Opciones avanzadas</summary>
                <div className="grid sm:grid-cols-3 gap-3 mt-3">
                  <Select
                    label="Protocolo"
                    value={draft.protocol}
                    onChange={(e) => setDraft({ ...draft, protocol: e.target.value as Draft['protocol'], port: e.target.value === 'rtsp' ? '554' : '80' })}
                    options={[
                      { value: 'rtsp', label: 'RTSP (recomendado)' },
                      { value: 'http', label: 'HTTP / MJPEG' },
                    ]}
                  />
                  <Input label="Puerto" value={draft.port} onChange={(e) => setDraft({ ...draft, port: e.target.value })} />
                  <Input
                    label="Ruta del video"
                    value={draft.customPath}
                    onChange={(e) => setDraft({ ...draft, customPath: e.target.value })}
                    placeholder={draft.protocol === 'rtsp' ? brand.rtspPaths[0] : '/video.mjpg'}
                    hint="Déjela vacía para que el sistema pruebe las rutas conocidas."
                  />
                </div>
              </details>
            </div>
          )}

          {method === 'file' && (
            <Input
              label="Ruta del video de prueba"
              value={draft.filePath}
              onChange={(e) => setDraft({ ...draft, filePath: e.target.value })}
              placeholder="parking_test.mp4"
              hint="Relativa a la carpeta vision\ de la PC donde corre el detector, o una ruta completa."
            />
          )}

          {(method !== 'search') && detailsError() && draft.host + draft.filePath !== '' && (
            <p className="text-xs text-danger">{detailsError()}</p>
          )}

          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(0)}>Atrás</Button>
            {method !== 'search' && (
              <Button
                onClick={() => {
                  setProbe({ state: 'idle' })
                  setStep(method === 'file' ? 3 : 2)
                }}
                disabled={!!detailsError() || (method !== 'file' && agent !== 'ok')}
              >
                {method === 'file' ? 'Continuar' : 'Probar conexión'}
              </Button>
            )}
          </div>
        </div>
      )}

      {/* Paso 3 — prueba real */}
      {step === 2 && (
        <div className="space-y-4">
          {probe.state === 'testing' && (
            <Alert variant="info" title="Probando la conexión…">
              <span className="flex items-center gap-2 text-sm">
                <Loader2 className="h-4 w-4 animate-spin" /> Abriendo el video de la cámara{draft.protocol === 'rtsp' && !draft.customPath ? ' y buscando la ruta correcta' : ''}. Puede tardar hasta un minuto.
              </span>
            </Alert>
          )}
          {probe.state === 'done' && probe.result && (
            ok ? (
              <Alert variant="success" title="La cámara respondió con video">
                <ul className="text-sm space-y-0.5">
                  <li>Dirección: <code className="font-mono text-xs break-all">{probe.result.url}</code></li>
                  {!!probe.result.width && <li>Resolución: {probe.result.width}×{probe.result.height}</li>}
                  {!!probe.result.fps && <li>Cuadros por segundo: {probe.result.fps}</li>}
                  {probe.result.codec && <li>Formato: {probe.result.codec}</li>}
                </ul>
                {(probe.result.hints ?? []).map((hint) => (
                  <p key={hint} className="text-xs mt-2 text-warning">⚠ {hint}</p>
                ))}
              </Alert>
            ) : (
              <Alert variant="danger" title="No se pudo conectar">
                <p className="text-sm">{probe.result.message}</p>
                <p className="text-xs font-semibold mt-2">Qué hacer:</p>
                <ul className="list-disc pl-5 text-sm space-y-1">
                  {troubleshoot(probe.result.code).map((t) => (
                    <li key={t}>{t}</li>
                  ))}
                </ul>
              </Alert>
            )
          )}
          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(1)}>Corregir datos</Button>
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => void runProbe()} loading={probe.state === 'testing'}>
                <RefreshCw className="h-4 w-4" /> Probar otra vez
              </Button>
              <Button onClick={() => setStep(3)} disabled={!ok}>Continuar</Button>
            </div>
          </div>
          {!ok && probe.state === 'done' && (
            <p className="text-xs text-text-secondary">Sin una prueba exitosa la cámara no se puede activar: así se evita registrar cámaras que no envían video.</p>
          )}
        </div>
      )}

      {/* Paso 4 — carril, zona, nombre y modelo */}
      {step === 3 && (
        <div className="space-y-4">
          <Input label="Nombre de la cámara" value={name} onChange={(e) => setName(e.target.value)} placeholder="Cámara Heroínas Norte" />
          <Input
            label="Zona que cubre (opcional)"
            value={zone}
            onChange={(e) => setZone(e.target.value)}
            placeholder="Fila A, Entrada, Planta baja…"
            hint="Use el mismo nombre de zona que en los cajones. Si dos cámaras ven los mismos cajones, la detección combina las dos lecturas."
          />
          <Select label="Carril que monitorea" value={laneId} onChange={(e) => setLaneId(e.target.value)} options={lanes.map((lane) => ({ value: lane.id, label: lane.name }))} />
          <Select
            label="Modelo de detección"
            value={modelKey}
            onChange={(e) => setModelKey(e.target.value)}
            options={modelsFor('python', modelKey).map((m) => ({ value: m.key, label: m.label }))}
            hint={model.description}
          />
          {error && (
            <Alert variant="danger">
              <span className="flex items-center gap-2"><X className="h-4 w-4" /> {error}</span>
            </Alert>
          )}
          <div className="flex justify-between gap-3">
            <Button variant="ghost" onClick={() => setStep(method === 'file' ? 1 : 2)}>Atrás</Button>
            <Button onClick={() => void save()} loading={saving} disabled={!laneId}>
              <CameraIcon className="h-4 w-4" /> Guardar cámara
            </Button>
          </div>
        </div>
      )}

      {/* Listo */}
      {step === 4 && created && (
        <div className="space-y-4">
          <Alert variant="success" title="Cámara registrada">
            <span className="flex items-center gap-2 text-sm"><CheckCircle2 className="h-4 w-4" /> El siguiente paso es dibujar sus cajones en «Mapeo de espacios».</span>
          </Alert>
          {created.credentials === 'saved' && (
            <p className="text-sm text-text-secondary flex items-start gap-2">
              <ShieldCheck className="h-4 w-4 text-success shrink-0 mt-0.5" />
              La contraseña quedó guardada solo en esta PC. No se subió a la base de datos.
            </p>
          )}
          {created.credentials === 'failed' && (
            <Alert variant="warning">No se pudo guardar la contraseña en esta PC (¿se cerró el asistente?). Vuelva a probar la conexión desde la página de la cámara.</Alert>
          )}
          <div>
            <p className="text-xs text-text-secondary mb-1">Para analizar esta cámara con el detector de Python, en PowerShell desde la carpeta vision:</p>
            <pre className="p-2 rounded-lg bg-surface-muted text-xs overflow-x-auto text-ink whitespace-pre-wrap break-all">
              {detectorCommand({
                streamUrl: created.camera.streamUrl,
                connectionType: created.camera.connectionType,
                laneId: created.camera.laneId,
                cameraId: created.camera.id,
                modelWeights: model.weights,
                confidenceThreshold: settings.confidenceThreshold,
                overlapThreshold: settings.overlapThreshold,
              })}
            </pre>
          </div>
          <div className="flex justify-end">
            <Button onClick={() => onCreated(created.camera)}>Ir al mapeo de espacios</Button>
          </div>
        </div>
      )}
    </Modal>
  )
}
