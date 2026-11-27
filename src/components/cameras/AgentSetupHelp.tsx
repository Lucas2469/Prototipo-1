import { Download, Play, RefreshCw } from 'lucide-react'
import { Button } from '../ui/Button'

/** Dirección del paquete (lo arma vision/empaquetar_asistente.py y lo publica Firebase Hosting) */
export const AGENT_DOWNLOAD_URL = '/descargas/asistente-camaras.zip'
/** Enlace que registra el instalador en Windows: abre el asistente (que se cierra solo tras 15 min sin uso) */
export const AGENT_LAUNCH_URL = 'estacionamiento-asistente://abrir'

/**
 * Qué hacer cuando la web no encuentra el asistente local. Una página web no puede abrir programas por su
 * cuenta: con el asistente instalado, el botón «Abrir asistente» usa el enlace que registró el instalador
 * (el navegador pide confirmación). La pantalla que lo usa vuelve a buscarlo sola cada pocos segundos.
 */
export function AgentSetupHelp({ onRetry }: { onRetry?: () => void }) {
  return (
    <div className="space-y-3 text-sm">
      <p>
        Para buscar y probar cámaras hace falta el <strong>asistente de cámaras</strong> en esta PC (Windows). No queda
        encendido siempre: se abre desde aquí y se cierra solo tras 15 minutos sin uso.
      </p>
      <div className="flex flex-wrap gap-2">
        <a
          href={AGENT_LAUNCH_URL}
          className="inline-flex items-center gap-2 h-9 px-3 rounded-lg bg-primary text-on-primary text-sm font-medium hover:bg-primary-dark"
        >
          <Play className="h-4 w-4" /> Abrir asistente
        </a>
        {onRetry && (
          <Button size="sm" variant="outline" onClick={onRetry}>
            <RefreshCw className="h-3.5 w-3.5" /> Volver a buscar
          </Button>
        )}
      </div>
      <p className="text-xs opacity-80">
        El navegador preguntará si abrir «estacionamiento-asistente»: acepte (puede marcar que lo permita siempre). Si no pasa
        nada, todavía no está instalado:
      </p>
      <details className="rounded-lg border border-border/60 p-3">
        <summary className="cursor-pointer font-medium">Primera vez en esta PC: instalarlo</summary>
        <ol className="list-decimal pl-5 space-y-1 mt-2">
          <li>Descargue el asistente con el botón de abajo.</li>
          <li>Descomprima el archivo: clic derecho → <strong>Extraer todo</strong>.</li>
          <li>
            Doble clic en <strong>instalar.bat</strong>. Si falta Python, ofrece instalarlo. Si Windows avisa «Windows
            protegió su PC»: <em>Más información → Ejecutar de todas formas</em>.
          </li>
          <li>Vuelva aquí: esta pantalla lo detecta sola en unos segundos.</li>
        </ol>
        <a
          href={AGENT_DOWNLOAD_URL}
          download
          className="mt-3 inline-flex items-center gap-2 h-9 px-3 rounded-lg border border-border text-sm font-medium hover:bg-surface-muted"
        >
          <Download className="h-4 w-4" /> Descargar asistente (Windows)
        </a>
        <p className="text-xs opacity-80 mt-2">
          ¿Tiene la carpeta del proyecto? Basta con <code>vision\instalar-asistente.bat</code>.
        </p>
      </details>
    </div>
  )
}
