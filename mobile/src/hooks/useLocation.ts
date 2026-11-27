import { useCallback, useEffect, useState } from 'react'
import * as Location from 'expo-location'
import type { LatLng } from '../types'

export function useLocation() {
  const [position, setPosition] = useState<LatLng | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)

  const locate = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const { status } = await Location.requestForegroundPermissionsAsync()
      if (status !== Location.PermissionStatus.GRANTED) {
        setError('Permite la ubicación en los ajustes del celular para ver los carriles más cercanos.')
        return
      }
      // Primero una posición rápida (última conocida) y luego la actual
      const last = await Location.getLastKnownPositionAsync()
      if (last) setPosition({ latitude: last.coords.latitude, longitude: last.coords.longitude })
      const current = await Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.Balanced })
      setPosition({ latitude: current.coords.latitude, longitude: current.coords.longitude })
    } catch {
      setError('No se pudo obtener tu ubicación. Activa el GPS e inténtalo de nuevo.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void locate()
  }, [locate])

  return { position, error, loading, retry: locate }
}
