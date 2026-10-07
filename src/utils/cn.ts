import { clsx, type ClassValue } from 'clsx'
import { twMerge } from 'tailwind-merge'

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}

export function formatCurrency(amount: number, currency = 'BOB'): string {
  return new Intl.NumberFormat('es-BO', {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
  }).format(amount)
}

export function formatDate(date: unknown): string {
  // Acepta un string ISO (lo normal), pero también es tolerante con un
  // Firestore Timestamp mal serializado (objeto con .toDate() o .seconds)
  // para que un valor inesperado nunca tumbe toda la pantalla — solo
  // muestra "—" en vez de lanzar un error sin manejar.
  let parsed: Date
  if (date instanceof Date) {
    parsed = date
  } else if (
    date &&
    typeof date === 'object' &&
    'toDate' in date &&
    typeof (date as { toDate: unknown }).toDate === 'function'
  ) {
    parsed = (date as { toDate: () => Date }).toDate()
  } else if (
    date &&
    typeof date === 'object' &&
    'seconds' in date &&
    typeof (date as { seconds: unknown }).seconds === 'number'
  ) {
    parsed = new Date((date as { seconds: number }).seconds * 1000)
  } else if (typeof date === 'string' || typeof date === 'number') {
    parsed = new Date(date)
  } else {
    return '—'
  }

  if (Number.isNaN(parsed.getTime())) return '—'

  return new Intl.DateTimeFormat('es-BO', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(parsed)
}

export function formatPercent(value: number): string {
  return `${Math.round(value)}%`
}

export function getDistanceKm(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const R = 6371
  const dLat = ((lat2 - lat1) * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) ** 2
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))
}

export function formatDistance(km: number): string {
  if (km < 1) return `${Math.round(km * 1000)} m`
  return `${km.toFixed(1)} km`
}

/** "hace 5 min", "hace 2 h"… para estados que cambian seguido */
export function formatRelative(date: string | undefined): string {
  if (!date) return '—'
  const time = new Date(date).getTime()
  if (Number.isNaN(time)) return '—'
  const diff = Date.now() - time
  const seconds = Math.round(diff / 1000)
  if (seconds < 10) return 'justo ahora'
  if (seconds < 60) return `hace ${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `hace ${minutes} min`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return `hace ${hours} h`
  return formatDate(date)
}

/** Descarga un archivo generado en el navegador (exportación de reportes) */
export function downloadFile(filename: string, content: string, mime = 'text/csv;charset=utf-8') {
  // El BOM permite que Excel abra el CSV con tildes correctamente
  const parts = mime.startsWith('text/csv') ? ['\uFEFF', content] : [content]
  const blob = new Blob(parts, { type: mime })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}
