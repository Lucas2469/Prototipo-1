/**
 * Identidad y constantes del proyecto.
 * El nombre sale del título del perfil de proyecto de grado; si el equipo
 * prefiere seguir usando "Prototype 1", se cambia solo esta línea.
 */
export const APP_NAME = 'Estacionamiento Inteligente'

export const APP_FULL_TITLE =
  'Sistema híbrido basado en visión artificial para la identificación de carriles disponibles del estacionamiento tarifado en el municipio de Cercado de Cochabamba'

export const APP_TAGLINE = 'Encuentra dónde estacionar antes de llegar.'

export const APP_DESCRIPTION =
  'Plataforma que conecta a los conductores con los carriles del estacionamiento tarifado del municipio de Cercado, mediante detección de ocupación con cámaras y visión artificial.'

export const PROJECT_INFO = {
  university: 'Universidad Privada del Valle',
  faculty: 'Facultad de Informática y Electrónica',
  career: 'Licenciatura en Ingeniería de Sistemas Informáticos',
  student: 'Lucas Sebastian Espinoza Gandarillas',
  tutor: 'Ing. Ramiro Ramallo Rocha',
  place: 'Cochabamba – Bolivia',
  year: 2026,
}

/** Servicio que administra el estacionamiento tarifado en Cercado */
export const SEM_INFO = {
  name: 'Servicio de Estacionamiento Municipal (SEM)',
  streets: 150,
}

export const GENERAL_OBJECTIVE =
  'Desarrollar un sistema híbrido basado en visión artificial que permita identificar en tiempo real los carriles y espacios disponibles del estacionamiento tarifado en el municipio de Cercado del departamento de Cochabamba, contribuyendo a un uso más eficiente de dichos espacios.'

/** Sección 6 del perfil: límites del sistema, visibles en la interfaz */
export const PROJECT_LIMITS = [
  'La plataforma no se interconecta con sistemas gubernamentales de tránsito ni con bases de datos externas de la Alcaldía del municipio de Cercado.',
  'El alcance inicial se restringe a los carriles del estacionamiento tarifado ubicados en el municipio de Cercado, Cochabamba.',
  'El sistema no controla ni automatiza barreras físicas de ingreso o salida; su función se limita a identificar y visualizar la disponibilidad.',
  'La detección de ocupación depende de la calidad, el ángulo y la cobertura de las cámaras instaladas en cada carril.',
  'El reporte de vehículos mal estacionados es informativo y de apoyo a la gestión interna; no constituye una infracción de tránsito formal.',
  'No se contempla la integración con redes sociales externas en la primera versión.',
  'El sistema no realiza el cobro directo por el uso del espacio; únicamente facilita información de disponibilidad.',
  'La plataforma no asume responsabilidad legal sobre la veracidad de la información registrada por la administración de los carriles.',
]

export const MISPLACED_DISCLAIMER =
  'Reporte de carácter informativo y de apoyo a la gestión interna del estacionamiento tarifado. No constituye una infracción de tránsito formal ni sustituye la fiscalización de la autoridad competente.'

export const NO_PAYMENT_NOTICE =
  'Esta plataforma no realiza cobros: el pago de la tarifa se efectúa según el procedimiento vigente del SEM.'

/** Centro del mapa: Plaza 14 de Septiembre, Cercado de Cochabamba */
export const MAP_DEFAULT_CENTER: [number, number] = [-17.3935, -66.157]

export const MAP_DEFAULT_ZOOM = 15
