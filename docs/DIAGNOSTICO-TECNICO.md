# Diagnóstico técnico y plan de mejora (2026-10-26)

Revisión del código actual antes de cambiar nada. Cada hallazgo indica el archivo donde se comprobó.
No se ejecutó el sistema con cámaras reales: lo que dependa de eso se marca como **por validar**.

> **Corrección al planteamiento:** el sistema **ya no usa YOLOv8**. Desde el 15/10 detecta con **YOLO26**
> (navegador: `public/models/yolo26{n,s,m}.onnx`; Python: `yolo26n` por defecto en `vision/vision_core.py`).
> YOLOv8n/s solo quedan como **línea base** de la comparación de modelos (`vision/compare_models.py`).

---

## 1. Arquitectura actual

| Capa | Tecnología | Dónde |
|---|---|---|
| Web de administración | React 19 + Vite + TypeScript + Tailwind, Leaflet | `src/` |
| Datos y usuarios | Firebase Auth + Firestore (tiempo real), Hosting. Sin Cloud Functions (plan gratuito) | `firestore.rules`, `src/services/*` |
| Detección en el navegador | YOLO26 ONNX + ONNX Runtime Web (WebGPU/WASM) | `src/services/yoloModel.ts`, `src/core/yolo.ts`, `src/pages/CameraConnectPage.tsx` |
| Detección en una PC | Python + Ultralytics (YOLO26) con cuenta de servicio de Firebase | `vision/detect.py`, `detect_live.py`, `pipeline.py`, `occupancy_engine.py` |
| Asistente local de cámaras | Servidor Python en `127.0.0.1:8765` (búsqueda ONVIF, RTSP→MJPEG, Digest/CORS) | `vision/agent.py`, `src/services/agent.service.ts` |
| App móvil | Expo/React Native: carriles para conductores, cuenta y **cámara con el celular** | `mobile/` |

Hay **dos caminos de detección** con lógica distinta (navegador y Python). Eso duplica el trabajo y produce
diferencias de comportamiento (ver 3 y 5).

## 2. Detección de vehículos

- Modelos **preentrenados en COCO** (clases car, truck, bus, motorcycle). **No hay ajuste fino** ni datos propios
  etiquetados. Las herramientas para medir ya existen (`dataset.py`, `evaluate.py`, `compare_models.py`), pero
  **todavía no hay mediciones de precisión**. Velocidad medida en tu PC (19/10): yolo26n 31 ms, yolo26s 61 ms, yolo26m 145 ms.
- Vista cenital (dron): los autos salen como «cell phone»/«tv». Existe un modo aéreo que acepta esas etiquetas
  (`--aerial`, `src/core/aerial.ts`). Es un parche, no un modelo entrenado para esa vista.
- **Vista lateral:** COCO detecta bien autos de costado y de frente, que es su caso típico. El problema real no es
  detectar el auto: es **decidir a qué cajón pertenece** cuando los autos se tapan entre sí (ver 3).
- **Seguimiento:** Python tiene un seguidor IoU propio y ByteTrack/BoT-SORT opcionales (`tracking.py`). La web
  tiene `ParkingTracker` (IoU) solo para «mal estacionado».

**Conclusión:** entrenar un modelo **no** resolvería por sí solo la oclusión ni el mapa. El ajuste fino
solo conviene **después** de medir con datos etiquetados de Cochabamba, y solo si el recall de autos es bajo
(de noche, con lluvia o autos parcialmente tapados).

## 3. Cajones y ocupación

- Cada cajón (`spaces`) tiene **una** región en la imagen de **una** cámara (`roi` o `polygon`, coordenadas 0–1) y un
  `cameraId` (`src/types/index.ts`).
- **Python (motor por defecto, `occupancy_engine.py`):** tiene **tres estados**: libre, ocupado e **indeterminado**.
  Marca indeterminado cuando el auto cubre el cajón solo en parte, cuando la cámara se movió o cuando no hay imagen.
- **Navegador (`lanes.service.ts → applyDetections`):** es **binario**. Si no ve un auto en el cajón, lo marca
  **libre**. Un auto tapado por otro termina como **cajón libre**, justo lo que el requisito prohíbe.
- **Sin cajones mapeados**, el navegador cae a un «conteo simple»: marca ocupados los primeros N cajones según
  cuántos autos vio. Es engañoso en un piloto real.

## 4. Mapa del lote

- `aerialScan.ts`, `aerialMap.ts` y `mosaic_map.py` arman un **mosaico desde un dron o una cámara cenital que barre**,
  con cajones deducidos de rayas y autos. Verificado offline con `parking_test.mp4`, pero solo sirve para vista desde arriba.
- `autoMap.ts` y `automap.py` proponen cajones a partir de autos quietos y líneas, **en el plano de la imagen de cada cámara**.
  Funciona con vista lateral, porque no necesita perspectiva, pero no produce un plano común del lote.
- Corrección manual: `RoiEditor.tsx` (editar polígonos sobre una foto o video) y la maqueta (`LotMaquetaPage.tsx`).
- **No hay calibración de cámara** (homografía, corrección de lente). Sin ella no se pueden ubicar autos de varias
  cámaras laterales en un plano común.

## 5. Varias cámaras por estacionamiento

- Se pueden registrar varias cámaras por carril (`cameras`). En el navegador, cada cámara solo evalúa los cajones con
  su `cameraId`, y los contadores del carril se recalculan con todos los cajones (`syncLaneSpaceCountsRemote`).
- **Problema en Python:** `get_ordered_spaces` (`vision/detect.py`) trae **todos** los cajones del carril sin
  filtrar por cámara, y `write_states` (`detect_live.py`) reescribe los contadores del carril solo con lo suyo.
  Con dos cámaras en Python en el mismo carril, cada una juzgaría cajones que no ve y pisaría los contadores de la otra.
- **No hay fusión:** un cajón visto por dos cámaras no se puede representar (un solo `cameraId`). Tampoco se puede
  usar una segunda cámara para resolver una oclusión.
- Cámaras 360°/ojo de pez/multilente: **no hay soporte específico** (ni corrección de distorsión). Muchas de estas
  cámaras ya entregan canales «desenrollados» por RTSP; cada canal podría tratarse como una cámara aparte.

## 6. Conexión de cámaras

- Asistente para agregar cámara (`AddCameraWizard.tsx`): cámara del equipo, URL HTTP/MJPEG, RTSP, archivo y **celular**.
- Búsqueda en la red (`LanDiscovery.tsx` + `agent.py /discover`): ONVIF y puertos habituales. **Requiere el asistente
  local abierto** y que la PC esté en la misma subred que las cámaras.
- Plantillas de URL por marca (`cameraUrls.ts`: Hikvision, Dahua, Reolink…).
- Diagnóstico: latido y estado de la cámara (`send_heartbeat`, `set_camera_state`), mensajes de error de acceso a la cámara.

## 7. Celular como cámara (a retirar)

| Dónde | Qué es |
|---|---|
| `src/components/cameras/PhonePairingCard.tsx`, `AppPairingCard.tsx` | QR/código para emparejar un celular |
| `src/core/pairing.ts` (+ prueba) | Formato del código de emparejamiento (**ojo:** `safeNextPath` lo usa el login: no se borra entero) |
| `src/core/cameraSources.ts`, `types/index.ts` | Tipo de conexión `phone` |
| `src/pages/CameraConnectPage.tsx` | Modo «celular» y envío automático |
| `vision/agent.py` | `/pairing`, `/live/<carril>` y el puerto **8766 abierto a la red local** (`/ingest`) |
| `mobile/App.tsx`, `mobile/src/screens/CameraScreen.tsx`, `mobile/src/lib/pairing.ts` | Pestaña «Cámara» de la app |

Se conserva la app móvil para conductores (carriles, mapa, cuenta). El campo «teléfono» de los usuarios no tiene relación con esto y se mantiene.

## 8. Seguridad y credenciales

| # | Hallazgo | Riesgo | Dónde |
|---|---|---|---|
| S1 | `cameras` es legible por **cualquier usuario con sesión**, incluidos conductores: IP, URL de flujo y usuario de cada cámara | Alto | `firestore.rules` (`match /cameras`) |
| S2 | Si alguien pega `rtsp://usuario:clave@ip/...` en el asistente, la URL **se guarda tal cual** en Firestore | Alto | `AddCameraWizard.tsx` → `buildStreamUrl` |
| S3 | `maskCredentials` no oculta credenciales dentro de una URL **codificada** (`src=rtsp%3A%2F%2Fuser%3Aclave%40…`) que pasa por el asistente | Medio | `cameraUrls.ts`, `CameraConnectPage.tsx` |
| S4 | Usuario y clave viajan como parámetros de URL al asistente local (`/fetch?user=&pass=`). Queda en el historial del navegador | Medio (local) | `agent.service.ts` |
| S5 | `mobile/.gitignore` **no** excluye `google-services.json`. `mobile/.env` sí queda excluido por la regla `.env` de la raíz | Bajo-medio (clave de Firebase pública por diseño, pero no debe versionarse) | `mobile/.gitignore` |
| S6 | Variables `VITE_FIREBASE_*` en el navegador: **correcto**, la configuración web de Firebase es pública por diseño. La protección la dan las reglas | — | `src/config/firebase.ts` |
| S7 | `serviceAccountKey.json` está en `.gitignore`. **Falta comprobar el historial de git** (no tengo acceso a `.git`) | Por validar | `vision/` |

No se encontraron contraseñas ni claves escritas directamente en el código fuente. Las capturas de «mal estacionado»
(`imageUrl` en `misplacedReports`) pueden mostrar placas y personas, y **no tienen plazo de borrado**.

## 9. Privacidad, cookies y términos

- **No existen** política de privacidad, aviso de videovigilancia, banner de cookies ni términos y condiciones.
- Lo que la web guarda en el navegador: sesión de Firebase Auth (IndexedDB), tema claro/oscuro (`localStorage`),
  origen del emparejamiento del celular (se va con la fase 4) y datos del modo demo. **No hay cookies de analítica
  ni de publicidad.** `analytics.service.ts` es estadística interna de ocupación, no rastreo.
- Servicios de terceros que reciben la IP del visitante: Google Fonts (`index.html`), mosaicos de OpenStreetMap,
  Nominatim (buscador), OSRM (rutas) y Google Sign-In.
- Las imágenes de las cámaras **se procesan en el equipo** que corre la detección (navegador o PC). **No se suben
  videos a Firebase**; sí se suben las **capturas recortadas** de vehículos mal estacionados.

## 10. Marco legal en Bolivia (verificación inicial; se profundiza en la fase 5)

- **No existe una ley general de protección de datos personales**: a septiembre de 2026 solo hay anteproyectos
  (AGETIC y la iniciativa de InternetBolivia.org). Tampoco existe una autoridad de protección de datos.
- Vigente: **Constitución, art. 130**, acción de protección de privacidad (acceso, oposición, rectificación y
  supresión de datos), y normas **sectoriales de telecomunicaciones** (DS 1391 y DS 1793), que exigen consentimiento expreso.
- No encontré todavía una norma específica de videovigilancia privada; falta verificarlo (y revisar reglamentos
  municipales de Cercado). Hasta entonces, el aviso a las personas grabadas se tratará como **buena práctica
  recomendada**, no como obligación confirmada.
- Fuentes: [Opinión, 16/09/2026](https://www.opinion.com.bo/tendencias/quien-queda-tus-datos-bolivia-todavia-tiene-ley-que-obligue-responder/20260916111314996213.html),
  [DLA Piper, act. 04/02/2026](https://www.dlapiperdataprotection.com/?c=BO&t=law),
  [AGETIC, anteproyecto 2024](https://agetic.gob.bo/wp-content/uploads/2024/08/DATOS-PERSONALES-PRESENTACION-ANTEPROYECTO-DE-LEY-2024-firmado.pdf).
  Los documentos legales que se redacten deben ser **revisados por un abogado** antes del piloto.

---

## 11. Arquitectura recomendada (detección y mapa)

Se separan cinco problemas que hoy están mezclados:

1. **Detección de vehículos** (YOLO26, sin cambios por ahora).
2. **Asignación auto → cajón por cámara**: en vista lateral se usa el **punto de apoyo** del auto (borde inferior de la
   caja), no el solapamiento. Un auto en primer plano tapa los cajones de atrás pero no «se apoya» en ellos.
3. **Estado del cajón con tres valores y memoria**: libre solo si la cámara **ve el cajón despejado**. Si una caja de
   un auto de adelante cubre el cajón, queda **«indeterminado (tapado)»** y conserva el último estado confiable, con un plazo.
4. **Fusión de cámaras por cajón** (no por vehículo, así no hay dobles conteos): un cajón puede tener una región en
   varias cámaras. **Ocupado** si alguna lo ve ocupado con confianza; **libre** solo si al menos una lo ve despejado y
   ninguna lo ve ocupado; si no, **indeterminado**.
5. **Mapa del lote**: plano esquemático por zonas, con los cajones agrupados por zona y cámara. Se dibuja desde la
   propuesta automática de cada cámara y se corrige a mano. La calibración por homografía (4 puntos por cámara) queda
   como **opción** para ubicar los cajones en un plano común. No es necesaria para contar la ocupación.

**Dónde corre:** para un piloto real conviene **un solo motor**. El de Python (`detect_live.py`) ya tiene tres
estados, seguimiento, calidad de imagen y reconexión, y puede guardar las credenciales de las cámaras **en la PC del
estacionamiento**, no en Firestore. El del navegador queda para demostraciones y pruebas con video.

## 12. Plan por fases

| Fase | Qué | Componentes | Criterio de aceptación | Límite que queda |
|---|---|---|---|---|
| 1 | Tres estados en el navegador, punto de apoyo, regla de oclusión, quitar el «conteo simple» engañoso | `lanes.service.ts`, `core/vision.ts`, `core/occupancy.ts`, `occupancy_engine.py` | Prueba sintética con un auto tapado: el cajón queda **indeterminado**, nunca libre. Pruebas pasan | Sin datos reales no hay cifras de precisión |
| 2 | Varias cámaras: filtrar por cámara en Python, regiones de un cajón en varias cámaras, regla de fusión, zonas | `types`, `firestore.rules`, `detect.py`, `detect_live.py`, `RoiEditor.tsx`, `lanes.service.ts` | Dos cámaras simuladas sobre los mismos cajones: sin duplicados y sin contradicciones | Calibración común opcional; 360° solo con canales desenrollados de la cámara |
| 3 | Conexión simple: asistente paso a paso, prueba de conexión obligatoria antes de activar, mensajes de diagnóstico | `AddCameraWizard.tsx`, `LanDiscovery.tsx`, `agent.py` | Se puede agregar una cámara RTSP sin escribir la URL a mano (si responde a ONVIF) | Otra subred o Wi-Fi aislado impiden la búsqueda: queda el ingreso manual guiado |
| 4 | Quitar el celular como cámara y documentar los requisitos de cámara | Tabla de la sección 7, `docs/REQUISITOS-CAMARAS.md` | No queda ninguna opción ni ruta de celular. El puerto 8766 se cierra | Requisitos como **objetivos de prueba** hasta medir |
| 5 | Privacidad, aviso de videovigilancia, aceptación registrada del administrador, aviso de almacenamiento local, términos | Páginas nuevas, `firestore.rules`, `users` | Textos accesibles desde la web; la aceptación queda registrada con fecha y versión | Revisión legal externa pendiente |
| 6 | Seguridad: S1–S7, plazo de borrado de capturas, registros sin credenciales | `firestore.rules`, `cameraSources.ts`, `cameraUrls.ts`, `agent.py`, `.gitignore` | Un conductor no puede leer `cameras`. Ninguna URL guardada contiene clave | Borrado automático sin Cloud Functions: lo hace el agente Python o un botón de administrador |
| 7 | Validación real con el plan de 10 escenarios y `GUIA-EVALUACION.md` | Docs + pruebas en estacionamiento | Cifras de precisión/recall reales por escenario | Depende de grabaciones y permisos del estacionamiento |

**Orden sugerido:** 6 (arreglos de seguridad rápidos: S1–S3) → 1 → 4 → 2 → 3 → 5 → 7.
La seguridad va primero porque S1 expone hoy los datos de las cámaras a cualquier conductor registrado.
