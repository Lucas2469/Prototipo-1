/**
 * Script de siembra (seed) para Firestore — versión CommonJS.
 *
 * El paquete "firebase" (SDK modular) resuelve de forma distinta según el
 * tipo de módulo: en ESM puro de Node a veces no encuentra el archivo
 * correcto (error ERR_MODULE_NOT_FOUND), pero con require() (CommonJS)
 * sí resuelve bien. Por eso este script usa .cjs y require() en vez de
 * import.
 *
 * REQUISITOS ANTES DE CORRERLO:
 *  1. Tener un archivo .env en la raíz del proyecto con las 6 variables
 *     VITE_FIREBASE_* ya completas (el mismo .env que usa la app).
 *  2. Que las reglas de Firestore permitan escritura sin autenticación,
 *     aunque sea temporalmente (ver scripts/seedFirestore.js para el
 *     bloque de reglas de ejemplo). Después de sembrar, vuelve a
 *     restringirlas.
 *
 * CÓMO CORRERLO (desde la raíz del proyecto, con Node ya instalado):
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
    const key = trimmed.slice(0, eq).trim()
    const value = trimmed.slice(eq + 1).trim()
    env[key] = value
  }
  return env
}

let env
try {
  env = loadEnv(envPath)
} catch {
  console.error(`No se pudo leer ${envPath}. Crea el archivo .env con tus credenciales de Firebase antes de sembrar datos.`)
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
    spaces: ['occupied', 'available', 'available', 'occupied', 'available', 'available'],
  },
]

async function seed() {
  const batch = writeBatch(db)

  for (const laneDef of LANES) {
    const { spaces: spaceStatuses, ...laneFields } = laneDef
    const available = spaceStatuses.filter((s) => s === 'available').length
    const occupied = spaceStatuses.filter((s) => s === 'occupied').length

    const laneRef = doc(db, 'lanes', laneDef.id)
    batch.set(laneRef, {
      ...laneFields,
      totalSpaces: spaceStatuses.length,
      availableSpaces: available,
      occupiedSpaces: occupied,
      updatedAt: now,
    })

    spaceStatuses.forEach((status, i) => {
      const spaceId = `sp-${laneDef.id}-${String(i + 1).padStart(2, '0')}`
      const spaceRef = doc(db, 'spaces', spaceId)
      batch.set(spaceRef, {
        id: spaceId,
        laneId: laneDef.id,
        number: i + 1,
        label: String(i + 1).padStart(2, '0'),
        status,
        lastUpdated: now,
      })
    })
  }

  await batch.commit()
  console.log(`Listo: se sembraron ${LANES.length} carriles y sus espacios en Firestore (proyecto: ${firebaseConfig.projectId}).`)
  console.log('Recuerda volver a restringir las reglas de Firestore ahora que terminaste de sembrar los datos.')
  process.exit(0)
}

seed().catch((err) => {
  console.error('Error al sembrar Firestore:', err)
  process.exit(1)
})
