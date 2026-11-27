# PROMPT DE CONTINUACIÓN — Estacionamiento Inteligente (proyecto de grado de Val)

Copia TODO lo que está debajo de la línea en un chat nuevo, con la carpeta `Prototipo-1-main` conectada.

---

## IMPORTANTE — dónde está el proyecto

Antes de nada, verifica que la carpeta `Prototipo-1-main` (en mi PC: `C:\Users\LUCAS\Desktop\Prototipo-1-main`) esté conectada y lista su contenido. Edita ahí mismo los archivos del proyecto, sin copiarlos a otro lugar. Si no está conectada, avísame y no sigas.

## 0. Quién soy y cómo quiero que trabajes

Soy Val (Lucas Sebastian Espinoza Gandarillas), estudiante de Ingeniería de Sistemas Informáticos (Universidad Privada del Valle, Cochabamba). Tutor: Ing. Ramiro Ramallo Rocha. Este repositorio es mi proyecto de grado: **«Sistema híbrido basado en visión artificial para la identificación de carriles disponibles del estacionamiento tarifado en el municipio de Cercado de Cochabamba»**. Estoy en semestre 1 de 2 (perfil + al menos 30 % del desarrollo; el 70 % restante, piloto y defensa en el semestre siguiente).

Reglas de trabajo (obligatorias):

1. Respóndeme en **español**, conciso y directo. Sin relleno ni resúmenes largos de lo que ya hiciste.
2. **Cada cambio que digas haber hecho debe verse realmente en el sistema desplegado.** Antes de decir «listo», verifica con código leído/probado, no por suposición. Si algo no pudo verificarse, dilo claramente.
3. Yo pruebo **solo en la versión desplegada en Firebase Hosting** (no uso servidor local de desarrollo). Al terminar trabajo de código, dame **un único bloque de comandos de despliegue** para PowerShell.
4. **No hagas `git commit` ni `git push`** hasta que yo lo pida. (Hay muchos archivos modificados sin commitear; es intencional por ahora.)
5. No muestres ni copies en el chat el contenido de `.env`, `vision/serviceAccountKey.json`, `mobile/.env` ni `mobile/google-services.json`. Puedes leer los **nombres** de las variables.
6. Antes de tareas multi-paso o ambiguas, pregúntame lo mínimo necesario; si algo es obvio, decide y avísame.
7. Si algo que pido ya existe, dímelo en vez de reescribirlo. Si una instrucción mía contradice el código, señálalo.
8. Los diálogos de defensa y respuestas orales deben ser **breves** (tiempo limitado).

## 1. Entorno y rutas

- Máquina: Windows, PowerShell. Proyecto en `C:\Users\LUCAS\Desktop\Prototipo-1-main` (en el puente de la app aparece como carpeta conectada `Prototipo-1-main`).
- Firebase project ID: `proyecto-de-grado-71616` (`.firebaserc` default). Hosting site: `proyecto-de-grado-71616`, `public: dist`, rewrite `** → /index.html`, cabeceras de caché para `/assets`, `/ort`, `/models`.
- Despliegue web (desde la raíz del proyecto):
  ```
  npm install
  npm test
  npm run build
  firebase deploy --only hosting
  firebase deploy --only hosting,firestore:rules   # solo si cambió firestore.rules
  ```
  (`npm run build` = `tsc -b && vite build`; `npm test` = `vitest run`; `npm run lint` = oxlint.)
- Variables de entorno web (`.env` en la raíz, prefijo `VITE_`): `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_STORAGE_BUCKET`, `VITE_FIREBASE_MESSAGING_SENDER_ID`, `VITE_FIREBASE_APP_ID`. Plantilla: `.env.example`. Config: `src/config/firebase.ts`. Si faltan, la web cae a **modo demo/local** (`src/mock/data.ts`, `src/services/mock.store.ts`).
- App móvil (`mobile/`, Expo): variables `EXPO_PUBLIC_FIREBASE_*` (mismos 6 valores) en `mobile/.env`; config en `mobile/src/lib/firebase.ts`; también `mobile/google-services.json`, `mobile/eas.json`, `mobile/app.json`.
- Agente Python (`vision/`): necesita `vision/serviceAccountKey.json` (cuenta de servicio de Firebase, está en `.gitignore`), Python 3.10–3.12, `pip install -r vision/requirements.txt`. Script de arranque: `vision/iniciar-asistente.bat`; `npm run agent` = `python vision/agent.py`. Video de prueba: `vision/parking_test.mp4`.
- Carpetas auxiliares: `_tmp/` (restos de trabajo, se pueden borrar: `yolo26m.onnx.part*`, `yolo26s.p*`, `frameMotion.append.ts`, `stall.append.ts`, `modelos_viejos`, `f10.jpg`, `f75.jpg`), `Claude outputs/`, `dev.log`, `dist/` (build).
- Documentación del proyecto en `docs/`: `MANUAL-TECNICO.md`, `GUIA-FIREBASE-USUARIOS.md`, `GUIA-CAMARAS.md`, `GUIA-FRONTEND.md`, `GUIA-DISENO.md`, `VISION-AVANZADA.md`, `YOLO-EN-NAVEGADOR.md`, `GUIA-CONFIGURACION-PENDIENTE.docx`. `README.md` y `vision/README.md` (este último aún describe YOLOv8; está desactualizado respecto a YOLO26).
- Project docs en la sección Proyectos de claude.ai: `claude/estado-vision-artificial.md` y `claude/plan-de-continuacion.md` (léelos antes de empezar; el primero está al día hasta 2026-10-17).

## 2. Stack y arquitectura

- **Web admin**: React 19 + Vite 8 + TypeScript 6 + Tailwind 4, React Router 7, Recharts, Leaflet/react-leaflet, lucide-react. Tests con Vitest (más de 200 casos en `src/**/*.test.ts`). Linter oxlint.
- **Backend**: Firebase Auth (correo + Google), Firestore con listeners en tiempo real, Hosting. No hay Cloud Functions (requiere plan Blaze).
- **Móvil**: Expo/React Native, pantallas `AccountScreen`, `CameraScreen`, `LanesScreen`; `src/lib/{auth,firebase,geo,mapHtml,pairing,demoLanes}`.
- **Visión en navegador**: YOLO26 (n/s/m) exportado a ONNX sin NMS (`[1,84,8400]`), en `public/models/yolo26{n,s,m}.onnx`; ONNX Runtime Web 1.30 autoalojado en `public/ort/` (WebGPU con respaldo WASM). Carga en `src/services/yoloModel.ts`; lógica en `src/core/yolo.ts`, `vision.ts`.
- **Visión en Python** (`vision/`): `agent.py`, `detect.py`, `detect_live.py`, `pipeline.py`, `occupancy_engine.py`, `tracking`/`stability.py`, `geometry.py`, `camera_motion.py`, `automap.py`, `mosaic_map.py`, `push_mapping.py`, `evaluate.py`, `analyze.py`, `sources.py`; tests `test_*.py`.
- **Mapas/rutas**: Leaflet + OpenStreetMap; buscador Nominatim; rutas OSRM público (`src/services/routing.service.ts`); límites de Cercado en `src/core/geo.ts`.
- Roles: `conductor`, `admin_carril`, `admin_sistema` (reglas en `firestore.rules`, colecciones: `lanes`, `spaces`, `users`, `cameras`, `lotPlans`, `misplacedReports`, `alerts`, `notifications`, `occupancyHistory`, `auditLog`, `settings`; regla final `/{document=**}` cierra el resto).
- Rutas/páginas principales (`src/pages`): Dashboard, Lanes, LaneDetail, Map, Spaces, Cameras, CameraConnect (conexión de cámara + sincronización), CameraMapping, LotMaqueta, Occupancy, Misplaced, Alerts, Notifications, Contingency, Reports, Statistics, Rates, Schedules, Users, Settings, Profile, Login/Register/ForgotPassword, Landing.
- Servicios (`src/services`): `aerialScan.ts` (mapeo aéreo), `planLocalizer.ts`, `lotPlan.service.ts`, `misplaced.service.ts`, `lanes.service.ts`, `cameras.service.ts`, `settings.service.ts`, `geocoding.service.ts`, `routing.service.ts`, `auth.service.ts`, `users.service.ts`, `audit.service.ts`, `notifications.service.ts`, `agent.service.ts`, `vehicleScan.ts`.
- Núcleo puro y probado (`src/core`): `frameMotion.ts` (`registerGlobal`, `refineShift`…), `aerialMap.ts` (`refineClusters`, `mergeVehicleHits`, `buildAerialMaqueta`, `estimateLineGeometry`), `aerial.ts`, `autoMap.ts`, `lotPlan.ts`, `parkingTracker.ts`, `occupancy.ts`, `stability.ts`, `sweep.ts`, `geocoding.ts`, `pairing.ts`, `users.ts`, `validation.ts`, `cameraSources/Urls/Access.ts`, `maquetaImport.ts`.

## 3. Lo que ya está hecho (no repetir)

1. Firebase real: Auth, Firestore, reglas con 3 roles, seed (`scripts/seedFirestore.cjs`), gestión de usuarios y auditoría, Google Sign-In en web y auth en móvil.
2. Detector YOLO26 en navegador y Python; COCO-SSD/TFJS eliminados.
3. **Mapeo automático del lote** (barrido denso 10 fps, 12–60 fotogramas; detección en 5 recortes con GPU o cuadro completo en CPU; alineación global `registerGlobal` con miniaturas 320 px, subpíxel y mínimos cuadrados; fusión de detecciones; líneas y cajones). Verificado offline con `parking_test.mp4`: mosaico 2082×784 vs referencia 2087×785; 20/20 cajones a ≤ 19 px (un solo video).
4. Plan en `lotPlans/{laneId}` (`proposed`/`confirmed`), **auto-confirmación** (ajuste `autoConfirmMap`, por omisión activo) y **sincronización automática** (se puede pausar/reanudar), React limitado a ≤ 4 Hz para evitar lag.
5. `PlanLocalizer` + `ParkingTracker`: mal estacionado tras N minutos quieto (`misplacedDwellMinutes`, 3 por omisión) con captura recortada.
6. **Selector de ubicación en mapa** para crear/editar carriles (`LocationPicker`, `LaneFormModal`) y **buscador de lugares** (`MapSearch`) en el mapa general, detalle del carril y formulario; en modo Firebase y modo local.
7. Documento de defensa (preguntas/respuestas) creado en Docs: https://claude.ai/code/artifact/cc0817af-9e1f-4383-9663-ff35e3ebd94f (13 secciones; sirve de contexto sobre qué debo poder defender).

## 4. Problemas y pendientes conocidos (prioridad sugerida)

1. **Regla de privacidad**: `misplacedReports` es legible por cualquier usuario autenticado; restringir a `admin_carril` y `admin_sistema` en `firestore.rules` y desplegar reglas.
2. `vision/detect.py` aún reporta mal estacionado de inmediato (cooldown 180 s): **portar la lógica de minutos quieto** de `parkingTracker.ts` y alinear con `misplacedDwellMinutes`.
3. **Validar en navegador real (desplegado)** el barrido con `parking_test.mp4` (y rendimiento con video 4K): mapeo, auto-confirmación, eventos, mal estacionado, buscador.
4. **Evidencia para la defensa**: etiquetar 200–500 fotogramas de varios carriles/horarios y medir precisión/recall/F1 con `vision/evaluate.py`; comparar YOLO26 n/s/m con YOLOv8/11 (línea base) en velocidad y precisión (objetivo del perfil: comparación formal de modelos); registrar latencia extremo a extremo (mediana y p95) y lecturas/escrituras de Firestore.
5. App móvil: completar perfil, favoritos, avisos con sesión; notificaciones push (Expo/FCM; Cloud Functions requeriría Blaze, evaluar alternativa); APK con EAS.
6. Notificaciones push a conductores: no implementadas (solo alertas internas al administrador).
7. Pruebas: de integración, rendimiento, usabilidad (SUS), pruebas de reglas con emulador, encuesta de evaluación (n ≥ 68).
8. Cámaras reales: RTSP/ONVIF, reconexión, estado obsoleto («sin señal»), carga.
9. Documento escrito: backlog, requerimientos, UML, BD, Cap. II–V, costos y sostenibilidad (Cap. IV/V sin cifras).
10. Higiene: borrar `_tmp/`, actualizar `vision/README.md` (menciona YOLOv8), commit y push cuando yo lo indique, tablero GitHub Projects/Kanban para evidencia.
11. Limitaciones aceptadas: alineación solo por traslación (giros fuertes aproximados), sin lectura de placas, carriles fuera de vista conservan su último estado, Nominatim ~1 consulta/s, OSRM público sin garantía de disponibilidad.

## 5. Cómo debes trabajar en este repositorio

- Lee primero `claude/estado-vision-artificial.md`, `claude/plan-de-continuacion.md` y `firestore.rules`; luego el código relevante a mi pedido. No reescribas archivos completos sin necesidad.
- Si cambias tipos o reglas, actualiza: `src/types/index.ts`, `src/mock/data.ts` (modo demo), `firestore.rules`, y avísame cuándo hay que desplegar reglas (`firestore:rules`).
- Si cambias ajustes (`settings`), actualiza `src/services/settings.service.ts`, `src/types/index.ts`, `src/pages/SettingsPage.tsx` y los valores por defecto del mock.
- Añade o actualiza pruebas en `src/**/*.test.ts` para lógica nueva en `src/core`. Yo ejecuto `npm test`, `npm run build` y el despliegue en mi PC (en el entorno de Linux no se pueden ejecutar `vitest`/`oxlint` porque `node_modules` es de Windows; haz verificación por lectura y, si puedes, con scripts aparte).
- Para cambios de visión, valida con el video `vision/parking_test.mp4` y compara contra la referencia (mosaico 2087×785, 20 cajones).
- Al terminar, entrégame: (a) qué cambió y en qué archivos, en pocas líneas; (b) qué debo probar en la versión desplegada; (c) **un único bloque de comandos** de despliegue en PowerShell. Y, si es duradero, actualiza `claude/estado-vision-artificial.md` en el Project.

## 6. Mi primera petición para este chat

Trabaja en este orden. Termina cada tarea, verifícala y dame el bloque de despliegue antes de pasar a la siguiente. No me pidas confirmación entre tareas salvo que haya una decisión mía de por medio.

**Tarea 1 — Privacidad de `misplacedReports` (reglas).**
En `firestore.rules`, restringe la lectura de `misplacedReports` a `admin_carril` y `admin_sistema` (hoy cualquier usuario autenticado puede leerla). Antes, revisa que ninguna pantalla ni servicio del rol conductor (web: `src/services/misplaced.service.ts`, páginas; móvil: `mobile/src`) lea esa colección, y corrígelo si lo hace. Mantén la escritura como está salvo que veas un riesgo. Si es posible, añade una prueba o verificación de la regla. Dame el bloque de despliegue con `firestore:rules`.

**Tarea 2 — «Minutos quieto» en el agente Python.**
Porta a `vision/detect.py` (y revisa `vision/agent.py`, `detect_live.py`, `tracking`/`pipeline` si lo usan) la lógica de `src/core/parkingTracker.ts`: un vehículo se reporta como mal estacionado solo tras N minutos quieto fuera de un espacio (leer `misplacedDwellMinutes` de Firestore `settings`, 3 por omisión), con captura recortada como evidencia y sin duplicar reportes del mismo vehículo. Sustituye el reporte inmediato con cooldown de 180 s. Añade pruebas en `vision/test_*.py`.

**Tarea 3 — Conjunto etiquetado y `evaluate.py`.**
Prepara el flujo para medir precisión, recall y F1 de ocupación por espacio con `vision/evaluate.py`: cómo extraer 200–500 fotogramas de varios videos, formato de etiquetas (libre/ocupado por espacio) y una hoja o CSV de resultados. Si no hay datos etiquetados todavía, déjame la guía paso a paso de cómo etiquetarlos y el script listo; no inventes cifras.

**Tarea 4 — Comparación formal de modelos.**
Prepara un script que compare YOLO26 n/s/m y YOLOv8 (línea base) en velocidad (ms/inferencia, mediana y p95) y precisión sobre los fotogramas etiquetados, y exporte un CSV. Solo ejecuta lo que pueda correr; lo que requiera mi PC, déjalo con instrucciones exactas en PowerShell.

Al final de cada tarea dame: archivos cambiados (breve), qué probar en lo desplegado y el bloque único de comandos. Actualiza `claude/estado-vision-artificial.md` al terminar las 4 tareas.
