# Visión artificial — prueba de concepto de detección de ocupación

Este folder es independiente del frontend (React/Vite). Es un script de
Python que demuestra el pipeline completo que pide el cronograma para este
semestre: **cámara/video → detección con YOLOv8 → escritura en Firestore →
la app web ya construida lo muestra en tiempo real.**

No resuelve la geometría real de un estacionamiento (mapear cada cajón a
una región exacta del video con calibración de cámara) — eso es trabajo
para una siguiente etapa. Lo que hace es contar vehículos detectados en el
frame y marcar esa cantidad de espacios como "ocupados" en un carril real
de tu base de datos, para que puedas mostrar el sistema funcionando de
punta a punta.

## 1. Instala Python y crea un entorno virtual

Necesitas Python 3.10 o más nuevo. Desde esta carpeta (`vision/`):

```
python -m venv venv
```

Actívalo:

- Windows (PowerShell): `venv\Scripts\Activate.ps1`
- Windows (cmd): `venv\Scripts\activate.bat`

## 2. Instala las dependencias

Con el entorno virtual activado:

```
pip install -r requirements.txt
```

Esto instala Ultralytics (YOLOv8), OpenCV y el SDK de administrador de
Firebase para Python. La primera vez que corras el script, Ultralytics
descargará automáticamente el modelo `yolov8n.pt` (~6 MB) desde internet.

## 3. Descarga tus credenciales de Firebase (cuenta de servicio)

A diferencia del frontend (que usa las claves públicas del `.env`), este
script usa el **SDK de administrador**, que tiene permisos completos y no
depende de las reglas de seguridad de Firestore. Para obtenerlo:

1. Ve a [Firebase Console](https://console.firebase.google.com) → tu
   proyecto → ⚙️ (ícono de engranaje) → "Configuración del proyecto".
2. Pestaña "Cuentas de servicio".
3. Botón "Generar nueva clave privada" → confirma.
4. Se descarga un archivo `.json`. Renómbralo a `serviceAccountKey.json`
   y colócalo dentro de esta carpeta (`vision/serviceAccountKey.json`).

**Importante:** este archivo da acceso total a tu base de datos. Ya está
excluido en `.gitignore` (no se sube a git) — no lo compartas ni lo subas
a ningún repositorio público.

## 4. Corre el script

Con la webcam de tu laptop, actualizando el carril `lane-001` (uno de los
que ya sembraste con `seedFirestore.cjs`):

```
python detect.py --source 0 --lane-id lane-001 --display
```

- `--source 0` usa la cámara por defecto de tu computadora. Si tienes un
  video de un estacionamiento (descargado o grabado por ti), usa la ruta
  al archivo en su lugar: `--source "C:\ruta\a\video.mp4"`.
- `--display` abre una ventana mostrando el video con los vehículos
  detectados recuadrados. Quítalo si corres esto sin monitor (por ejemplo,
  en un servidor).
- `--interval 3` (por defecto) es cada cuántos segundos se escribe el
  resultado en Firestore, para no saturar la base de datos con cada frame.

Mientras corre, deja abierta la app web (`npm run dev`) en la página del
carril correspondiente (`/lanes/lane-001` o el mapa) — deberías ver los
espacios cambiar de estado en tiempo real conforme el script detecta más o
menos vehículos frente a la cámara.

## 5. Detener

`Ctrl+C` en la terminal, o la tecla `q` en la ventana de video si usaste
`--display`.

## Limitaciones honestas (para tu documentación/exposición)

- Es una prueba de concepto, no un sistema calibrado por espacio: cuenta
  vehículos totales en el encuadre, no distingue "espacio 3 ocupado" de
  "espacio 7 ocupado" con precisión geométrica.
- Requiere una cámara o video con buena vista del área de estacionamiento
  para que las detecciones sean razonables.
- El modelo `yolov8n.pt` es el más pequeño y rápido de la familia YOLOv8;
  es menos preciso que versiones más grandes, pero corre bien sin GPU.
