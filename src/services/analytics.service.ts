/**
 * Análisis de datos y reportes (perfil, módulo 5.6).
 * Lee la colección `occupancyHistory`, que alimentan las detecciones.
 */

import { collection, getDocs, query, where } from 'firebase/firestore'
import {
  averageOccupancyByLane,
  demandByHour,
  filterSamples,
  occupancyHeatmap,
  peakHours,
} from '../core/occupancy'
import { MISPLACED_LABELS } from '../core/vision'
import type {
  Camera,
  Lane,
  MisplacedType,
  MisplacedVehicleReport,
  OccupancySample,
  ReportType,
  SystemAlert,
} from '../types'
import { formatDate } from '../utils/cn'
import { COLLECTIONS, USE_MOCK, requireDb } from './firestore.helpers'
import { mockStore } from './mock.store'

export interface ReportData {
  title: string
  description: string
  periodLabel: string
  lanesLabel: string
  generatedAt: string
  kpis: { label: string; value: string }[]
  columns: string[]
  rows: (string | number)[][]
  recommendations: string[]
  chart: { label: string; value: number }[]
  chartLabel: string
}

export const REPORT_TYPES: { type: ReportType; title: string; description: string }[] = [
  {
    type: 'executive',
    title: 'Resumen para la toma de decisiones',
    description: 'Indicadores clave y recomendaciones por carril para la administración.',
  },
  {
    type: 'occupancy',
    title: 'Tasa de ocupación promedio por carril',
    description: 'Porcentaje de espacios utilizados respecto de la capacidad en el período.',
  },
  {
    type: 'demand',
    title: 'Horas de mayor demanda',
    description: 'Ocupación promedio por hora del día e identificación de horas pico.',
  },
  {
    type: 'availability',
    title: 'Disponibilidad por día y franja horaria',
    description: 'Porcentaje de espacios libres según el día de la semana y la franja.',
  },
  {
    type: 'incidents',
    title: 'Incidencias de cámaras y vehículos mal estacionados',
    description: 'Fallas de conexión y reportes informativos generados por visión artificial.',
  },
]

const DAYS = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb']
const BANDS = [
  { label: 'Mañana (08:00–12:00)', from: 8, to: 12 },
  { label: 'Mediodía (12:00–14:00)', from: 12, to: 14 },
  { label: 'Tarde (14:00–18:00)', from: 14, to: 18 },
  { label: 'Noche (18:00–21:00)', from: 18, to: 21 },
]

export const analyticsService = {
  /** Historial de ocupación de los últimos `days` días */
  async getHistory(days = 30): Promise<OccupancySample[]> {
    if (USE_MOCK) return [...mockStore.get('history')]

    const from = new Date(Date.now() - days * 86400000).toISOString()
    const database = requireDb()
    const snap = await getDocs(
      query(collection(database, COLLECTIONS.history), where('hourStart', '>=', from)),
    )
    return snap.docs.map((d) => ({ ...(d.data() as OccupancySample), id: d.id }))
  },
}

export interface BuildReportInput {
  type: ReportType
  periodDays: number
  laneIds: string[]
  lanes: Lane[]
  samples: OccupancySample[]
  misplaced: MisplacedVehicleReport[]
  alerts: SystemAlert[]
  cameras: Camera[]
}

export function buildReport(input: BuildReportInput): ReportData {
  const meta = REPORT_TYPES.find((r) => r.type === input.type)!
  const lanes = input.lanes.filter((l) => input.laneIds.includes(l.id))
  const samples = filterSamples(input.samples, input.laneIds, input.periodDays)
  const since = Date.now() - input.periodDays * 86400000
  const avgByLane = averageOccupancyByLane(samples)
  const hours = demandByHour(samples)
  const overall = samples.length
    ? Math.round(samples.reduce((acc, s) => acc + s.occupancyPct, 0) / samples.length)
    : 0
  const peak = peakHours(samples, 1)[0]

  const misplaced = input.misplaced.filter(
    (r) => input.laneIds.includes(r.laneId) && new Date(r.detectedAt).getTime() >= since,
  )
  const cameraAlerts = input.alerts.filter(
    (a) => a.cameraId && a.laneId && input.laneIds.includes(a.laneId) && new Date(a.createdAt).getTime() >= since,
  )

  const base = {
    title: meta.title,
    description: meta.description,
    periodLabel: `Últimos ${input.periodDays} días`,
    lanesLabel:
      lanes.length === input.lanes.length ? 'Todos los carriles' : lanes.map((l) => l.name).join(', '),
    generatedAt: new Date().toISOString(),
  }

  const lanePeak = (laneId: string) => {
    const p = peakHours(samples.filter((s) => s.laneId === laneId), 1)[0]
    return p ? `${p.hour} (${p.occupancy}%)` : '—'
  }

  switch (input.type) {
    case 'occupancy': {
      const rows = lanes
        .map((l) => [
          l.name,
          l.totalSpaces,
          avgByLane[l.id] ?? 0,
          lanePeak(l.id),
          Math.round((l.totalSpaces * (100 - (avgByLane[l.id] ?? 0))) / 100),
        ])
        .sort((a, b) => Number(b[2]) - Number(a[2]))
      return {
        ...base,
        kpis: [
          { label: 'Ocupación promedio general', value: `${overall}%` },
          { label: 'Carril más demandado', value: rows[0] ? `${rows[0][0]} (${rows[0][2]}%)` : '—' },
          {
            label: 'Carril con menor uso',
            value: rows.length ? `${rows[rows.length - 1][0]} (${rows[rows.length - 1][2]}%)` : '—',
          },
        ],
        columns: ['Carril', 'Espacios', 'Ocupación promedio (%)', 'Hora pico', 'Espacios libres promedio'],
        rows,
        recommendations: [],
        chart: rows.map((r) => ({ label: String(r[0]).replace('Carril ', ''), value: Number(r[2]) })),
        chartLabel: 'Ocupación promedio (%)',
      }
    }

    case 'demand': {
      const sorted = [...hours].sort((a, b) => b.occupancy - a.occupancy)
      const valley = sorted[sorted.length - 1]
      return {
        ...base,
        kpis: [
          { label: 'Hora de mayor demanda', value: peak ? `${peak.hour} (${peak.occupancy}%)` : '—' },
          { label: 'Hora de menor demanda', value: valley ? `${valley.hour} (${valley.occupancy}%)` : '—' },
          { label: 'Horas con demanda alta (≥80%)', value: String(hours.filter((h) => h.occupancy >= 80).length) },
        ],
        columns: ['Hora', 'Ocupación promedio (%)', 'Disponibilidad promedio (%)', 'Nivel de demanda'],
        rows: hours.map((h) => [h.hour, h.occupancy, h.available, level(h.occupancy)]),
        recommendations: [],
        chart: hours.map((h) => ({ label: h.hour, value: h.occupancy })),
        chartLabel: 'Ocupación promedio (%)',
      }
    }

    case 'availability': {
      const heat = occupancyHeatmap(samples)
      const rows = BANDS.map((band) => {
        const cells = [1, 2, 3, 4, 5, 6, 0].map((day) => {
          const values: number[] = []
          for (let h = band.from; h < band.to; h++) {
            const value = heat[`${day}-${h}`]
            if (value !== undefined) values.push(100 - value)
          }
          return values.length ? Math.round(values.reduce((a, b) => a + b, 0) / values.length) : '—'
        })
        return [band.label, ...cells]
      })
      return {
        ...base,
        kpis: [
          { label: 'Disponibilidad promedio', value: `${100 - overall}%` },
          { label: 'Franja más crítica', value: peak ? peak.hour : '—' },
          { label: 'Carriles analizados', value: String(lanes.length) },
        ],
        columns: ['Franja', ...[1, 2, 3, 4, 5, 6, 0].map((d) => `${DAYS[d]} (% libre)`)],
        rows,
        recommendations: [],
        chart: hours.map((h) => ({ label: h.hour, value: h.available })),
        chartLabel: 'Disponibilidad promedio (%)',
      }
    }

    case 'incidents': {
      const rows: (string | number)[][] = [
        ...cameraAlerts.map((a) => [
          formatDate(a.createdAt),
          input.lanes.find((l) => l.id === a.laneId)?.name ?? '—',
          'Falla de cámara',
          a.message,
          statusLabel(a.status),
        ]),
        ...misplaced.map((r) => [
          formatDate(r.detectedAt),
          r.laneName,
          'Vehículo mal estacionado',
          `${MISPLACED_LABELS[r.type as MisplacedType] ?? r.type} · espacio ${r.spaceLabel}`,
          statusLabel(r.status),
        ]),
      ].sort((a, b) => String(b[0]).localeCompare(String(a[0])))

      const cams = input.cameras.filter((c) => input.laneIds.includes(c.laneId))
      const online = cams.filter((c) => c.status === 'online').length
      return {
        ...base,
        kpis: [
          { label: 'Fallas de cámara', value: String(cameraAlerts.length) },
          { label: 'Vehículos mal estacionados', value: String(misplaced.length) },
          { label: 'Reportes pendientes', value: String(misplaced.filter((r) => r.status === 'pending').length) },
          { label: 'Cámaras en línea', value: `${online}/${cams.length}` },
        ],
        columns: ['Fecha', 'Carril', 'Tipo', 'Detalle', 'Estado'],
        rows,
        recommendations: [
          'Los reportes de vehículos mal estacionados tienen carácter informativo y no constituyen infracciones de tránsito formales.',
        ],
        chart: lanes.map((l) => ({
          label: l.name.replace('Carril ', ''),
          value:
            misplaced.filter((r) => r.laneId === l.id).length +
            cameraAlerts.filter((a) => a.laneId === l.id).length,
        })),
        chartLabel: 'Incidencias',
      }
    }

    case 'executive':
    default: {
      const recommendations: string[] = []
      const rows = lanes.map((l) => {
        const avg = avgByLane[l.id] ?? 0
        const incidents = misplaced.filter((r) => r.laneId === l.id).length
        const failures = cameraAlerts.filter((a) => a.laneId === l.id).length
        let advice = 'Operación dentro de parámetros normales.'
        if (avg >= 80) {
          const alternative = lanes
            .filter((o) => o.id !== l.id && (avgByLane[o.id] ?? 100) < 60)
            .sort((a, b) => (avgByLane[a.id] ?? 0) - (avgByLane[b.id] ?? 0))[0]
          advice = `Demanda alta sostenida: redirigir conductores${alternative ? ` hacia ${alternative.name}` : ' hacia carriles cercanos'} en horas pico.`
        } else if (avg < 40) {
          advice = 'Baja utilización: difundir su disponibilidad y revisar horarios de atención.'
        }
        if (failures >= 2) advice += ' Revisar conectividad e instalación de la cámara.'
        if (incidents >= 3) advice += ' Reforzar la señalización de los espacios delimitados.'
        return [l.name, `${avg}%`, lanePeak(l.id), incidents, failures, advice]
      })

      const high = lanes.filter((l) => (avgByLane[l.id] ?? 0) >= 80)
      const low = lanes.filter((l) => (avgByLane[l.id] ?? 0) < 40)
      if (peak) {
        recommendations.push(
          `La franja de ${peak.hour} concentra la mayor demanda (${peak.occupancy}% de ocupación promedio).`,
        )
      }
      if (high.length) {
        recommendations.push(
          `${high.length} carril(es) superan el 80% de ocupación promedio: priorizar la difusión de alternativas a los conductores.`,
        )
      }
      if (low.length) {
        recommendations.push(
          `${low.length} carril(es) presentan uso inferior al 40%: evaluar la redistribución de espacios o la difusión del servicio.`,
        )
      }
      if (misplaced.length) {
        recommendations.push(
          `Se registraron ${misplaced.length} reportes de vehículos mal estacionados para apoyo a la gestión interna.`,
        )
      }
      if (cameraAlerts.length) {
        recommendations.push(
          `Se registraron ${cameraAlerts.length} fallas de cámara; mantener operativo el panel de contingencia manual.`,
        )
      }

      return {
        ...base,
        kpis: [
          { label: 'Ocupación promedio', value: `${overall}%` },
          { label: 'Hora pico', value: peak ? peak.hour : '—' },
          { label: 'Espacios monitoreados', value: String(lanes.reduce((acc, l) => acc + l.totalSpaces, 0)) },
          { label: 'Incidencias', value: String(misplaced.length + cameraAlerts.length) },
        ],
        columns: ['Carril', 'Ocupación promedio', 'Hora pico', 'Mal estacionados', 'Fallas de cámara', 'Recomendación'],
        rows,
        recommendations,
        chart: lanes.map((l) => ({
          label: l.name.replace('Carril ', ''),
          value: avgByLane[l.id] ?? 0,
        })),
        chartLabel: 'Ocupación promedio (%)',
      }
    }
  }
}

function level(pct: number): string {
  if (pct >= 80) return 'Alta'
  if (pct >= 50) return 'Media'
  return 'Baja'
}

function statusLabel(status: string): string {
  const labels: Record<string, string> = {
    pending: 'Pendiente',
    acknowledged: 'Reconocida',
    resolved: 'Resuelto',
    reviewed: 'Revisado',
  }
  return labels[status] ?? status
}

export function reportToCsv(report: ReportData): string {
  const escape = (value: string | number) => {
    const text = String(value)
    return /[",;\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
  }
  const lines: (string | number)[][] = [
    [report.title],
    [`Período: ${report.periodLabel}`],
    [`Carriles: ${report.lanesLabel}`],
    [`Generado: ${formatDate(report.generatedAt)}`],
    [],
    ...report.kpis.map((k) => [k.label, k.value]),
    [],
    report.columns,
    ...report.rows,
    ...(report.recommendations.length
      ? [[], ['Recomendaciones'], ...report.recommendations.map((r) => [r])]
      : []),
  ]
  return lines.map((row) => row.map(escape).join(';')).join('\n')
}
