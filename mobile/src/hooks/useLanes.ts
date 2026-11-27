import { useEffect, useState } from 'react'
import { collection, onSnapshot } from 'firebase/firestore'
import { DEMO_LANES } from '../lib/demoLanes'
import { getDb, isFirebaseConfigured } from '../lib/firebase'
import type { Lane } from '../types'

export interface LanesState {
  lanes: Lane[]
  loading: boolean
  demo: boolean
  error: string | null
}

/** Carriles en tiempo real desde Firestore (la misma base que el sistema web) o ejemplos si no hay Firebase. */
export function useLanes(): LanesState {
  const [state, setState] = useState<LanesState>({ lanes: [], loading: true, demo: !isFirebaseConfigured, error: null })

  useEffect(() => {
    const db = getDb()
    if (!db) {
      setState({ lanes: DEMO_LANES, loading: false, demo: true, error: null })
      return
    }
    return onSnapshot(
      collection(db, 'lanes'),
      (snap) =>
        setState({
          lanes: snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Lane, 'id'>) })),
          loading: false,
          demo: false,
          error: null,
        }),
      () => setState((s) => ({ ...s, loading: false, error: 'No se pudieron leer los carriles. Revisa tu conexión.' })),
    )
  }, [])

  return state
}
