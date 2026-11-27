# YOLOv8 en el navegador

La pantalla Cámaras → Conectar analiza el video con **YOLOv8n** si encuentra el modelo en `public/models/yolov8n.onnx`; si no, usa COCO-SSD (menos preciso, sobre todo en tomas aéreas).

## Exportar el modelo (una sola vez)

Desde la carpeta `vision`:

    python -c "from ultralytics import YOLO; YOLO('yolov8n.pt').export(format='onnx', imgsz=640, opset=12)"
    mkdir ..\public\models
    copy yolov8n.onnx ..\public\models\yolov8n.onnx

Luego, en la raíz del proyecto: `npm install`, `npm run build` y `firebase deploy --only hosting`.

El archivo pesa ~12 MB y se descarga una vez por navegador (queda en caché). El motor de ONNX Runtime baja sus archivos .wasm de un CDN, por lo que se necesita internet la primera vez.

## Cómo se combina con los mosaicos

Cada fotograma se analiza completo y en 4 recortes con traslape (`buildTiles`); los resultados se unen sin duplicados (`mergePredictions`). Así se reconocen autos que en la imagen completa quedan muy pequeños.

## Vista aérea (dron) y modelo recomendado

Visto desde arriba, un auto no se parece a los autos con los que se entrenó COCO: el modelo lo llama
«cell phone», «tv», «laptop», «suitcase» o «boat». El mapeo automático tiene un modo aéreo
(casilla «Vista aérea (dron)» en Cámaras → Mapeo de espacios) que acepta esas etiquetas solo si la
caja tiene tamaño y forma de auto, alinea varios fotogramas del video y propone los cajones.

Con el video de prueba el modelo más grande vio mucho más: YOLOv8s ve pocos autos desde arriba;
YOLO11m ve bastantes más. Para usarlo en el navegador, desde `vision/`:

```powershell
yolo export model=yolo11m.pt format=onnx imgsz=640 opset=12
copy yolo11m.onnx ..\public\models\yolo11m.onnx
```

La web prueba primero `yolo11m.onnx`, luego `yolov8s.onnx` y `yolov8n.onnx`; usa el primero que exista.

## YOLO26 (recomendado)

`public/models/yolo26m.onnx` se exportó con `YOLO('yolo26m.pt').export(format='onnx', imgsz=640, opset=12, end2end=False)`
(`end2end=False` mantiene la salida `[1, 84, 8400]` que entiende el decodificador). En las 10 fotos del video del dron
detectó 5–9 vehículos por foto contra 0–5 de YOLO11m. Se prueba primero; si falta, se usa YOLO11m, YOLOv8s y YOLOv8n.

## Pila actual (octubre 2026)

- Navegador: YOLO26 m → s → n en `public/models` + ONNX Runtime Web 1.30 (motor en `public/ort`, WebGPU o WASM). Se eliminó el respaldo COCO-SSD/TensorFlow.js.
- Python (`vision/`): `ultralytics>=8.4` con `yolo26n/s/m/l/x` en el catálogo; `mosaic_map.py` usa `yolo26x` por defecto.
- Exportar un modelo nuevo: `python -c "from ultralytics import YOLO; YOLO('yolo26m.pt').export(format='onnx', imgsz=640, opset=12, end2end=False)"`.
