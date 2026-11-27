import { useEffect } from 'react'
import { APP_NAME } from '../config/app'

/** Pone el título de la pestaña ("Pantalla · Nombre de la app"). Las pantallas privadas lo hace AppShell. */
export function useDocumentTitle(title: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_NAME}` : APP_NAME
  }, [title])
}
