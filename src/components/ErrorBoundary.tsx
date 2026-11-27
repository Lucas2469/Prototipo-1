import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  error: Error | null
}

/**
 * Red de seguridad general: si algún componente lanza un error de render sin
 * capturar (por ejemplo, un valor inesperado que venga de Firestore), React
 * por defecto desmonta TODO el árbol y la pantalla se queda en negro sin
 * ninguna pista visible. Este boundary evita eso: muestra un mensaje y un
 * botón para recargar, en vez de dejar la app sin interfaz.
 */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { error: null }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Error no manejado en la interfaz:', error, info.componentStack)
  }

  render() {
    if (this.state.error) {
      return (
        <div className="min-h-dvh flex items-center justify-center bg-surface px-4">
          <div className="max-w-md text-center space-y-3">
            <h1 className="text-lg font-semibold text-ink">Ocurrió un problema al mostrar esta pantalla</h1>
            <p className="text-sm text-text-secondary">
              {this.state.error.message || 'Error desconocido.'}
            </p>
            <button
              type="button"
              onClick={() => {
                this.setState({ error: null })
                window.location.reload()
              }}
              className="inline-flex items-center justify-center rounded-lg bg-primary text-on-primary px-4 py-2 text-sm font-medium hover:bg-primary-dark transition-colors"
            >
              Recargar
            </button>
          </div>
        </div>
      )
    }

    return this.props.children
  }
}
