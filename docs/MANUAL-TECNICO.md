# Manual Técnico — Estacionamiento Inteligente

**Actualización: 22 de septiembre de 2026.** Reemplaza al manual del 16 de septiembre
(`Manual Tecnico - Prototype 1_1.docx`), cuyas secciones 7 a 12 quedaron desactualizadas: lo que
ahí figuraba como pendiente ya está implementado. Al final hay un resumen de qué cambió.

---

## 1. Resumen del proyecto

Aplicación web (React + TypeScript + Vite) que muestra la disponibilidad de espacios del
estacionamiento tarifado en tiempo real, con tres roles (conductor, administrador de carril,
administrador del sistema). Tres piezas que se ejecutan por separado:

- **Frontend web** (`/`): React + Vite + Tailwind.
- **Backend**: Firebase (Authentication + Firestore). No hay servidor propio.
- **Visión artificial** (`vision/`): script de Python (YOLOv8 + OpenCV) que detecta vehículos y
  escribe la ocupación en Firestore. También existe una detección alternativa que corre en el
  navegador con TensorFlow.js.

**Estado general:** todas las pantallas leen y escriben datos reales a través de la capa de
servicios; ya no queda ninguna que importe datos de prueba directamente. Sin `.env`, esos mismos
servicios usan un almacén local para poder desarrollar y demostrar sin backend.

## 2. Arquitectura general

```
[Navegador]
   ├── React app (Vite dev server, puerto 5173)
   │      ├── Firebase Auth SDK  ──► Authentication
   │      └── Firestore SDK      ──► Firestore (10 colecciones, ver sección 6)
   └── YOLO26 en el navegador (ONNX Runtime Web) para detectar desde una cámara IP o un video de prueba

[PC del usuario, proceso aparte]
   vision/detect.py (YOLO26 + OpenCV)
        └── firebase-admin ──► Firestore (mismas colecciones)
```

Las suscripciones usan `onSnapshot`: cuando el detector escribe, las pantallas abiertas se
actualizan solas, sin recargar.

## 3. Estructura de carpetas

```
src/
  core/          lógica pura, sin React ni Firestore, cubierta por pruebas:
                 vision.ts (ROI e infracciones), occupancy.ts (ocupación, horarios,
                 agregaciones), geo.ts, validation.ts
  services/      ÚNICO lugar que toca Firestore. Cada servicio cae al almacén mock
                 (mock.store.ts) cuando no hay credenciales:
                 lanes, users, cameras, notifications, misplaced, analytics,
                 settings, audit, routing, auth
  hooks/         useLiveData.ts (suscripciones en vivo), useGeolocation.ts
  components/    UI, layout, mapa, RoiEditor (mapeo de espacios), Heatmap
  pages/         una página por ruta
  mock/data.ts   datos de demostración (solo respaldo del modo sin Firebase)
vision/          detector de Python
scripts/         seedFirestore.cjs
firestore.rules  reglas de seguridad
```

## 4. Puesta en marcha

```bash
npm install
```

`.env` en la raíz (no va a git) con las claves del proyecto de Firebase:

```
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_STORAGE_BUCKET=...
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
```

Siembra inicial (una vez): `node scripts/seedFirestore.cjs`. Crea 4 carriles, sus espacios **con
región de interés**, las cámaras y el documento `settings/system`.

```bash
npm run dev      # http://localhost:5173
npm run build    # tsc -b + build de producción
npm test         # pruebas unitarias
npm run lint     # oxlint
```

## 5. Autenticación y roles

Tres roles: `conductor`, `admin_carril`, `admin_sistema`.

- **Registro público** (`/register`): crea la cuenta en Authentication y su documento en
  `users/{uid}`. Siempre con rol `conductor`; las reglas de Firestore no permiten otro rol ni un
  correo distinto al de la cuenta.
- **Gestión de usuarios (CRUD, solo `admin_sistema`)** en **Usuarios**:
  - *Crear*: alta de cuenta + perfil con cualquier rol (conductor, administrador de carril u
    otro administrador). La cuenta se crea en una app de Firebase secundaria y temporal para no
    cerrar la sesión del administrador.
  - *Leer*: lista en tiempo real con búsqueda y filtro por rol.
  - *Actualizar*: nombre, celular, rol y carriles a cargo; activar/desactivar cuenta; enviar
    correo de restablecimiento de contraseña.
  - *Eliminar*: borra el perfil `users/{uid}` (la persona ya no puede entrar). La cuenta de
    Authentication no se puede borrar desde el navegador; se elimina a mano en la consola de
    Firebase si se desea liberar el correo.
  - Protecciones (`src/core/users.ts`): nadie puede eliminarse, desactivarse ni cambiarse el rol
    a sí mismo, y siempre debe quedar al menos un administrador del sistema activo.
- **Primer administrador**: como solo un administrador puede crear a otros, el primero se
  prepara a mano: registrarse en `/register` y, en Firestore, cambiar `role` a `admin_sistema`
  en su documento `users/{uid}`.
- **Recuperación**: `/forgot-password` usa `sendPasswordResetEmail` de Firebase.
- **Sigue vigente**: el documento debe estar en `users/{uid}` con el UID exacto de Auth; si falta,
  el login avisa explícitamente en pantalla.

Campos de `users/{uid}`: `uid`, `email`, `displayName`, `role`, `active`, `createdAt`, y opcionales
`phone`, `lastLoginAt`, `assignedLaneIds` (carriles a cargo), `followedLaneIds` (carriles que sigue
un conductor), `notificationPrefs`.

Sin Firebase, el login usa las cuentas de demostración (`conductor@demo.local`,
`admin.carril@demo.local`, `admin@demo.local`, contraseña `demo1234`).

## 6. Modelo de datos en Firestore

Colecciones en la raíz, sin subcolecciones:

| Colección | Contenido |
| --- | --- |
| `lanes` | carril: ubicación, estado, contadores, tarifa, horarios, `cameraId` |
| `spaces` | espacio: `laneId`, `number`, `label`, `status`, `confidence`, `cameraId`, **`roi`**, `detectedStatus`, `source` |
| `users` | perfil por UID de Auth |
| `cameras` | cámara, estado de conexión y `diagnostics` (fps, latencia, latido) |
| `alerts` | alertas del sistema (fallas de cámara, contingencias) |
| `notifications` | avisos por usuario (`userId`) o para administradores (`audience: 'admins'`) |
| `misplacedReports` | reportes informativos de mal estacionamiento |
| `occupancyHistory` | muestra horaria por carril (`{laneId}_{hora ISO}`), alimenta estadísticas |
| `auditLog` | cambios manuales (contingencia, tarifas, horarios) |
| `settings/system` | umbrales de detección, intervalo, radio de proximidad |

`roi` es `{x, y, w, h}` en coordenadas normalizadas (0–1) sobre el fotograma.

**Fechas:** siempre string ISO, nunca `SERVER_TIMESTAMP` (ver sección 11).

## 7. Qué usa datos reales

Todas las pantallas pasan por `src/services/` y, con `.env` configurado, leen y escriben en
Firestore: dashboard, mapa, carriles, espacios, tarifas, horarios, contingencia, cámaras, mapeo,
ocupación, mal estacionados, alertas, notificaciones, usuarios, estadísticas, reportes,
configuración y perfil.

Sin `.env` funcionan igual contra el almacén local (`mock.store.ts`), que también emite
actualizaciones en vivo. La única diferencia visible es un aviso de "Modo demostración".

## 8. Módulo de visión artificial (`vision/`)

Script independiente del frontend. Lee un video o cámara, detecta con un modelo **ya entrenado** y
escribe en Firestore con el SDK de administrador. No se entrena nada desde cero.

**Detección por espacio:** cada espacio tiene su ROI y el script calcula el solapamiento entre las
cajas detectadas y cada región. Decide espacio por espacio y además reporta:

- ocupación doble (un vehículo invade dos espacios),
- vehículo fuera del espacio delimitado,
- vehículo en doble fila,
- **vehículo torcido** dentro del cajón (solo con modelo de caja orientada, ver abajo).

Si el carril no tiene regiones definidas, avisa y usa el conteo simple anterior.

### 8.1 Modelos disponibles (`--model`)

El catálogo está en `src/core/models.ts` y replicado en `detect.py` (`MODEL_REGISTRY`). Se listan
con `python detect.py --list-models`.

| Clave | Familia | Entrenado con | Qué aporta |
| --- | --- | --- | --- |
| `yolov8n` (por defecto) | vehículos | COCO | Autos, buses, camiones y motos. Corre sin GPU (~6 MB). |
| `yolov8s` | vehículos | COCO | Más preciso con cámaras lejanas (~22 MB). |
| `yolo11n` | vehículos | COCO | Generación nueva, precisión de `yolov8s` al costo del nano. |
| `yolov8n-obb` | orientado | DOTAv1 (clases 9 y 10: vehículo grande y chico) | Caja **orientada**: da el ángulo del vehículo y permite detectar mal alineamiento. |
| `yolov8s-obb` | orientado | DOTAv1 | Igual, más preciso (~23 MB). |
| `pklot` | ocupación | PKLot / CNRPark-EXT (`space-empty`, `space-occupied`) | El modelo mismo clasifica el cajón, sin geometría. |

Los cinco primeros los descarga Ultralytics automáticamente la primera vez. El de PKLot **no viene
con el proyecto**: se baja de [Roboflow Universe](https://universe.roboflow.com/brad-dwyer/pklot-1tros)
(cuenta gratuita) y se pasa con `--model ruta/al/archivo.pt`; `detect.py` reconoce sus clases solo.

### 8.2 Cómo se decide si el vehículo está bien estacionado

Con un modelo orientado, cada detección trae su ángulo y cada cajón su inclinación (se ajusta con el
control de ángulo del editor de mapeo). Si el vehículo está dentro del cajón pero desviado más que
la tolerancia (**Configuración → Tolerancia de inclinación**, 25° por defecto), se crea un reporte
`misaligned` con los grados de desviación. Con un modelo no orientado no hay ángulo y esa
comprobación simplemente no se hace: se sigue evaluando invasión, salida del cajón y doble fila.

```bash
cd vision
python -m venv venv && venv\Scripts\activate
pip install -r requirements.txt
# colocar vision/serviceAccountKey.json
python detect.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --lane-id lane-001 --camera-id cam-001 --display
python detect.py --source parking_test.mp4 --lane-id lane-001 --model yolo26n-obb --angle-tolerance 25
python test_geometry.py            # pruebas de la geometría, sin cámara ni base
```

Opciones: `--camera-id` (envía latido y diagnóstico), `--conf` y `--overlap` (umbrales, deben
coincidir con los de **Configuración** en la app), `--model`, `--angle-tolerance`, `--list-models`.

El script también respeta la contingencia: si el carril está en modo manual, guarda lo que detecta
en `detectedStatus` pero no pisa el estado que puso el administrador.

**Versión de Python:** usar 3.10–3.12. PyTorch (dependencia de Ultralytics) todavía no publica
ruedas para 3.13/3.14, así que `pip install -r requirements.txt` falla en versiones más nuevas.

## 9. Conexión de cámaras, mapeo y detección desde el navegador

- **Agregar cámara** (`/cameras`): asistente de cuatro pasos solo para **cámaras IP / DVR / NVR**
  de la red local (o un video de prueba). Busca la cámara en la red o se elige la marca y se escribe
  la IP; el asistente local (`vision/agent.py` → `POST /probe`) **abre el video de verdad**, prueba
  las rutas conocidas de la marca e informa resolución y FPS. Sin prueba exitosa no se puede guardar.
  Guía: `docs/GUIA-CONEXION-CAMARAS.md`; requisitos: `docs/REQUISITOS-CAMARAS.md`.
  - La contraseña **no se guarda en la base de datos ni va en el comando**: el asistente la guarda
    cifrada (DPAPI de Windows) en `%LOCALAPPDATA%\EstacionamientoInteligente\camaras.local.json` de la PC y `detect.py --camera-id` la lee.
  - La webcam del equipo y el celular como cámara **se retiraron** (web, app móvil y asistente).
- **Mapeo** (`/cameras/:id`): editor donde se arrastra la región de cada espacio sobre el encuadre;
  se puede usar la cámara del equipo como fondo de referencia, girar el cajón cuando el modelo es
  orientado, cambiar el modelo de esa cámara y exportar el JSON de configuración para `detect.py`.
- **Conectar cámara** (`/cameras/connect`): detección con TensorFlow.js desde el navegador, para
  cuando no es práctico correr Python. Usa el mismo mapeo por espacio, registra la cámara como
  `browser-<laneId>`, permite elegir cuál de las cámaras del equipo usar y envía latidos.
- Sigue vigente la limitación: no existe un directorio público de cámaras de estacionamiento en
  Cochabamba; conectar una cámara real es integración caso por caso.

## 10. Seguridad

`firestore.rules` ya está en el repositorio:

- `lanes` y `spaces`: lectura pública (es información de disponibilidad), escritura solo para
  administradores autenticados y activos.
- `users`: cada quien lee su perfil y edita solo sus datos personales (nombre, celular, avisos,
  carriles seguidos); rol, estado y carriles asignados solo los cambia el administrador del
  sistema, que también crea y elimina perfiles. El registro público solo crea conductores.
- `cameras`, `alerts`, `misplacedReports`, `occupancyHistory`, `auditLog`, `settings`: requieren
  sesión; la escritura es de administradores.
- `notifications`: lectura para cualquier sesión iniciada (la app filtra por destinatario en el
  cliente). **No guardar datos sensibles en esos documentos.**

```bash
firebase deploy --only firestore:rules
```

`vision/serviceAccountKey.json` y `.env` siguen fuera de git y no deben compartirse.

## 11. Decisiones técnicas y problemas ya resueltos

- `scripts/seedFirestore.cjs` es `.cjs` a propósito (el SDK de Firebase falla con ESM suelto).
- Las fechas se escriben como string ISO, nunca `SERVER_TIMESTAMP`: el frontend las parsea con
  `new Date(...)`. `formatDate()` tolera valores inválidos y `ErrorBoundary` cubre el resto.
- Los servicios devuelven el `id` del documento junto con sus datos, para que las pantallas puedan
  actualizar y borrar sin depender de que el campo `id` esté dentro del documento.
- `stripUndefined()` limpia los campos `undefined` antes de escribir: Firestore los rechaza.
- Los reportes de mal estacionamiento tienen un tiempo de espera (3 minutos por espacio y tipo) para
  no repetir el mismo aviso mientras el vehículo siga ahí.
- El editor de regiones se sincroniza con la lista de espacios cuando llega la suscripción (si no,
  se quedaba vacío en el primer render).

## 12. Backlog restante

1. **Probar con Firebase real**: todo lo nuevo se verificó con la app corriendo en modo
   demostración y con verificación de tipos, pruebas y build. Falta ejecutarlo una vez contra el
   proyecto `proyecto-de-grado-71616` (crear `.env`, sembrar, desplegar reglas).
2. **Calibración real de cámara**: el mapeo es rectangular con inclinación; no hay corrección de
   perspectiva, así que una cámara en ángulo muy cerrado puede necesitar regiones más holgadas.
3. **Notificaciones push**: hoy los avisos son dentro de la aplicación; falta un servicio de correo
   o FCM si se quiere avisar con la app cerrada.
4. **Pruebas de interfaz**: las pruebas actuales cubren la lógica (68 en Vitest y 15 en Python); no
   hay pruebas de componentes.
5. **Cloud Functions**: para lógica que no deba vivir en el cliente (por ejemplo, borrar también la
   cuenta de Authentication al eliminar un usuario; requiere el plan Blaze).
6. **`vision/parking_test.mp4`**: ya está en `.gitignore` para futuros videos; para sacarlo del
   historial actual: `git rm --cached vision/parking_test.mp4`.

## 13. Comandos de referencia

```bash
npm run dev                       # frontend
npm test                          # pruebas unitarias (68)
npm run build                     # tipos + producción
node scripts/seedFirestore.cjs    # sembrar datos (una vez)
firebase deploy --only firestore:rules
cd vision && python detect.py --list-models
cd vision && python detect.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --lane-id lane-001 --camera-id cam-001 --display
cd vision && python test_geometry.py   # pruebas del detector, sin instalar nada
```

## 14. Novedades de esta versión (22 de septiembre de 2026)

Apartado pedido expresamente: qué se agregó después del manual anterior, para que quede constancia
en la documentación del proyecto.

### 14.1 Conectar cámaras desde la aplicación

> **Histórico.** Esta sección describe una versión anterior. Hoy no existen las opciones de webcam ni
> de teléfono, la contraseña ya no se escribe en el comando y el modelo orientado es `yolo26n-obb`.
> Ver la sección 9 y `docs/GUIA-CONEXION-CAMARAS.md`.

Antes había un formulario que solo pedía nombre, carril y una URL escrita a mano: no verificaba
nada y solo aceptaba `rtsp://` o `http://`. Ahora hay un **asistente de alta de cámaras** en tres
pasos (`src/components/cameras/AddCameraWizard.tsx`):

1. **Tipo de conexión.** Cinco opciones, cada una con su ejemplo y una advertencia honesta de qué
   se puede comprobar y qué no: webcam o cámara USB, teléfono con IP Webcam/DroidCam, cámara IP
   HTTP/MJPEG, cámara o DVR por RTSP, y video grabado.
2. **Datos y prueba de conexión real.** Para la webcam se listan las cámaras del equipo
   (`enumerateDevices`) y se muestra el video en vivo; para HTTP/MJPEG se carga el flujo, se mide el
   tiempo de respuesta y se detecta la resolución sola; para RTSP y archivos se dice claramente que
   ningún navegador los abre y que la confirmación llega al correr el detector.
3. **Carril, nombre y modelo**, con el comando de `detect.py` ya armado para copiar.

Lo que armó el asistente se guarda con la cámara (`connectionType`, `streamUrl`, `modelKey`,
`username`), así que la ficha de cada cámara muestra cómo está conectada y con qué modelo corre.
La lógica pura está en `src/core/cameraSources.ts` y tiene sus propias pruebas.

**Decisión de seguridad:** la contraseña del flujo nunca llega a Firestore. Se guarda el usuario y
la marca `requiresPassword`; en el comando aparece el marcador `CONTRASEÑA`, que escribe a mano
quien ejecuta el detector. Lo mismo vale para la vista: `displayStreamUrl()` la oculta siempre.

### 14.2 Modelos de detección ya entrenados

Se agregó un catálogo de modelos (`src/core/models.ts`, espejado en `detect.py`) en vez del único
`yolov8n.pt` fijo. Tres familias, descritas en la sección 8.1: vehículos (COCO), **orientada**
(DOTAv1) y ocupación (PKLot). Se elige por cámara, desde el asistente o desde la ficha de la cámara,
y hay un modelo sugerido por defecto en **Configuración**.

Ninguno se entrena desde cero, que era la duda del equipo: los de Ultralytics se descargan solos la
primera vez y el de PKLot se baja de Roboflow Universe y se pasa con `--model`.

### 14.3 Detectar si el vehículo está bien estacionado

El modelo orientado (`yolov8n-obb`) devuelve el ángulo de cada vehículo. Con eso:

- cada cajón puede tener su **inclinación** (`roi.angle`), que se ajusta con un control giratorio en
  el editor de mapeo y se dibuja girado tanto en la app como en la ventana del detector;
- si el vehículo está dentro del cajón pero desviado más que la tolerancia configurada, se genera un
  reporte nuevo de tipo `misaligned` ("Vehículo torcido dentro del espacio") con los grados de
  desviación, que aparece en `/misplaced-vehicles` junto a los otros tres tipos;
- la comparación es módulo 180°, porque un auto girado 180° ocupa igual el cajón.

Sigue siendo **informativo**, como dice el límite del perfil de grado: no genera multas.

### 14.4 Pruebas

- `src/core/orientation.test.ts` y `src/core/cameraSources.test.ts`: ángulos, reporte de vehículo
  torcido, modelo de ocupación y armado/validación de las conexiones. Total: **68 pruebas**.
- `vision/test_geometry.py`: **15 pruebas** de la geometría del detector, con los mismos casos que
  las de TypeScript, para que las dos implementaciones no se separen. No requiere instalar
  OpenCV ni Ultralytics: sustituye esas dependencias porque las funciones probadas son matemáticas.

### 14.5 Cambios menores que acompañan lo anterior

- `settings/system` tiene dos campos nuevos: `angleToleranceDeg` y `defaultModelKey`.
- `spaces.roi` acepta `angle`; `misplacedReports` acepta `angleDeltaDeg`.
- `cameras` guarda `connectionType`, `modelKey`, `username`, `requiresPassword` y `deviceLabel`.
- (Histórico) El flujo de una webcam se guardaba como `device:N`. Hoy esas cámaras se muestran como
  «Fuente retirada» y el registro rechaza ese valor.
- Corregido: en modo demostración, volver a registrar la cámara del navegador duplicaba la ficha en
  la lista en vez de reemplazarla.

---

## Qué cambió respecto del manual del 16 de septiembre

| Sección | Antes | Ahora |
| --- | --- | --- |
| 7 | 12 pantallas usaban `mock/data.ts` | Todas pasan por servicios; el mock es solo respaldo sin `.env` |
| 8 | Conteo de vehículos totales | Detección por espacio con ROI + reportes de mal estacionamiento |
| 9 | Detección en navegador sin mapeo | Misma lógica por espacio, registro de cámara y latidos |
| 10 | Reglas abiertas (pendiente urgente) | `firestore.rules` + `firebase.json` listos para desplegar |
| 12 | Sin pruebas automatizadas | Vitest sobre `src/core` (68 pruebas) + 15 pruebas en Python |
| 8 | Un solo modelo fijo (`yolov8n.pt`) | Catálogo de modelos ya entrenados, elegible por cámara |
| 9 | Alta de cámara con URL escrita a mano | Asistente por tipo de conexión, con prueba real antes de guardar |
| — | Sin registro ni recuperación | Registro de conductores, recuperación por correo y roles pre-asignados |
| — | Sin contingencia ni reportes reales | Panel de contingencia manual, estadísticas e informes exportables |
