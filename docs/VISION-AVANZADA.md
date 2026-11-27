# Visión avanzada: detección, seguimiento y mapeo automático

Esta guía describe el núcleo de visión que comparten **imagen, video y cámara en vivo**. Todo el código está en `vision/`.

## 1. Qué había y qué se corrigió

| Problema encontrado | Causa | Corrección |
|---|---|---|
| Cajón "libre" aunque hubiera un auto un instante antes | Se decidía con un solo fotograma / votación de ciclo | Seguimiento de vehículos (`tracking.py`) y tiempos de confirmación por cajón (`occupancy_engine.py`): ocupado 3 s, libre 8 s |
| Un auto que pasa marcaba un cajón como ocupado | Solo se medía el solapamiento de cajas | Un vehículo cuenta como estacionado solo tras ≥ 2 s quieto; en movimiento → *indeterminado* |
| Autos que invaden dos cajones o parcialmente cubiertos se leían mal | Rectángulos contra rectángulos | Huella del vehículo (60 % inferior de la caja) contra **polígonos** de 4 puntos; el vehículo se asigna al cajón con mayor solape |
| Datos viejos en el mapa cuando la cámara fallaba | Se conservaba el último estado indefinidamente | Tras 30 s sin imagen válida → *indeterminado*; tras 60 s se escribe `status: "unknown"` |
| La cámara se mueve (dron, soporte flojo) y los cajones quedan desalineados | No se detectaba | `camera_motion.py` (correlación de fase): estados indeterminados hasta que la cámara vuelva o se remapee |
| Tres formas distintas de leer/decodificar/detectar | Código repetido por modo | Una sola tubería: `sources.py → pipeline.py → occupancy_engine.py` |
| Mapeo manual obligatorio | — | `automap.py`: propone los cajones desde rayas pintadas y vehículos; el administrador revisa |
| Dos procesos sobre la misma cámara/carril | No había control | `SingleInstance` (archivo de bloqueo con comprobación de proceso vivo) |

## 2. Arquitectura (un solo núcleo)

```
captura (sources.py)  ──►  calidad de imagen (stability.FrameQuality)
   imagen / video / vivo      │
                              ▼
                     movimiento de cámara (camera_motion.py)
                              │
                              ▼
        detección (vision_core.YoloDetector: imgsz, mosaicos, ByteTrack/BoT-SORT opcional)
                              │  filtros (stability.filter_detections)
                              ▼
        seguimiento (tracking.IoUTracker | pipeline.ExternalTracks)
                              ▼
        ocupación por polígono (occupancy_engine.py)  →  libre / ocupado / indeterminado
                              ▼
   visualización (pipeline.draw_result)      persistencia (detect_live.py → Firestore)
```

Cada etapa se prueba por separado y sin modelo (`test_*.py`).

## 3. Estados y reglas

* **libre**: sin vehículo sobre el cajón durante 8 s seguidos.
* **ocupado**: un vehículo cubre ≥ 35 % del cajón y lleva ≥ 2 s quieto, durante 3 s seguidos.
* **indeterminado**: vehículo en movimiento, cobertura parcial (12–35 %), invadido por el vehículo de otro cajón, calibrando (primeros 3 s), imagen inválida, cámara movida o sin imagen reciente. **Nunca se cuenta como libre** en los contadores del carril cuando persiste (> 60 s).
* Calentamiento: los primeros 3 s tras iniciar (o tras mover la cámara) todo es *indeterminado*; así un auto aún sin confirmar no aparece como "libre".
* Una **foto** no tiene historial: cada vehículo detectado se toma como estacionado y los estados salen al instante.

Umbrales en `occupancy_engine.EngineConfig`.

## 4. Mapeo automático (`automap.py`)

1. **Rayas pintadas** (OpenCV): CLAHE + *top-hat* para resaltar trazos claros y finos, se tapan los vehículos, Hough probabilística, orientación dominante, agrupación de rayas paralelas y un cajón entre cada par consecutivo.
2. **Vehículos** (respaldo o complemento): filas de autos alineados dan la dirección y el paso; se deducen los cajones vacíos entre ellos.
3. Con `--count N` se recorta a los de mayor confianza o se prolongan las filas.

Cada cajón lleva `confidence`, `source` (`lines` / `vehicles` / `extrapolated`) y `needsReview`. El resultado es siempre **`status: "proposed"`**; nada se confirma solo.

> Coordenadas: son del **plano de la imagen** de una cámara (0–1). No son GPS. Ubicar los cajones en el mapa exige la georreferenciación del carril (latitud/longitud del carril ya existente); este módulo no inventa posiciones geográficas.

### Flujo recomendado

```powershell
cd vision
# 1) Foto, video o cámara → propuesta (nada se escribe en Firebase)
python analyze.py --source foto.jpg --auto-map --count 12 --out resultado
python analyze.py --source parking.mp4 --auto-map --out resultado
python analyze.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --auto-map --max-seconds 30 --out resultado   # cámara IP

# 2) Revise resultado/mapping.jpg (verde = rayas, azul = vehículo, amarillo = deducido)
# 3) Simulación y luego escritura (usa los espacios que el carril ya tiene)
python push_mapping.py --mapping resultado/mapping.json --lane-id lane-001
python push_mapping.py --mapping resultado/mapping.json --lane-id lane-001 --apply
# 4) En la app: Cámaras → Mapeo: aparece el aviso "propuestos sin revisar"; ajuste y Guardar = confirmado
```

Con un **video**, se revisan `--map-frames` fotogramas (6 por defecto): se conservan los vehículos que se repiten en el mismo sitio y se avisa si la cámara se movió durante el muestreo (propuesta parcial).

## 5. Ejecución en vivo

```powershell
python detect.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --lane-id lane-001 --camera-id cam-001   # IP/RTSP (la clave se lee de la PC)
python detect.py --source parking_test.mp4 --lane-id lane-001                          # video
python detect.py ... --engine legacy      # motor anterior (rectángulos y votación)
```

Opciones nuevas: `--engine`, `--tiles 1|2|3`, `--tracker iou|bytetrack|botsort`, `--unknown-after`, `--imgsz`, `--conf` (por defecto 0.30 con polígonos).

* Reconexión automática con espera creciente (hilo lector con solo el último fotograma: sin atraso acumulado).
* Un solo proceso por carril; segundo intento → mensaje claro y salida.
* `Ctrl+C` libera la cámara, el archivo de bloqueo y marca la cámara como `offline`.
* Las credenciales de la URL nunca se imprimen (`rtsp://***@host`).

### Qué se escribe en Firestore (mismo esquema)

* `spaces/{id}`: `status` (`available`/`occupied`/`unknown`), `detectedStatus`, `confidence`, `source`, `lastUpdated`. Un cajón indeterminado **no pisa** el último estado confiable hasta 60 s.
* `lanes/{id}`: `occupiedSpaces`, `availableSpaces` (= total − ocupados − indeterminados persistentes), `unknownSpaces`, `updatedAt`.
* `cameras/{id}`: latido con fps, ms de inferencia, fotogramas descartados, reconexiones (sin "precisión" inventada).
* Solo se escribe cuando algo cambia o cada 60 s (`ChangeGate`): protege la cuota del plan gratis.
* `spaces` nuevos campos opcionales: `polygon`, `mappingStatus` (`proposed`/`confirmed`). Las reglas (`firestore.rules`) los validan.

## 6. Alternativas evaluadas

| Opción | Estado | Cuándo conviene |
|---|---|---|
| A. YOLOv8 ajustado (`--imgsz 960`, `--conf`) | **por defecto** | siempre; es lo más barato de medir |
| B. + seguimiento (IoU propio / ByteTrack / BoT-SORT) | **implementado**, `--tracker` | el IoU propio basta con cámara fija; ByteTrack/BoT-SORT si hay cruces o pocos fps |
| C. Segmentación (`yolov8n-seg`) | no integrada | solo si las cajas rectas no separan vehículos muy pegados; se puede pasar con `--model` |
| D. Fine-tuning con fotos propias del lote | **recomendado a medio plazo** | el modelo COCO genérico falla con vistas cenitales de dron; con 200–500 fotos etiquetadas mejora mucho |
| E. ROI y mosaicos (`--tiles 2`) | **implementado** | vehículos pequeños en cámaras altas; cuesta 4–5× más tiempo por imagen |
| Caja orientada (`yolov8n-obb`, DOTA) | disponible, **no sirve con dron cercano** | entrenado con imágenes de satélite; en el video de prueba detectó 0 autos. Solo para vistas muy lejanas |

No se cambió de modelo "por novedad": cada opción se mide con `evaluate.py`.

## 7. Evaluación reproducible

```powershell
# Verdad: CSV  second,space_id,occupied   (etiquetada a mano)
python evaluate.py --video parking_test.mp4 --truth verdad.csv --rois cajones.json ^
    --model yolov8n --model yolov8s --imgsz 640 --imgsz 960 --tiles 1 --tiles 2 --json comparacion.json
```

* División cronológica 70 % calibración / 30 % validación (sin mezclar fotogramas vecinos).
* Informa precisión, recall, F1, exactitud, matriz de confusión (VP/FP/FN/VN), latencia media y p95, y la tabla comparativa de configuraciones.
* El motor de polígonos se mide aparte y **reporta cuántos cajones dejó indeterminados** (se abstiene en vez de adivinar).
* `analyze.py` imprime fps, ms de inferencia (media/p95), CPU/RAM (si `psutil` está instalado), número de cambios de estado por cajón (parpadeo) y fotogramas descartados.
* Para estabilidad/reconexión: ejecute `analyze.py --source <rtsp> --max-seconds 600` y revise `stateChanges` y `framesDiscarded`.

## 8. Dependencias

`ultralytics`, `opencv-python`, `numpy`, `firebase-admin` (ya en `requirements.txt`). Opcional: `psutil` (CPU/RAM en `analyze.py`).

## 9. Pruebas

```powershell
cd vision
python test_stability.py; python test_geometry.py; python test_pipeline.py
python test_engine.py; python test_automap.py; python test_core.py; python test_live.py
```

Resultados verificados en el equipo de desarrollo: 20 + 15 + 1 + 20 + 7 + 21 + 3 pruebas en verde (motor, geometría, seguimiento, mapeo, fuentes, movimiento de cámara, pipeline, `analyze.py` de extremo a extremo y bucle en vivo con Firestore simulado y un video sintético).

**Lo que NO se ha medido todavía** (no se inventan cifras): precisión/recall del modelo en el lote real. Requiere etiquetar un video del lugar y correr `evaluate.py`. Lo único probado con imágenes reales fue el **mapeo por rayas** sobre dos fotogramas del video aéreo: propuso cajones entre las rayas blancas coincidentes con los autos visibles, marcados "por revisar".

## 10. Limitaciones conocidas

* Con vista cenital el modelo COCO etiqueta los autos como «cell phone» y el filtro normal los descarta: use `--aerial` (ver sección 12). Subir `--imgsz` por sí solo no ayudó en el video de prueba.
* El mapeo por rayas necesita rayas visibles y un paso entre ellas ≥ 4 % de la diagonal; si el lote se ve muy lejano, ajuste `MapConfig.pitch_min_frac`.
* La profundidad del cajón (largo) se estima; revise los recuadros en la app.
* Cámaras que se mueven continuamente (dron) no sirven para ocupación en vivo: quedan *indeterminadas* (es lo correcto) y sirven solo para proponer el mapeo.
* Guardar desde el editor de la app convierte los polígonos en rectángulos editables.
* Georreferenciación: el plano de la imagen no se convierte a latitud/longitud; el mapa usa la posición del carril.

## 11. Calibración paso a paso

1. Filme 2–5 min del lote en condiciones normales.
2. Etiquete a mano 15–30 instantes (CSV de la sección 7) y defina los cajones (`cajones.json`, rectángulos o `polygon`).
3. `python evaluate.py ...` con 2–3 configuraciones; elija la más rápida cuyo F1 de **validación** no sea claramente peor.
4. Si calibración ≫ validación → sobreajuste: etiquete más instantes.
5. Use `--conf`/`--imgsz`/`--tiles` elegidos en `detect.py`; ajuste `EngineConfig` solo si ve parpadeo (suba los tiempos) o lentitud (bájelos).

## 12. Vista cenital (dron o cámara en el techo)

Medido sobre `parking_test.mp4` (4 fotogramas, detecciones por fotograma; a ojo hay unos 8–10 autos por fotograma):

| Modelo y modo | f0 | f50 | f100 | f150 | ms/img (CPU nube) |
|---|---|---|---|---|---|
| yolov8n 640, solo vehículos | 0 | 1 | 1 | 1 | 80 |
| yolov8s 1280, solo vehículos | 4 | 2 | 1 | 2 | 740 |
| yolov8n-obb 1024 | 0 | 0 | 0 | 0 | 170 |
| yolo11m 960, `--aerial` | 7 | 6 | 2 | 2 | 1000 |
| yolo11x 960, `--aerial` | 12 | 8 | 6 | 8 | 2300 |

Causa: vistos desde arriba, los autos reciben la etiqueta `cell phone` (confianza 0.92–0.95), `tv`, `laptop` u otras. `--aerial` las acepta como vehículo si la confianza es ≥ 0.5, la caja ocupa ≥ 0.4 % del cuadro y su relación de lados (medida en píxeles) es de 1 a 3.2.

```powershell
python analyze.py --source frame.jpg --auto-map --aerial --model yolo11m --imgsz 960 --out resultado
python detect.py --source parking_test.mp4 --lane-id lane-001 --aerial --model yolo11m --imgsz 960
```

`yolo11x` es el más completo pero lento: úselo para mapear; en vivo pruebe `yolo11m` o `yolo11s` con GPU.

### Mosaico (cámara en movimiento)

```powershell
python mosaic_map.py --source parking_test.mp4 --out lote --model yolo11x
```

Alinea fotogramas con SIFT + RANSAC, arma un plano único, fusiona los vehículos de todos los fotogramas y propone los cajones. El `mapping.json` queda en coordenadas del **mosaico** (`mosaic-pixels-normalized`) y `push_mapping.py` lo rechaza a propósito: esas coordenadas no corresponden a la imagen de ninguna cámara. Es un plano de referencia para revisar y mapear a mano en la app, o para mostrar en una maqueta.
