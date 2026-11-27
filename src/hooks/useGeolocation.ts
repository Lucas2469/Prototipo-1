import { useCallback, useEffect, useState } from 'react'
import { describeGeoError } from '../core/geoErrors'
import type { GeolocationState } from '../types'

export interface GeolocationControls extends GeolocationState {
  /** Pista de qué hacer cuando hay error */
  hint: string | null
  /** Vuelve a pedir la ubicación (úsalo desde un clic del usuario) */
  retry: () => void
}

/**
 * Ubicación del usuario. Primero pide una posición rápida (baja precisión: Wi‑Fi/IP),
 * que en una PC responde casi siempre, y luego sigue observando con mayor precisión.
 */
export function useGeolocation(enabled = true): GeolocationControls {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState<GeolocationState & { hint: string | null }>({
    latitude: null,
    longitude: null,
    accuracy: null,
    loading: enabled,
    error: null,
    hint: null,
    permission: 'unknown',
  })

  const retry = useCallback(() => {
    setState((s) => ({ ...s, loading: true, error: null, hint: null }))
    setAttempt((n) => n + 1)
  }, [])

  useEffect(() => {
    if (!enabled) {
      setState((s) => ({ ...s, loading: false }))
      return
    }
    const fail = (code: number | 'insecure' | 'unsupported') => {
      const info = describeGeoError(code)
      setState((s) => ({
        ...s,
        loading: false,
        error: info.message,
        hint: info.hint,
        permission: code === 1 ? 'denied' : s.permission,
      }))
    }
    if (!navigator.geolocation) return fail('unsupported')
    if (typeof window !== 'undefined' && window.isSecureContext === false) return fail('insecure')

    let cancelled = false
    let watchId: number | null = null

    navigator.permissions
      ?.query({ name: 'geolocation' })
      .then((r) => !cancelled && setState((s) => ({ ...s, permission: r.state })))
      .catch(() => {})

    const ok = (p: GeolocationPosition) => {
      if (cancelled) return
      setState({
        latitude: p.coords.latitude,
        longitude: p.coords.longitude,
        accuracy: p.coords.accuracy,
        loading: false,
        error: null,
        hint: null,
        permission: 'granted',
      })
    }

    const startWatch = () => {
      if (cancelled) return
      watchId = navigator.geolocation.watchPosition(ok, () => {}, {
        enableHighAccuracy: true,
        timeout: 30000,
        maximumAge: 15000,
      })
    }

    // 1) Posición rápida y aproximada
    navigator.geolocation.getCurrentPosition(
      (p) => {
        ok(p)
        startWatch()
      },
      (e) => {
        if (cancelled) return
        if (e.code === 1) return fail(1)
        // 2) Segundo intento con alta precisión (GPS)
        navigator.geolocation.getCurrentPosition(
          (p) => {
            ok(p)
            startWatch()
          },
          (e2) => !cancelled && fail(e2.code),
          { enableHighAccuracy: true, timeout: 15000, maximumAge: 60000 },
        )
      },
      { enableHighAccuracy: false, timeout: 8000, maximumAge: 5 * 60 * 1000 },
    )

    return () => {
      cancelled = true
      if (watchId !== null) navigator.geolocation.clearWatch(watchId)
    }
  }, [enabled, attempt])

  return { ...state, retry }
}
