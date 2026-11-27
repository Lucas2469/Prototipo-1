/**
 * Pasos para resolver cada error de conexión de una cámara, en lenguaje simple.
 * Los códigos los devuelve el asistente local (vision/agent.py → /probe).
 */

export const TROUBLESHOOTING: Record<string, string[]> = {
  auth: [
    'Use el usuario y la contraseña de la CÁMARA (no los del Wi‑Fi ni los del celular).',
    'Si nunca la configuró: muchas marcas usan el usuario «admin» y la contraseña creada al activarla.',
    'EZVIZ / Imou: la contraseña puede ser el código de verificación impreso en la etiqueta.',
    'TP-Link Tapo: cree una «cuenta de cámara» en la app (Configuración avanzada) y use esa.',
    'Varios intentos fallidos pueden bloquear la cámara unos minutos: espere antes de reintentar.',
  ],
  not_found: [
    'Elija la marca correcta: cada marca publica el video en una ruta distinta.',
    'Si la marca no está en la lista, busque «RTSP» en el manual o en la web del fabricante y escriba la ruta en «Opciones avanzadas».',
    'Algunas cámaras traen RTSP desactivado de fábrica: actívelo en su app o en su página de configuración.',
  ],
  unreachable: [
    'Compruebe que la cámara está encendida (luz de estado) y conectada al mismo router o switch que esta PC.',
    'Revise la IP: en la app de la cámara o en la lista de equipos del router.',
    'Si la PC está por Wi‑Fi y la cámara por cable, ambas deben salir del mismo router (no de una red de invitados).',
    'Pruebe «Buscar cámaras en mi red»: si no aparece, puede estar en otra subred o en una red aislada.',
  ],
  timeout: [
    'La red está lenta o saturada. Si puede, conecte la cámara por cable de red.',
    'Use el flujo secundario (menor resolución) solo si la red no da para el principal.',
  ],
  not_private: ['Por seguridad solo se conectan cámaras de la red local. No exponga la cámara a internet para conectarla.'],
  no_opencv: ['En esta PC, abra una terminal en la carpeta vision y ejecute:  pip install opencv-python'],
  bad_url: ['Escriba solo la IP (por ejemplo 192.168.1.64) y el usuario y la contraseña en sus casillas.'],
  no_frame: [
    'Configure la cámara para enviar video en H.264 (H.265/HEVC puede no abrirse en todos los equipos).',
    'Pruebe la otra ruta de la marca (flujo principal o secundario) en «Opciones avanzadas».',
  ],
  agent_missing: [
    'Pulse «Abrir asistente» y acepte cuando el navegador pregunte. El asistente se cierra solo tras 15 minutos sin uso.',
    'Si no pasa nada, no está instalado en esta PC: «Descargar asistente (Windows)», descomprima y doble clic en «instalar.bat» (una sola vez).',
    'Con la carpeta del proyecto: doble clic en vision\\instalar-asistente.bat (una sola vez).',
  ],
}

export function troubleshoot(code: string | undefined): string[] {
  return TROUBLESHOOTING[code ?? ''] ?? [
    'Revise que la cámara esté encendida y en la misma red que esta PC.',
    'Si el problema sigue, consulte docs/GUIA-CONEXION-CAMARAS.md (sección «Problemas frecuentes»).',
  ]
}

/** Límites de la búsqueda automática, para explicarlos al usuario */
export const DISCOVERY_LIMITS = [
  'Solo encuentra cámaras de la MISMA red (misma subred) que la PC donde corre el asistente.',
  'No ve cámaras en otra subred, en una red de invitados o en un Wi‑Fi con «aislamiento de clientes».',
  'Algunos routers o switches bloquean la búsqueda ONVIF (multidifusión); entonces la cámara se agrega con su IP a mano.',
  'Nunca prueba contraseñas: la búsqueda solo mira qué equipos responden como cámara.',
]
