# Estacionamiento Inteligente — Prototipo

Sistema de estacionamiento tarifado con detección de ocupación por visión artificial para el
municipio de Cercado, Cochabamba. Proyecto de grado (Univalle) — aplicación web en React +
TypeScript + Vite, backend en Firebase (Authentication + Firestore) y un detector en Python
(YOLOv8 + OpenCV) que escribe directamente en la base.

## Puesta en marcha

```bash
npm install
npm run dev        # http://localhost:5173
```

Para trabajar con la base real, crea un `.env` en la raíz a partir de `.env.example` con las 6
claves del proyecto de Firebase y siembra los datos una vez:

```bash
node scripts/seedFirestore.cjs
```

Sin `.env`, la aplicación funciona en **modo demostración**: los mismos servicios usan un almacén
local en el navegador, con las cuentas `conductor@demo.local`, `admin.carril@demo.local` y
`admin@demo.local` (contraseña `demo1234`).

### Comandos

```bash
npm run dev        # servidor de desarrollo
npm run build      # verificación de tipos + build de producción
npm test           # pruebas unitarias (Vitest)
npm run lint       # oxlint
```

## Seguridad de la base de datos

Las reglas de Firestore están en `firestore.rules` (lectura pública de `lanes` y `spaces`,
escritura solo para administradores autenticados, perfiles editables por su dueño o por el
administrador del sistema). Despliégalas antes de cualquier demo pública:

```bash
firebase deploy --only firestore:rules
```

## Arquitectura

```
[Navegador] React + Vite
   ├── Firebase Auth SDK    ──► Authentication (usuarios y roles)
   ├── Firestore SDK        ──► Firestore (lanes, spaces, users, cameras, alerts,
   │                            notifications, misplacedReports, occupancyHistory,
   │                            auditLog, settings)
   └── TensorFlow.js (coco-ssd) ──► detección desde el propio navegador

[PC del usuario, proceso aparte]
   vision/detect.py (YOLOv8 + OpenCV) ──► firebase-admin ──► Firestore
```

No hay servidor propio: todo el acceso a datos pasa por el SDK de Firebase, protegido por las
reglas de seguridad.

### Estructura

```
src/
  core/         lógica pura y probada: visión (ROI), ocupación, geolocalización, validaciones
  services/     único lugar que habla con Firestore (o con el almacén mock si no hay .env)
  hooks/        useLiveData.ts — suscripciones en vivo (onSnapshot) para las pantallas
  components/   UI, layout, mapa, editor de regiones (RoiEditor), gráficos
  pages/        una página por ruta
vision/         detector en Python (independiente del frontend)
scripts/        seedFirestore.cjs — siembra carriles, espacios con ROI, cámaras y configuración
```

**Regla del proyecto:** los componentes no importan `firebase/firestore`; solo los archivos de
`src/services/`. Cada servicio decide entre Firestore y el respaldo mock con la bandera `USE_MOCK`.

## Estado por módulo (alcance del perfil de grado)

| Módulo del perfil | Estado | Dónde |
| --- | --- | --- |
| 5.1 Gestión de usuarios | Registro de conductores, inicio de sesión, recuperación por correo, perfil editable, roles y carriles asignados | `/register`, `/login`, `/forgot-password`, `/profile`, `/users` |
| 5.2 Monitoreo por cámaras | Alta de cámaras con prueba de conexión, detección **por espacio** (regiones de interés), modelos de detección intercambiables, sincronización en tiempo real, diagnóstico de conexión y detección de vehículos mal estacionados o torcidos | `vision/detect.py`, `/cameras`, `/cameras/:id`, `/cameras/connect`, `/misplaced-vehicles` |
| 5.3 Geolocalización y mapas | Mapa con disponibilidad por carril, orden por cercanía y trazado de ruta (OSRM) | `/map` |
| 5.4 Estacionamiento tarifado | Carriles, espacios, tarifas y horarios editables; mapeo de espacios por cámara; panel manual de contingencia | `/lanes`, `/spaces`, `/rates`, `/schedules`, `/cameras/:id`, `/contingency` |
| 5.5 Notificaciones | Avisos de disponibilidad, fallas de cámara y vehículos mal estacionados, con preferencias por usuario | `/notifications`, `/alerts`, `/profile` |
| 5.6 Análisis y reportes | Historial horario de ocupación, horas pico, mapa de calor y reportes exportables (CSV / PDF) | `/statistics`, `/reports` |

Los límites declarados en el perfil (sin cobros, sin integración con sistemas municipales, reportes
de mal estacionamiento solo informativos, alcance restringido a Cercado) están visibles en la propia
interfaz.

## Conectar una cámara

**Cámaras → Agregar cámara** abre un asistente para cámaras IP de seguridad y grabadores DVR/NVR de
la red local (la webcam y el celular no se admiten como cámara). Guía: `docs/GUIA-CONEXION-CAMARAS.md`;
requisitos: `docs/REQUISITOS-CAMARAS.md`.

| Tipo | Ejemplo | Se prueba en el navegador |
| --- | --- | --- |
| Cámara IP HTTP/MJPEG | `http://192.168.1.50/mjpg/video.mjpg` | sí |
| Cámara o DVR por RTSP | `rtsp://192.168.1.50:554/Streaming/Channels/101` | no: solo `detect.py` |
| Video grabado | `parking_test.mp4` | no: solo `detect.py` |

El asistente prueba la conexión de verdad antes de guardar y entrega el comando de `detect.py` ya
armado. La contraseña no se guarda en la base de datos ni va en el comando: queda cifrada solo en la PC
del estacionamiento (`%LOCALAPPDATA%\EstacionamientoInteligente\camaras.local.json`) y el detector la lee con `--camera-id`.

## Detección de ocupación

Cada espacio tiene una **región de interés (ROI)** sobre el encuadre de su cámara. El detector
compara las cajas de los vehículos con esas regiones y decide espacio por espacio, en vez de contar
vehículos totales. Si un carril todavía no tiene regiones definidas, se usa el conteo simple como
respaldo.

1. Define las regiones en la app: **Cámaras → (cámara) → Mapeo de espacios**.
2. Exporta la configuración con el botón **Exportar configuración** (genera el JSON del detector).
3. Corre el detector:

```bash
cd vision
python detect.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --lane-id lane-001 --camera-id cam-001 --display
```

La lógica de asignación vehículo↔espacio está en `src/core/vision.ts` (TypeScript, con pruebas) y
replicada en `vision/detect.py` (Python), para que ambos caminos den el mismo resultado.

### Modelos disponibles

Todos ya entrenados; se eligen por cámara y se listan con `python detect.py --list-models`:

- **vehículos** (`yolov8n`, `yolov8s`, `yolo11n`): clases COCO, descarga automática. La ocupación
  sale de la geometría del mapeo.
- **caja orientada** (`yolov8n-obb`, `yolov8s-obb`): entrenados con DOTAv1, devuelven el ángulo del
  vehículo. Permiten detectar **vehículos torcidos** comparándolo con la inclinación del cajón.
- **ocupación** (`pklot`): entrenado sobre estacionamientos, clasifica el cajón como libre u
  ocupado. Los pesos se descargan aparte de Roboflow Universe y se pasan con `--model`.

El catálogo vive en `src/core/models.ts` y está replicado en `vision/detect.py`.

## Pruebas

`npm test` (68 pruebas) cubre la lógica que no depende de React ni de Firestore: asignación de
detecciones a espacios, mal estacionamiento y alineación, catálogo y validación de conexiones de
cámara, horarios, filtrado de carriles, agregaciones del historial y validaciones de registro.

`cd vision && python test_geometry.py` (15 pruebas) repite los mismos casos sobre el detector de
Python, sin instalar dependencias.

## Documentación

- `docs/MANUAL-TECNICO.md` — manual técnico actualizado (reemplaza al .docx de septiembre).
- `vision/README.md` — instalación y uso del detector de Python.
- `docs/DIAGNOSTICO-TECNICO.md` — diagnóstico del sistema y plan por fases.
- `docs/GUIA-CONEXION-CAMARAS.md` y `docs/REQUISITOS-CAMARAS.md` — conectar cámaras IP y qué cámaras sirven.
- `docs/PLAN-PRUEBAS.md` — plan de pruebas en un estacionamiento real (10 escenarios, criterios de aceptación).
- `docs/GUIA-EVALUACION.md` — cómo etiquetar fotogramas y medir precisión/recall con `evaluate.py`.
- `docs/GUIA-PROBLEMAS.md` — solución de problemas para quien opera el estacionamiento.
- `docs/MARCO-LEGAL.md` y `docs/AUDITORIA-SEGURIDAD.md` — privacidad, consentimiento y auditoría de credenciales.
