import { useEffect, useState } from 'react'
import type { GeolocationState } from '../types'

export function useGeolocation(enabled = true): GeolocationState {
  const [state, setState] = useState<GeolocationState>({
    latitude: null,
    longitude: null,
    accuracy: null,
    loading: enabled,
    error: null,
    permission: 'unknown',
  })

  useEffect(() => {
    if (!enabled) {
      setState((s) => ({ ...s, loading: false }))
      return
    }

    if (!navigator.geolocation) {
      setState((s) => ({
        ...s,
        loading: false,
        error: 'Geolocalización no soportada en este navegador.',
      }))
      return
    }

    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((result) => {
        setState((s) => ({ ...s, permission: result.state }))
      })
      .catch(() => {})

    const watchId = navigator.geolocation.watchPosition(
      (position) => {
        setState({
          latitude: position.coords.latitude,
          longitude: position.coords.longitude,
          accuracy: position.coords.accuracy,
          loading: false,
          error: null,
          permission: 'granted',
        })
      },
      (error) => {
        const messages: Record<number, string> = {
          1: 'Permiso de ubicación denegado.',
          2: 'No se pudo obtener la ubicación.',
          3: 'Tiempo de espera agotado al obtener ubicación.',
        }
        setState((s) => ({
          ...s,
          loading: false,
          error: messages[error.code] ?? 'Error de geolocalización.',
          permission: error.code === 1 ? 'denied' : s.permission,
        }))
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 30000 },
    )

    return () => navigator.geolocation.clearWatch(watchId)
  }, [enabled])

  return state
}
