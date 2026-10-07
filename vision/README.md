# Visión artificial — detección de ocupación por espacio

Este folder es independiente del frontend (React/Vite). Es un script de Python que ejecuta el
pipeline completo: **cámara/video → detección con YOLOv8 → escritura en Firestore → la app web lo
muestra en tiempo real.**

A diferencia de la primera versión (que contaba vehículos totales y marcaba los primeros N espacios
como ocupados), ahora **cada espacio tiene su región de interés** y se evalúa por separado. Eso
permite además detectar usos indebidos del espacio.

## 1. Entorno

Necesitas **Python 3.10, 3.11 o 3.12**. En 3.13 y 3.14 todavía no hay ruedas de PyTorch
(dependencia de Ultralytics) y la instalación falla. Desde esta carpeta (`vision/`):

```
python -m venv venv
```

Actívalo:

- Windows (PowerShell): `venv\Scripts\Activate.ps1`
- Windows (cmd): `venv\Scripts\activate.bat`

## 2. Dependencias

```
pip install -r requirements.txt
```

Instala Ultralytics (YOLOv8), OpenCV y el SDK de administrador de Firebase. La primera ejecución
descarga `yolov8n.pt` (~6 MB).

## 3. Credenciales de Firebase (cuenta de servicio)

1. Firebase Console → tu proyecto → ⚙️ "Configuración del proyecto".
2. Pestaña "Cuentas de servicio" → "Generar nueva clave privada".
3. Renombra el archivo a `serviceAccountKey.json` y colócalo en esta carpeta.

**Importante:** da acceso total a la base. Ya está en `.gitignore`; no lo compartas.

## 4. Definir las regiones de cada espacio

En la aplicación web: **Cámaras → (cámara) → Mapeo de espacios**. Arrastra cada región sobre el
espacio pintado del encuadre. Puedes usar la cámara del equipo como fondo de referencia.

Con el botón **Exportar configuración** obtienes un JSON con los umbrales y las regiones, útil para
documentar la calibración de cada carril.

Si un carril no tiene regiones definidas, el script avisa y usa el conteo simple como respaldo.

## 5. Elegir el modelo

Todos los modelos ya están entrenados: no hay que entrenar nada. Se listan con:

```
python detect.py --list-models
```

| Clave | Qué hace | Descarga |
| --- | --- | --- |
| `yolov8n` (por defecto) | Detecta autos, buses, camiones y motos. La ocupación sale del mapeo. | automática (~6 MB) |
| `yolov8s` | Igual, más preciso con cámaras lejanas o de noche. | automática (~22 MB) |
| `yolo11n` | Generación nueva: precisión de `yolov8s` al costo del nano. | automática (~6 MB) |
| `yolov8n-obb` | **Caja orientada**: da el ángulo del vehículo, así que detecta si quedó torcido. | automática (~6 MB) |
| `yolov8s-obb` | Igual, versión mediana. | automática (~23 MB) |
| `pklot` | Modelo entrenado sobre estacionamientos: clasifica el cajón como `space-empty` / `space-occupied`. | **manual** |

Los de caja orientada están entrenados con DOTAv1 (imágenes aéreas), donde las clases 9 y 10 son
vehículo grande y vehículo chico: rinden mejor cuanto más alta esté la cámara.

Para el de PKLot: crea una cuenta gratuita en
[Roboflow Universe](https://universe.roboflow.com/brad-dwyer/pklot-1tros), descarga los pesos
entrenados y pásalos con `--model ruta/al/archivo.pt`. El script reconoce sus clases solo y deja de
usar geometría.

## 6. Correr el detector

```
python detect.py --source 0 --lane-id lane-001 --camera-id cam-001 --display
python detect.py --source 0 --lane-id lane-001 --model yolov8n-obb --angle-tolerance 25
```

| Opción | Para qué sirve |
| --- | --- |
| `--source` | `0` para la webcam, o la ruta a un video (`--source parking_test.mp4`), o una URL RTSP |
| `--lane-id` | carril de la colección `lanes` que se actualiza |
| `--camera-id` | cámara de la colección `cameras`: recibe el latido y el diagnóstico (FPS, inferencia) |
| `--model` | clave del catálogo o ruta a unos pesos `.pt` |
| `--angle-tolerance` | grados de desviación aceptados antes de reportar un vehículo torcido (solo con modelo orientado) |
| `--interval` | segundos entre escrituras a Firestore (por defecto 3) |
| `--conf` | confianza mínima de detección (debe coincidir con Configuración en la app) |
| `--overlap` | solapamiento mínimo vehículo/espacio para marcarlo ocupado |
| `--display` | muestra el video con las cajas detectadas y las regiones dibujadas |
| `--list-models` | muestra el catálogo y termina |

La cámara la puedes registrar desde la app (**Cámaras → Agregar cámara**): el asistente prueba la
conexión y te entrega este comando ya armado, con el `--camera-id` correcto.

Mientras corre, deja abierta la app (`npm run dev`) en el carril correspondiente: los espacios
cambian de estado solos, sin recargar.

## 7. Qué escribe en la base

- `spaces`: `status`, `detectedStatus`, `confidence`, `source: 'vision'`, `lastUpdated`.
- `lanes`: contadores de disponibles y ocupados.
- `occupancyHistory`: muestra horaria que alimenta estadísticas y reportes.
- `misplacedReports` y `notifications`: reportes informativos de mal estacionamiento
  (ocupación doble, fuera del espacio, doble fila y, con modelo orientado, vehículo torcido con sus
  grados de desviación), con un tiempo de espera para no repetirlos.
- `cameras`: latido, FPS y tiempo de inferencia para el panel de diagnóstico.

Si el carril está en **modo contingencia**, el script solo guarda lo que detecta en `detectedStatus`
y respeta el estado que registró el administrador a mano.

## 8. Detener

`Ctrl+C` en la terminal, o la tecla `q` en la ventana de video. Al salir marca la cámara como
desconectada.

## 9. Pruebas

```
python test_geometry.py
```

Prueba la geometría (ocupación, mal estacionamiento, ángulos, modelo de ocupación) con los mismos
casos que las pruebas de TypeScript, para que la app y el detector no se separen. No necesita
instalar nada: sustituye OpenCV, Ultralytics y Firebase por módulos vacíos, porque estas funciones
son matemáticas puras.

## Limitaciones honestas (para la documentación)

- El mapeo es rectangular con inclinación: no hay corrección de perspectiva, así que una cámara muy
  inclinada puede necesitar regiones más holgadas.
- `yolov8n.pt` es el modelo más liviano de la familia: corre sin GPU pero es el menos preciso.
- La detección de vehículo torcido **necesita** un modelo de caja orientada; con los modelos COCO
  normales no hay ángulo que comparar y esa comprobación no se hace.
- Los modelos orientados fueron entrenados con imágenes aéreas: con una cámara casi a nivel del
  suelo detectan peor que los COCO. Conviene probar los dos con el video del carril real.
- La calidad de la detección depende del encuadre, la iluminación y la resolución de la cámara.
