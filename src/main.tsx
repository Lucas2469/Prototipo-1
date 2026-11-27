import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.tsx'
import { ErrorBoundary } from './components/ErrorBoundary.tsx'

// Tras publicar una versión nueva, una pestaña abierta con la versión anterior pide archivos que ya
// no existen. En ese caso se recarga una sola vez para cargar la versión vigente.
window.addEventListener('vite:preloadError', (event) => {
  event.preventDefault()
  try {
    const key = 'reloaded-after-update'
    if (sessionStorage.getItem(key)) return
    sessionStorage.setItem(key, '1')
    window.location.reload()
  } catch {
    window.location.reload()
  }
})

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
)
