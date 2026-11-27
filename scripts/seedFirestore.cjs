/**
 * Script de siembra (seed) para Firestore — versión CommonJS.
 *
 * El paquete "firebase" (SDK modular) resuelve de forma distinta según el
 * tipo de módulo: en ESM puro de Node a veces no encuentra el archivo
 * correcto (error ERR_MODULE_NOT_FOUND), pero con require() (CommonJS)
 * sí resuelve bien. Por eso este script usa .cjs y require() en vez de import.
 *
 * Siembra: carriles, espacios (con su región de interés para la detección por
 * espacio), cámaras y la configuración del sistema.
 *
 * REQUISITOS ANTES DE CORRERLO:
 *  1. Tener un archivo .env en la raíz con las 6 variables VITE_FIREBASE_*.
 *  2. Que las reglas de Firestore permitan la escritura (modo de prueba, o
 *     inicia sesión como admin_sistema antes de restringirlas). Después de
 *     sembrar, despliega las reglas definitivas:
 *         firebase deploy --only firestore:rules
 *
 * CÓMO CORRERLO (desde la raíz del proyecto):
 *
 *     node scripts/seedFirestore.cjs
 */

const { readFileSync } = require('node:fs')
const { resolve } = require('node:path')
const { initializeApp } = require('firebase/app')
const { getFirestore, doc, writeBatch } = require('firebase/firestore')

const envPath = resolve(__dirname, '..', '.env')

function loadEnv(path) {
  const content = readFileSync(path, 'utf-8')
  const env = {}
  for (const line of content.split('\n')) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq === -1) continue
    env[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim()
  }
  return env
}

let env
try {
  env = loadEnv(envPath)
} catch {
  console.error(
    `No se pudo leer ${envPath}. Crea el archivo .env con tus credenciales de Firebase antes de sembrar datos.`,
  )
  process.exit(1)
}

const firebaseConfig = {
  apiKey: env.VITE_FIREBASE_API_KEY,
  authDomain: env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: env.VITE_FIREBASE_APP_ID,
}

if (!firebaseConfig.apiKey || !firebaseConfig.projectId) {
  console.error('Faltan variables VITE_FIREBASE_* en tu .env. Revisa el archivo antes de continuar.')
  process.exit(1)
}

const app = initializeApp(firebaseConfig)
const db = getFirestore(app)

const now = new Date().toISOString()

/**
 * Distribuye las regiones de interés sobre el fotograma.
 * Misma lógica que autoDistributeRois() en src/core/vision.ts: es el punto de
 * partida del mapeo, que luego se ajusta desde la app (Cámaras → Mapeo).
 */
function autoDistributeRois(count) {
  if (count <= 0) return []
  const rows = count > 8 ? 2 : 1
  const perRow = Math.ceil(count / rows)
  const marginX = 0.04
  const gap = 0.012
  const w = (1 - marginX * 2 - gap * (perRow - 1)) / perRow
  const rowTops = rows === 1 ? [0.5] : [0.3, 0.64]
  const h = rows === 1 ? 0.3 : 0.26
  const round = (n) => Math.round(n * 1000) / 1000

  return Array.from({ length: count }, (_, i) => {
    const row = Math.floor(i / perRow)
    const col = i % perRow
    return { x: round(marginX + col * (w + gap)), y: rowTops[row], w: round(w), h }
  })
}

const LANES = [
  {
    id: 'lane-001',
    name: 'Carril Av. Heroínas',
    address: 'Av. Heroínas entre Ayacucho y Lanza',
    latitude: -17.3928,
    longitude: -66.1569,
    status: 'active',
    ratePerHour: 3.5,
    currency: 'BOB',
    schedules: [
      { day: 'Lun-Vie', open: '08:00', close: '20:00' },
      { day: 'Sáb', open: '09:00', close: '14:00' },
    ],
    cameraId: 'cam-001',
    cameraName: 'Cámara Heroínas Norte',
    spaces: [
      'occupied', 'available', 'available', 'occupied', 'occupied', 'available',
      'occupied', 'camera_offline', 'available', 'occupied', 'available', 'occupied',
    ],
  },
  {
    id: 'lane-002',
    name: 'Carril Calle Ravelo',
    address: 'Calle Ravelo, zona central',
    latitude: -17.3945,
    longitude: -66.1582,
    status: 'active',
    ratePerHour: 3.0,
    currency: 'BOB',
    schedules: [{ day: 'Lun-Dom', open: '07:00', close: '22:00' }],
    cameraId: 'cam-002',
    cameraName: 'Cámara Ravelo',
    spaces: [
      'occupied', 'occupied', 'available', 'occupied', 'occupied',
      'available', 'occupied', 'occupied',
    ],
  },
  {
    id: 'lane-003',
    name: 'Carril Av. América',
    address: 'Av. América esquina Petatera',
    latitude: -17.391,
    longitude: -66.1545,
    status: 'contingency',
    ratePerHour: 4.0,
    currency: 'BOB',
    schedules: [{ day: 'Lun-Vie', open: '08:00', close: '18:00' }],
    spaces: Array.from({ length: 10 }, () => 'unknown'),
  },
  {
    id: 'lane-004',
    name: 'Carril Calle España',
    address: 'Calle España, Cercado',
    latitude: -17.396,
    longitude: -66.1595,
    status: 'active',
    ratePerHour: 2.5,
    currency: 'BOB',
    schedules: [{ day: 'Lun-Sáb', open: '08:00', close: '19:00' }],
    cameraId: 'cam-004',
    cameraName: 'Cámara España',
    spaces: ['occupied', 'available', 'available', 'occupied', 'available', 'available'],
  },
]

const SETTINGS = {
  refreshIntervalSeconds: 30,
  notificationsEnabled: true,
  emailAlertsEnabled: false,
  contingencyModeEnabled: true,
  mapDefaultZoom: 15,
  dataRetentionDays: 90,
  confidenceThreshold: 0.45,
  overlapThreshold: 0.35,
  proximityRadiusMeters: 300,
  // Desviación máxima antes de reportar un vehículo torcido. Solo se aplica
  // con modelos de caja orientada (yolo26n-obb): ver src/core/models.ts.
  angleToleranceDeg: 25,
  defaultModelKey: 'yolo26n',
}

async function seed() {
  const batch = writeBatch(db)
  let cameraCount = 0

  for (const laneDef of LANES) {
    const { spaces: spaceStatuses, cameraName, ...laneFields } = laneDef
    const available = spaceStatuses.filter((s) => s === 'available').length
    const occupied = spaceStatuses.filter((s) => s === 'occupied').length
    const rois = autoDistributeRois(spaceStatuses.length)

    batch.set(doc(db, 'lanes', laneDef.id), {
      ...laneFields,
      totalSpaces: spaceStatuses.length,
      availableSpaces: available,
      occupiedSpaces: occupied,
      updatedAt: now,
    })

    spaceStatuses.forEach((status, i) => {
      const spaceId = `sp-${laneDef.id}-${String(i + 1).padStart(2, '0')}`
      batch.set(doc(db, 'spaces', spaceId), {
        id: spaceId,
        laneId: laneDef.id,
        number: i + 1,
        label: String(i + 1).padStart(2, '0'),
        status,
        lastUpdated: now,
        source: 'vision',
        // Región de interés: permite la detección por espacio en vez del
        // conteo simple. Se ajusta luego desde la app con el video real.
        roi: rois[i],
        ...(laneDef.cameraId ? { cameraId: laneDef.cameraId } : {}),
      })
    })

    if (laneDef.cameraId) {
      cameraCount++
      batch.set(doc(db, 'cameras', laneDef.cameraId), {
        id: laneDef.cameraId,
        name: cameraName,
        laneId: laneDef.id,
        laneName: laneDef.name,
        status: 'unknown',
        processingStatus: 'Cámara de ejemplo: reemplácela con «Agregar cámara»',
        // Dirección de ejemplo (sin contraseña); la cámara real se agrega con el asistente
        streamUrl: 'rtsp://192.168.1.64/Streaming/Channels/101',
        connectionType: 'rtsp',
        resolution: '1280x720',
        model: 'YOLO26n · vehículos (rápido, recomendado)',
        modelKey: 'yolo26n',
        source: 'python',
        detectedSpaces: spaceStatuses.length,
        lastConnection: now,
        diagnostics: { framesProcessed: 0, lastHeartbeat: now, precision: 0.92 },
      })
    }
  }

  batch.set(doc(db, 'settings', 'system'), SETTINGS)

  await batch.commit()

  const totalSpaces = LANES.reduce((acc, lane) => acc + lane.spaces.length, 0)
  console.log(
    `Listo: ${LANES.length} carriles, ${totalSpaces} espacios (con región de interés) y ${cameraCount} cámaras sembrados en Firestore (proyecto: ${firebaseConfig.projectId}).`,
  )
  console.log('Configuración del sistema creada en settings/system.')
  console.log('')
  console.log('Siguientes pasos:')
  console.log('  1. Ajusta el mapeo de cada cámara en la app: Cámaras -> (cámara) -> Mapeo de espacios.')
  console.log('  2. Despliega las reglas de seguridad: firebase deploy --only firestore:rules')
  process.exit(0)
}

seed().catch((err) => {
  console.error('Error al sembrar Firestore:', err)
  process.exit(1)
})
