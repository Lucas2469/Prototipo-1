# Guía de evaluación: conjunto etiquetado y métricas

Objetivo: medir con datos reales la **precisión, el recall (exhaustividad) y el F1** del estado
libre/ocupado de cada cajón, y comparar modelos (YOLO26 n/s/m frente a YOLOv8 como línea base).
Las cifras salen solo de fotogramas que etiquetaste a mano. Sin etiquetas no hay cifras.

Herramientas (carpeta `vision/`):

| Archivo | Para qué |
|---|---|
| `dataset.py` | Exporta cajones, extrae fotogramas, abre la ventana de etiquetado y revisa el conjunto |
| `evaluate.py --dataset` | Mide un modelo sobre el conjunto (calibración/validación) y escribe la hoja CSV |
| `compare_models.py` | Compara varios modelos: velocidad (mediana y p95) y precisión, en un CSV |

Todos los comandos son para PowerShell, desde `vision\` y con el entorno del proyecto:

```powershell
cd C:\Users\LUCAS\Desktop\Prototipo-1-main\vision
.\venv\Scripts\Activate.ps1
```

Si PowerShell no deja activar el entorno, escribe `.\venv\Scripts\python.exe` donde dice `python`.

---

## 1. Grabar los videos

- **Cámara fija** (sin moverse durante el video), con el mismo encuadre con el que se mapearon los cajones.
- **Varios carriles y horarios.** Como mínimo: 2 carriles (o 2 encuadres) × 3 condiciones
  (mañana, mediodía o tarde, y noche o con sombra). Si llueve algún día, graba también.
- **Duración:** de 5 a 15 minutos cada uno. Con 2 s de separación entre fotogramas, un video de 10 min da hasta 300.
- Incluye **horas pico y horas vacías**, para que haya tanto cajones ocupados como libres.
- Copia los videos a `vision\dataset\videos\` (esa carpeta está en `.gitignore`).

## 2. Cajones de cada video

Si el carril ya está mapeado en la app, exporta sus cajones:

```powershell
python dataset.py cajones --lane-id <ID_DEL_CARRIL> --salida dataset\cajones\<ID_DEL_CARRIL>.json
```

Si un video tiene otro encuadre, mapea esa cámara en la app y exporta otra vez, o escribe el JSON a mano
(coordenadas de 0 a 1): `{"space-001": {"x":0.10,"y":0.40,"w":0.12,"h":0.20}, ...}`.

## 3. Lista de videos: `dataset\videos.csv`

```csv
video,cajones,condicion,carril
videos/carril1_manana.mp4,cajones/lane-001.json,dia,lane-001
videos/carril1_noche.mp4,cajones/lane-001.json,noche,lane-001
videos/carril2_tarde.mp4,cajones/lane-002.json,tarde,lane-002
```

`condicion` es libre (dia, tarde, noche, lluvia…). Los resultados salen separados por condición.

## 4. Extraer fotogramas (200–500 en total)

```powershell
python dataset.py extraer --dataset dataset --total 300
```

- Reparte los 300 entre los videos según su duración, con al menos 2 s entre fotogramas del mismo video.
  Los fotogramas casi iguales inflarían las cifras.
- Guarda los JPG en `dataset\frames\<video>\` y crea `dataset\etiquetas.csv`, con una fila por fotograma × cajón.
- Si lo repites con más videos, agrega filas nuevas sin borrar lo ya etiquetado.

## 5. Etiquetar

```powershell
python dataset.py etiquetar --dataset dataset
```

| Acción | Efecto |
|---|---|
| Clic izquierdo en un cajón | ocupado (rojo) → libre (verde) → ocupado… |
| Clic derecho | `?` = no se ve (amarillo): queda fuera de las métricas |
| `L` / `O` | Marca como libres / ocupados todos los cajones que falten en este fotograma |
| `C` | Copia las etiquetas del fotograma anterior (luego corrige lo que cambió) |
| `N` o espacio / `P` | Siguiente / anterior (guarda solo) |
| `F` | Salta al siguiente fotograma pendiente |
| `Q` | Guarda y sale. Puedes continuar otro día |

**Criterio (decídelo una vez y no lo cambies):**
- **Ocupado (1):** hay un vehículo detenido dentro del cajón, aunque sobresalga de las líneas. Una moto también cuenta.
- **Libre (0):** no hay vehículo. Una persona, un cono o una bolsa no ocupan el cajón.
- **No se ve (?):** más de la mitad del cajón está tapada (bus, árbol) o la imagen está demasiado oscura para decidir.
- Etiqueta **lo que ves**, no lo que diría el sistema. No mires los resultados del modelo antes de terminar.

**Tiempo estimado:** con `L`/`O`/`C`, de 5 a 10 s por fotograma. 300 fotogramas son de 30 a 50 minutos.

Para la defensa conviene que **otra persona etiquete de nuevo unos 30 fotogramas** y que anotes en cuántas
celdas coincidieron (acuerdo entre etiquetadores).

## 6. Revisar

```powershell
python dataset.py revisar --dataset dataset
```

Avisa si hay menos de 200 fotogramas completos, si una clase es menos del 15 % o si hay una sola condición.

## 7. Medir un modelo

```powershell
python evaluate.py --dataset dataset --model yolo26n --csv dataset\resultados.csv
```

- **Calibración/validación:** dentro de cada video, el primer 70 % (en orden de tiempo) sirve para elegir
  `--conf` y `--overlap`, y el 30 % final mide. La validación nunca se usa para ajustar.
- `--split video` reserva **videos completos** para validar: es la prueba más dura y responde a la pregunta
  «¿funciona en un carril u hora que no vio?». Necesita al menos 2 videos.
- La hoja `resultados.csv` se abre en Excel. Por corrida agrega: global de calibración, global de validación
  y una fila de validación por condición y por video. Cada corrida queda con fecha, sin borrar las anteriores.
- **Diagnóstico** que imprime el script: si la validación es mucho peor que la calibración, hay sobreajuste
  (falta variedad de horas o carriles). Si ambas son bajas, hay subajuste (revisar modelo, ángulo de la cámara o mapeo).

Columnas de la hoja: `fecha, modelo, tipo, imgsz, mosaicos, division, grupo, conjunto, muestras, precision,
recall, f1, exactitud, vp, fp, fn, vn, conf, overlap, lat_media_ms, lat_mediana_ms, lat_p95_ms,
poligonos_f1, indeterminados_pct`.

`poligonos_f1` e `indeterminados_pct` son del motor por defecto (tres estados): sobre los cajones que decidió,
y el porcentaje en que prefirió decir «indeterminado» en vez de adivinar.

**Detecciones duplicadas:** el script imprime (y guarda en `--json`, campo `duplicates`) cuántas veces quedaron dos
cajas sobre el mismo vehículo después del filtro (se solapan con IoU ≥ 0,4, o una casi entera dentro de la otra) y en
qué porcentaje de fotogramas. No va a la hoja CSV para no romper las hojas anteriores.

## 8. Comparación formal de modelos (YOLO26 frente a YOLOv8)

```powershell
# Solo velocidad, ya mismo (no necesita etiquetas):
python compare_models.py --video parking_test.mp4 --aerial --muestras 100

# Velocidad y precisión con el conjunto etiquetado (lo que va al documento):
python compare_models.py --dataset dataset --modelos yolo26n yolo26s yolo26m yolov8n yolov8s --base yolov8n --detalle dataset\resultados.csv
```

- Todos los modelos se miden con **los mismos fotogramas, el mismo `imgsz` (640) y el mismo equipo**.
  Los pesos se descargan solos la primera vez (requiere internet).
- **Velocidad:** se descartan 10 inferencias de calentamiento y luego se mide una por imagen.
  Se reporta mediana, p95 y media en ms (detector completo: preparar la imagen, el modelo y las cajas) y fps.
- **Precisión:** la de validación de `evaluate.py`, con su **IC 95 %** (bootstrap por fotograma).
  Cada modelo elige sus umbrales solo con la calibración, así la comparación es justa.
- **Frente a la línea base (`--base yolov8n`):** diferencia de F1, veces más rápido y **prueba de McNemar**
  sobre las mismas celdas. `mcnemar_b` = celdas que el modelo acierta y la base falla; `mcnemar_c` = al revés.
  `p < 0.05` indica una diferencia significativa. Si el IC 95 % de dos modelos se solapa y p ≥ 0.05, no se puede afirmar que uno sea más preciso.
- Salida: `dataset\comparacion_modelos.csv` (una fila por modelo y corrida). Columnas principales:
  `modelo, familia, parametros_M, tamano_MB, ms_mediana, ms_p95, fps_mediana, precision_val, recall_val, f1_val,
  f1_val_ic95_inf, f1_val_ic95_sup, dif_f1_vs_base, mcnemar_p, veces_mas_rapido_que_base`.

Buenas prácticas para que la velocidad sea comparable: laptop **enchufada**, modo de energía de máximo
rendimiento, sin otros programas pesados abiertos. Corre la comparación dos veces: si la mediana cambia más
de un 10 %, el equipo estaba ocupado.

**Limitación que hay que declarar:** esto mide la velocidad en Python (PyTorch). En la web el modelo corre en
ONNX Runtime Web (WebGPU o WASM) y su velocidad es otra. Para eso, usa la latencia que muestra la página de
cámara en el navegador.

## Qué reportar en el documento

- Tamaño del conjunto: fotogramas, celdas y su reparto por condición y carril (salida de `revisar`).
- Precisión, recall y F1 de **validación** (no de calibración), en global y por condición.
- La matriz de confusión (VP, FP, FN, VN) y, como limitación, el porcentaje de indeterminados.
- La tabla de `comparacion_modelos.csv`: ms (mediana y p95), F1 con IC 95 % y McNemar frente a YOLOv8, y el
  equipo en que se midió. Con esa tabla se justifica el modelo elegido (el más rápido cuyo F1 no sea significativamente peor).
