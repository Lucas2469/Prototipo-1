/** Conservación de los reportes de mal estacionamiento (incluyen capturas que pueden mostrar placas y personas). */

/** Plazo propuesto por defecto; el responsable debe fijar el definitivo en la política (src/config/legal.ts) */
export const DEFAULT_RETENTION_DAYS = 30

/** Reportes detectados hace más de `days` días (los que deberían eliminarse) */
export function expiredReports<T extends { detectedAt: string }>(reports: T[], days: number, now: Date = new Date()): T[] {
  if (!Number.isFinite(days) || days < 1) return []
  const limit = now.getTime() - days * 24 * 60 * 60 * 1000
  return reports.filter((r) => {
    const at = Date.parse(r.detectedAt)
    return Number.isFinite(at) && at < limit
  })
}
