/**
 * Datos de conexión de las marcas de cámaras de seguridad más comunes, para que el administrador
 * no tenga que saber la ruta RTSP: elige la marca, escribe la IP, el usuario y la contraseña.
 *
 * Las rutas son las que publican los fabricantes para su firmware habitual. Algunos modelos usan
 * otra: por eso el asistente local prueba TODAS las rutas de la lista hasta encontrar la que
 * responde (vision/agent.py → /probe) y, si ninguna sirve, se puede escribir la del manual.
 *
 * Se usa el flujo PRINCIPAL (alta resolución) por defecto: el secundario suele ser 640×360,
 * poco para distinguir autos lejanos.
 */

export interface CameraBrand {
  id: string
  label: string
  /** Puerto RTSP habitual */
  rtspPort: number
  /** Rutas RTSP: la primera es la recomendada (flujo principal) */
  rtspPaths: string[]
  /** Aviso corto para un usuario no técnico */
  note?: string
}

export const CAMERA_BRANDS: CameraBrand[] = [
  {
    id: 'hikvision',
    label: 'Hikvision / HiLook',
    rtspPort: 554,
    rtspPaths: ['/Streaming/Channels/101', '/Streaming/Channels/102', '/h264/ch1/main/av_stream'],
    note: 'Usuario normalmente «admin». La contraseña es la que se creó al activar la cámara.',
  },
  {
    id: 'dahua',
    label: 'Dahua / Imou / Amcrest',
    rtspPort: 554,
    rtspPaths: ['/cam/realmonitor?channel=1&subtype=0', '/cam/realmonitor?channel=1&subtype=1'],
    note: 'En Imou, la clave puede ser el código de seguridad de la etiqueta de la cámara.',
  },
  {
    id: 'reolink',
    label: 'Reolink',
    rtspPort: 554,
    rtspPaths: ['/h264Preview_01_main', '/Preview_01_main', '/h264Preview_01_sub'],
    note: 'Active RTSP en la app de Reolink (Configuración → Red → Avanzado → Puerto).',
  },
  {
    id: 'tapo',
    label: 'TP-Link Tapo / Vigi',
    rtspPort: 554,
    rtspPaths: ['/stream1', '/stream2'],
    note: 'En la app Tapo cree una «cuenta de cámara» (Configuración avanzada): ese usuario y clave son los que van aquí.',
  },
  {
    id: 'ezviz',
    label: 'EZVIZ',
    rtspPort: 554,
    rtspPaths: ['/h264/ch1/main/av_stream', '/h264/ch1/sub/av_stream'],
    note: 'Usuario «admin»; la contraseña es el código de verificación de 6 letras de la etiqueta.',
  },
  {
    id: 'uniview',
    label: 'Uniview',
    rtspPort: 554,
    rtspPaths: ['/media/video1', '/media/video2'],
  },
  {
    id: 'axis',
    label: 'Axis',
    rtspPort: 554,
    rtspPaths: ['/axis-media/media.amp'],
  },
  {
    id: 'generic',
    label: 'Otra marca / no sé',
    rtspPort: 554,
    rtspPaths: ['/stream1', '/live', '/h264', '/ch01.264', '/video1'],
    note: 'Se probarán las rutas más comunes. Si ninguna funciona, busque «RTSP» en el manual de la cámara.',
  },
]

export function getBrand(id: string): CameraBrand {
  return CAMERA_BRANDS.find((b) => b.id === id) ?? CAMERA_BRANDS[CAMERA_BRANDS.length - 1]
}

/** Todas las rutas a probar, sin repetir, con las de la marca elegida primero */
export function candidatePaths(brandId: string): string[] {
  const out: string[] = []
  for (const path of [...getBrand(brandId).rtspPaths, ...CAMERA_BRANDS.flatMap((b) => b.rtspPaths)]) {
    if (!out.includes(path)) out.push(path)
  }
  return out
}

/** Adivina la marca a partir del nombre que devuelve la búsqueda en red */
export function guessBrand(name: string): string {
  const low = name.toLowerCase()
  for (const brand of CAMERA_BRANDS) {
    const keys = brand.label.toLowerCase().split(/[\s/]+/).filter((k) => k.length > 2 && k !== 'otra' && k !== 'marca')
    if (keys.some((k) => low.includes(k))) return brand.id
  }
  return 'generic'
}

/** IPv4 o nombre de equipo local, sin esquema ni ruta */
export function isValidCameraHost(host: string): boolean {
  return /^(?:\d{1,3}(?:\.\d{1,3}){3}|[a-z0-9]([a-z0-9.-]*[a-z0-9])?)$/i.test(host.trim())
}

/** URL RTSP SIN credenciales (las credenciales van aparte y nunca se guardan en la base) */
export function buildRtspUrl(host: string, port: number | string, path: string): string {
  const p = path.startsWith('/') ? path : `/${path}`
  const portNum = Number(port) || 554
  return `rtsp://${host.trim()}${portNum === 554 ? '' : `:${portNum}`}${p}`
}

/** ¿La URL trae usuario o contraseña incrustados? (no se permite guardarla así) */
export function hasEmbeddedCredentials(url: string): boolean {
  return /^\w+:\/\/[^/]*@/.test(url.trim())
}
