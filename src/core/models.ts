/**
 * Catálogo de modelos de detección disponibles.
 *
 * El perfil de grado pide detectar la ocupación y los vehículos mal
 * estacionados, pero no exige entrenar una red desde cero. Este archivo reúne
 * los modelos **ya entrenados** que el detector puede cargar, y describe qué
 * sabe hacer cada uno para que la app y `vision/detect.py` trabajen igual.
 *
 * Hay tres familias ("kind"):
 *
 *  - `vehicle`   El modelo detecta vehículos (clases COCO: car, truck, bus,
 *                motorcycle) con cajas rectas. La ocupación se decide después
 *                por geometría: cuánto cubre el vehículo la región del cajón.
 *                Es el camino por defecto y funciona sin descargar nada a mano.
 *
 *  - `oriented`  Cajas *orientadas* (OBB). Además de dónde está el vehículo,
 *                el modelo devuelve su ángulo, así que se puede comparar con el
 *                ángulo del cajón y saber si el auto quedó **torcido**. Es la
 *                respuesta concreta a "que vea si están bien estacionados".
 *                Ultralytics publica estos pesos entrenados con DOTAv1, donde
 *                las clases 9 y 10 son "large vehicle" y "small vehicle".
 *
 *  - `occupancy` El modelo fue entrenado directamente sobre estacionamientos
 *                (PKLot / CNRPark) y sus clases ya son `space-empty` y
 *                `space-occupied`: dice el estado del cajón sin geometría.
 *                No se descarga solo: hay que bajar los pesos y apuntar a
 *                ellos con `--model ruta/al/archivo.pt` (ver manual técnico).
 */

export type ModelKind = 'vehicle' | 'oriented' | 'occupancy'

export interface DetectionModel {
  /** Clave que se guarda en la cámara y se pasa a `detect.py --model` */
  key: string
  label: string
  kind: ModelKind
  /** Archivo de pesos que carga Ultralytics */
  weights: string
  /** true si Ultralytics lo descarga solo la primera vez */
  autoDownload: boolean
  /** Dónde corre: el script de Python o el navegador */
  runtime: 'python' | 'browser'
  /** Conjunto con el que fue entrenado */
  trainedOn: string
  description: string
  /** Tamaño aproximado de la descarga */
  size?: string
  /** Página oficial del modelo o de los pesos */
  reference?: string
  /**
   * Generación anterior (YOLOv8/YOLO11): ya no se ofrece al elegir modelo, pero se
   * conserva para las cámaras que ya lo tengan guardado y como línea base de la
   * comparación de modelos (vision/compare_models.py).
   */
  legacy?: boolean
}

/** Clases COCO que contamos como vehículo (iguales en detect.py) */
export const VEHICLE_CLASS_NAMES = ['car', 'truck', 'bus', 'motorcycle'] as const

/** Nombres de clase de los modelos entrenados sobre estacionamientos */
export const OCCUPANCY_CLASS_NAMES = {
  occupied: ['space-occupied', 'occupied', 'space_occupied', 'busy'],
  empty: ['space-empty', 'empty', 'space_empty', 'free'],
} as const

export const DETECTION_MODELS: DetectionModel[] = [
  {
    key: 'yolo26n',
    label: 'YOLO26n · vehículos (rápido, recomendado)',
    kind: 'vehicle',
    weights: 'yolo26n.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~5 MB',
    description:
      'Generación más reciente de Ultralytics (2025): más precisa que YOLO11 y más rápida en CPU. Es el punto de partida recomendado; la ocupación se resuelve con las regiones de cada cajón.',
    reference: 'https://docs.ultralytics.com/models/yolo26/',
  },
  {
    key: 'yolo26s',
    label: 'YOLO26s · vehículos (equilibrado)',
    kind: 'vehicle',
    weights: 'yolo26s.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~19 MB',
    description:
      'Mejor con cámaras lejanas o de noche, a cambio de menos cuadros por segundo.',
    reference: 'https://docs.ultralytics.com/models/yolo26/',
  },
  {
    key: 'yolo26m',
    label: 'YOLO26m · vehículos (preciso)',
    kind: 'vehicle',
    weights: 'yolo26m.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~42 MB',
    description:
      'Recomendado con tarjeta gráfica o para análisis de video (vistas aéreas).',
    reference: 'https://docs.ultralytics.com/models/yolo26/',
  },
  {
    key: 'yolo26x',
    label: 'YOLO26x · vehículos (máxima precisión)',
    kind: 'vehicle',
    weights: 'yolo26x.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~115 MB',
    description:
      'El más preciso; para analizar videos del dron con mosaic_map.py.',
    reference: 'https://docs.ultralytics.com/models/yolo26/',
  },
  {
    key: 'yolov8n',
    legacy: true,
    label: 'YOLOv8n · vehículos (rápido)',
    kind: 'vehicle',
    weights: 'yolov8n.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~6 MB',
    description:
      'El más liviano: corre sin tarjeta gráfica. Detecta autos, camionetas, buses y motos; la ocupación se resuelve con las regiones de cada cajón.',
    reference: 'https://docs.ultralytics.com/models/yolov8/',
  },
  {
    key: 'yolov8s',
    legacy: true,
    label: 'YOLOv8s · vehículos (más preciso)',
    kind: 'vehicle',
    weights: 'yolov8s.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~22 MB',
    description:
      'Igual que el anterior pero más grande: mejor con cámaras lejanas o de noche, a cambio de menos cuadros por segundo.',
    reference: 'https://docs.ultralytics.com/models/yolov8/',
  },
  {
    key: 'yolo11n',
    legacy: true,
    label: 'YOLO11n · vehículos (generación nueva)',
    kind: 'vehicle',
    weights: 'yolo11n.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'COCO (80 clases)',
    size: '~6 MB',
    description:
      'Versión más reciente de la familia, con la misma precisión de YOLOv8s pero al costo del nano. Buena opción por defecto si el equipo es modesto.',
    reference: 'https://docs.ultralytics.com/models/yolo11/',
  },
  {
    key: 'yolo26n-obb',
    label: 'YOLO26n-OBB · vehículos con ángulo',
    kind: 'oriented',
    weights: 'yolo26n-obb.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'DOTAv1 (clases 9 "large vehicle" y 10 "small vehicle")',
    size: '~6 MB',
    description:
      'Devuelve cajas orientadas: se compara el ángulo del vehículo con el del cajón para saber si quedó torcido. Entrenado con imágenes aéreas, así que rinde mejor con cámaras altas o muy inclinadas.',
    reference: 'https://docs.ultralytics.com/tasks/obb/',
  },
  {
    key: 'yolo26s-obb',
    label: 'YOLO26s-OBB · vehículos con ángulo (preciso)',
    kind: 'oriented',
    weights: 'yolo26s-obb.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'DOTAv1 (clases 9 "large vehicle" y 10 "small vehicle")',
    size: '~22 MB',
    description:
      'La versión mediana del modelo orientado. Recomendada si la cámara está a bastante altura y el ángulo del vehículo importa para el reporte.',
    reference: 'https://docs.ultralytics.com/tasks/obb/',
  },
  {
    key: 'yolov8n-obb',
    legacy: true,
    label: 'YOLOv8n-OBB · vehículos con ángulo',
    kind: 'oriented',
    weights: 'yolov8n-obb.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'DOTAv1 (clases 9 "large vehicle" y 10 "small vehicle")',
    size: '~6 MB',
    description:
      'Devuelve cajas orientadas: se compara el ángulo del vehículo con el del cajón para saber si quedó torcido. Entrenado con imágenes aéreas, así que rinde mejor con cámaras altas o muy inclinadas.',
    reference: 'https://docs.ultralytics.com/tasks/obb/',
  },
  {
    key: 'yolov8s-obb',
    legacy: true,
    label: 'YOLOv8s-OBB · vehículos con ángulo (preciso)',
    kind: 'oriented',
    weights: 'yolov8s-obb.pt',
    autoDownload: true,
    runtime: 'python',
    trainedOn: 'DOTAv1 (clases 9 "large vehicle" y 10 "small vehicle")',
    size: '~23 MB',
    description:
      'La versión mediana del modelo orientado. Recomendada si la cámara está a bastante altura y el ángulo del vehículo importa para el reporte.',
    reference: 'https://docs.ultralytics.com/tasks/obb/',
  },
  {
    key: 'pklot',
    label: 'PKLot · cajón libre / ocupado (pesos aparte)',
    kind: 'occupancy',
    weights: 'pklot.pt',
    autoDownload: false,
    runtime: 'python',
    trainedOn: 'PKLot / CNRPark-EXT (clases space-empty y space-occupied)',
    description:
      'Entrenado directamente sobre estacionamientos: el modelo mismo dice si el cajón está libre u ocupado, sin necesidad de mapeo. Los pesos no vienen con el proyecto: se descargan de Roboflow Universe y se pasan con --model.',
    reference: 'https://universe.roboflow.com/brad-dwyer/pklot-1tros',
  },
  {
    key: 'yolo26-web',
    label: 'YOLO26 · detección desde el navegador',
    kind: 'vehicle',
    weights: 'yolo26m.onnx (ONNX Runtime Web)',
    autoDownload: true,
    runtime: 'browser',
    trainedOn: 'COCO (80 clases)',
    size: '~82 MB (m) · 37 MB (s) · 10 MB (n)',
    description:
      'Corre dentro de la página con ONNX Runtime Web (WebGPU si el equipo lo permite), sin instalar Python. Es el que usa "Conectar cámara" y sirve para demostraciones y para la defensa del proyecto.',
    reference: 'https://docs.ultralytics.com/models/yolo26/',
  },
]

export const DEFAULT_MODEL_KEY = 'yolo26n'
export const BROWSER_MODEL_KEY = 'yolo26-web'

export function getModel(key: string | undefined): DetectionModel {
  return (
    DETECTION_MODELS.find((model) => model.key === key) ??
    DETECTION_MODELS.find((model) => model.key === DEFAULT_MODEL_KEY)!
  )
}

/**
 * Modelos que puede elegir una cámara según quién la procese. Los de generación
 * anterior (`legacy`) no se ofrecen, salvo el que ya tenga elegido (`current`),
 * para que el selector no quede en blanco en una cámara antigua.
 */
export function modelsFor(runtime: 'python' | 'browser', current?: string): DetectionModel[] {
  return DETECTION_MODELS.filter((model) => model.runtime === runtime && (!model.legacy || model.key === current))
}

/** ¿Este modelo entrega el ángulo del vehículo? */
export function supportsAngle(key: string | undefined): boolean {
  return getModel(key).kind === 'oriented'
}

/** Normaliza el nombre de clase devuelto por un modelo de ocupación */
export function occupancyFromClassName(className: string): 'occupied' | 'empty' | null {
  const name = className.trim().toLowerCase()
  if ((OCCUPANCY_CLASS_NAMES.occupied as readonly string[]).includes(name)) return 'occupied'
  if ((OCCUPANCY_CLASS_NAMES.empty as readonly string[]).includes(name)) return 'empty'
  return null
}
