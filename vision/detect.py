"""
Prueba de concepto de visión artificial para el sistema de estacionamiento.

Lee un video (cámara en vivo o archivo), detecta vehículos con YOLOv8 y
escribe el resultado directamente en Firestore, en las mismas colecciones
`lanes` y `spaces` que usa el frontend (src/services/lanes.service.ts).

No intenta resolver geometría de cámara real (mapear cada cajón de
estacionamiento a una región exacta del video) — eso es un proyecto en sí
mismo. Lo que sí demuestra, de punta a punta, es el pipeline completo que
pide el cronograma para este semestre: cámara/video -> detección con
YOLOv8 -> escritura en la base de datos -> la app ya construida lo muestra
en tiempo real. Con eso alcanza para una prueba de concepto defendible.

Estrategia simple: cuenta cuántos vehículos aparecen en el frame y marca
esa cantidad de espacios como "occupied" (los primeros N por número) y el
resto como "available", en el carril indicado.

USO:
    python detect.py --source 0 --lane-id lane-001
    python detect.py --source ruta/a/video.mp4 --lane-id lane-001 --display

Antes de correrlo, instala dependencias (ver requirements.txt) y coloca tu
archivo de credenciales de Firebase (service account) en este mismo folder
como "serviceAccountKey.json" (ver README.md de esta carpeta).
"""

import argparse
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import cv2
import firebase_admin
from firebase_admin import credentials, firestore
from google.cloud.firestore_v1.base_query import FieldFilter
from ultralytics import YOLO

# IDs de clase COCO que consideramos "vehículo".
# 2 = car, 3 = motorcycle, 5 = bus, 7 = truck
VEHICLE_CLASS_IDS = [2, 3, 5, 7]

HERE = Path(__file__).resolve().parent


def parse_args():
    parser = argparse.ArgumentParser(description="Detección básica de ocupación con YOLOv8")
    parser.add_argument(
        "--source",
        default="0",
        help='Fuente de video: "0" para la webcam por defecto, o una ruta a un archivo de video.',
    )
    parser.add_argument(
        "--lane-id",
        default="lane-001",
        help="ID del carril (documento en la colección 'lanes') a actualizar.",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=3.0,
        help="Segundos entre cada actualización escrita a Firestore (por defecto 3).",
    )
    parser.add_argument(
        "--model",
        default="yolov8n.pt",
        help="Modelo de YOLOv8 a usar (se descarga automáticamente la primera vez).",
    )
    parser.add_argument(
        "--credentials",
        default=str(HERE / "serviceAccountKey.json"),
        help="Ruta al JSON de credenciales de la cuenta de servicio de Firebase.",
    )
    parser.add_argument(
        "--display",
        action="store_true",
        help="Muestra una ventana con el video y las detecciones (requiere entorno gráfico).",
    )
    parser.add_argument(
        "--window-width",
        type=int,
        default=960,
        help="Ancho (en píxeles) de la ventana de video cuando se usa --display (por defecto 960).",
    )
    return parser.parse_args()


def init_firestore(credentials_path: str):
    cred_file = Path(credentials_path)
    if not cred_file.exists():
        print(
            f"No se encontró el archivo de credenciales en: {cred_file}\n"
            "Genera uno en Firebase Console -> Configuración del proyecto -> "
            "Cuentas de servicio -> Generar nueva clave privada, y guárdalo "
            "con ese nombre en esta carpeta.",
            file=sys.stderr,
        )
        sys.exit(1)

    cred = credentials.Certificate(str(cred_file))
    firebase_admin.initialize_app(cred)
    return firestore.client()


def open_source(source: str):
    # Si el usuario pasó un número (ej. "0"), es un índice de cámara.
    capture_source = int(source) if source.isdigit() else source
    cap = cv2.VideoCapture(capture_source)
    if not cap.isOpened():
        print(f"No se pudo abrir la fuente de video: {source}", file=sys.stderr)
        sys.exit(1)
    return cap


def get_ordered_spaces(db, lane_id: str):
    spaces_ref = db.collection("spaces").where(filter=FieldFilter("laneId", "==", lane_id))
    docs = list(spaces_ref.stream())
    spaces = [(doc.id, doc.to_dict()) for doc in docs]
    spaces.sort(key=lambda item: item[1].get("number", 0))
    return spaces


def update_occupancy(db, lane_id: str, vehicles_detected: int):
    spaces = get_ordered_spaces(db, lane_id)
    total = len(spaces)
    if total == 0:
        print(f"El carril '{lane_id}' no tiene espacios registrados en Firestore todavía.")
        return

    occupied = min(vehicles_detected, total)
    # Se guarda como texto ISO 8601 (no firestore.SERVER_TIMESTAMP) para que
    # coincida con el formato que usa el resto de la app (lanes.service.ts),
    # que espera un string parseable por new Date(...) en el frontend.
    now = datetime.now(timezone.utc).isoformat()

    batch = db.batch()
    for index, (space_id, _data) in enumerate(spaces):
        status = "occupied" if index < occupied else "available"
        batch.update(
            db.collection("spaces").document(space_id),
            {"status": status, "lastUpdated": now},
        )

    batch.update(
        db.collection("lanes").document(lane_id),
        {
            "occupiedSpaces": occupied,
            "availableSpaces": total - occupied,
            "updatedAt": now,
        },
    )
    batch.commit()

    print(
        f"[{time.strftime('%H:%M:%S')}] Carril {lane_id}: "
        f"{vehicles_detected} vehículo(s) detectado(s) -> "
        f"{occupied} ocupados / {total - occupied} disponibles (de {total} espacios)."
    )


def main():
    args = parse_args()
    db = init_firestore(args.credentials)
    model = YOLO(args.model)
    cap = open_source(args.source)

    print(f"Modelo cargado: {args.model}")
    print(f"Actualizando carril '{args.lane_id}' cada {args.interval} segundos.")
    print("Presiona 'q' en la ventana de video (si usas --display) o Ctrl+C para salir.\n")

    last_update = 0.0
    window_name = "Deteccion de vehiculos - presiona q para salir"
    window_ready = False

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print("Fin del video o no se pudo leer el frame.")
                break

            results = model(frame, classes=VEHICLE_CLASS_IDS, verbose=False)
            vehicles_detected = len(results[0].boxes)

            now = time.time()
            if now - last_update >= args.interval:
                update_occupancy(db, args.lane_id, vehicles_detected)
                last_update = now

            if args.display:
                annotated = results[0].plot()

                if not window_ready:
                    frame_height, frame_width = annotated.shape[:2]
                    scale = args.window_width / frame_width
                    window_height = int(frame_height * scale)
                    cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
                    cv2.resizeWindow(window_name, args.window_width, window_height)
                    window_ready = True

                cv2.imshow(window_name, annotated)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break
    except KeyboardInterrupt:
        print("\nDetenido por el usuario.")
    finally:
        cap.release()
        if args.display:
            cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
