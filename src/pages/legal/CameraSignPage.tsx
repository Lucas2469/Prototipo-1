import { Link } from 'react-router-dom'
import { LEGAL_PARTY, hasPlaceholders } from '../../config/legal'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'

/** Cartel imprimible de videovigilancia para colocar en cada zona con cámaras (política, punto 10). */
export function CameraSignPage() {
  useDocumentTitle('Cartel de videovigilancia')
  const p = LEGAL_PARTY
  const site = typeof window !== 'undefined' ? `${window.location.origin}/privacidad` : '/privacidad'
  return (
    <div className="min-h-dvh bg-white text-black p-4 sm:p-8">
      <div className="mx-auto max-w-2xl print:hidden mb-4 flex flex-wrap items-center gap-3 text-sm">
        <button onClick={() => window.print()} className="h-10 px-4 rounded-lg bg-black text-white font-medium">
          Imprimir cartel
        </button>
        <Link to="/privacidad" className="underline">Volver a la política</Link>
        {hasPlaceholders() && (
          <span className="text-red-700">Faltan los datos del responsable (texto entre corchetes): complételos antes de imprimir.</span>
        )}
      </div>
      <section className="mx-auto max-w-2xl border-8 border-black rounded-3xl p-8 text-center" aria-label="Cartel">
        <p className="text-6xl" aria-hidden="true">📷</p>
        <h1 className="mt-4 text-4xl font-black uppercase tracking-wide">Zona videovigilada</h1>
        <p className="mt-4 text-xl font-semibold">Cámaras para medir la ocupación de los espacios de estacionamiento</p>
        <ul className="mt-6 space-y-2 text-lg text-left">
          <li>• No se graba video: la imagen se analiza y se descarta.</li>
          <li>• No hay reconocimiento facial ni lectura de placas.</li>
          <li>• Responsable: <strong>{p.responsible}</strong></li>
          <li>• Consultas y pedidos sobre sus datos: <strong>{p.contactEmail}</strong></li>
        </ul>
        <p className="mt-6 text-base">Más información: {site}</p>
      </section>
    </div>
  )
}
