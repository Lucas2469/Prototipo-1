import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { AppLogo } from '../../components/layout/AppLogo'
import { Alert } from '../../components/ui/Alert'
import { LEGAL_VERSION, hasPlaceholders } from '../../config/legal'
import { useDocumentTitle } from '../../hooks/useDocumentTitle'

/** Marco común de las páginas legales: legible, imprimible y con la versión vigente */
export function LegalLayout({ title, children }: { title: string; children: ReactNode }) {
  useDocumentTitle(title)
  return (
    <div className="min-h-dvh bg-surface-muted">
      <header className="border-b border-border bg-surface px-4 py-3">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-4">
          <AppLogo size="sm" />
          <nav aria-label="Documentos legales" className="flex flex-wrap gap-x-4 gap-y-1 text-sm">
            <Link to="/privacidad" className="text-primary hover:underline">Privacidad</Link>
            <Link to="/terminos" className="text-primary hover:underline">Términos</Link>
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-3xl px-4 py-8">
        <article className="legal-text rounded-2xl bg-surface p-5 sm:p-8 text-sm leading-relaxed text-ink shadow-sm">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="mt-1 text-xs text-text-secondary">Versión {LEGAL_VERSION}</p>
          {hasPlaceholders() && (
            <Alert variant="warning" className="mt-4">
              Borrador: faltan los datos del responsable (los textos entre corchetes). Deben completarse, y conviene que
              un abogado revise este documento, antes de usar el sistema con personas reales.
            </Alert>
          )}
          <div className="mt-6 space-y-6 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:mb-2 [&_ul]:list-disc [&_ul]:pl-5 [&_ul]:space-y-1 [&_p+p]:mt-2 [&_table]:w-full [&_td]:border [&_td]:border-border [&_td]:p-2 [&_td]:align-top [&_th]:border [&_th]:border-border [&_th]:p-2 [&_th]:text-left">
            {children}
          </div>
        </article>
        <p className="mt-6 text-center text-sm">
          <Link to="/" className="text-primary hover:underline">← Volver al inicio</Link>
        </p>
      </main>
    </div>
  )
}
