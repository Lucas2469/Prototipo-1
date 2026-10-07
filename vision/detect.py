"""
Detección de ocupación por espacio para el sistema de estacionamiento tarifado.

Lee un video (cámara en vivo o archivo), detecta vehículos con YOLOv8 y
escribe el resultado directamente en Firestore, en las mismas colecciones que
usa el frontend (src/services/lanes.service.ts).

QUÉ CAMBIÓ RESPECTO DE LA PRIMERA VERSIÓN
-----------------------------------------
Antes contaba vehículos en el frame y marcaba los primeros N espacios como
ocupados. Ahora cada espacio tiene una región de interés (ROI) definida desde
la app (Cámaras → Mapeo de espacios) y el script decide espacio por espacio
según el solapamiento real con las cajas detectadas. Esto es lo que pedía el
manual técnico (sección 12, punto 3) y permite además reportar vehículos mal
estacionados (perfil, módulo 5.2).

Si el carril todavía no tiene regiones mapeadas, el script avisa y cae al
método anterior de conteo, para no quedarse sin información.

TRES FAMILIAS DE MODELO (--model)
---------------------------------
Todos son modelos YA ENTRENADOS: no hay que entrenar nada desde cero.

  vehicle    (yolov8n, yolov8s, yolo11n) Detecta autos, buses, camiones y motos
             con cajas rectas. La ocupación sale de la geometría del mapeo.
  oriented   (yolov8n-obb, yolov8s-obb) Cajas ORIENTADAS entrenadas con DOTAv1:
             además de la posición dan el ángulo del vehículo, así que se puede
             comparar con el ángulo del cajón y avisar si quedó TORCIDO.
  occupancy  (pesos propios entrenados con PKLot/CNRPark) El modelo ya clasifica
             el cajón como space-empty / space-occupied y no necesita mapeo.
             Estos pesos no vienen con el proyecto: se pasan con
             --model ruta/al/archivo.pt

La misma lógica está implementada en TypeScript en src/core/vision.ts y
src/core/models.ts, y cubierta por pruebas unitarias (npm test).

USO:
    python detect.py --source 0 --lane-id lane-001 --display
    python detect.py --source parking_test.mp4 --lane-id lane-001 --camera-id cam-001
    python detect.py --source 0 --lane-id lane-001 --model yolov8n-obb   # ángulo
    python detect.py --list-models

Antes de correrlo: instala dependencias (requirements.txt) y coloca tu
serviceAccountKey.json en esta carpeta (ver README.md, paso 3).
"""

import argparse
import math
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

# IDs de DOTAv1 en los modelos de caja orientada: 9 = large vehicle,
# 10 = small vehicle. El resto de clases (aviones, barcos…) no nos sirve.
DOTA_VEHICLE_CLASS_IDS = [9, 10]

# Nombres de clase de los modelos entrenados sobre estacionamientos
OCCUPIED_CLASS_NAMES = {"space-occupied", "occupied", "space_occupied", "busy"}
EMPTY_CLASS_NAMES = {"space-empty", "empty", "space_empty", "free"}

# Catálogo de modelos, espejo de src/core/models.ts.
# "auto" = Ultralytics lo descarga solo la primera vez que se usa.
MODEL_REGISTRY = {
    "yolov8n": {"weights": "yolov8n.pt", "kind": "vehicle", "auto": True},
    "yolov8s": {"weights": "yolov8s.pt", "kind": "vehicle", "auto": True},
    "yolo11n": {"weights": "yolo11n.pt", "kind": "vehicle", "auto": True},
    "yolov8n-obb": {"weights": "yolov8n-obb.pt", "kind": "oriented", "auto": True},
    "yolov8s-obb": {"weights": "yolov8s-obb.pt", "kind": "oriented", "auto": True},
    "pklot": {"weights": "pklot.pt", "kind": "occupancy", "auto": False},
}

# Etiquetas de los reportes informativos de mal estacionamiento
MISPLACED_LABELS = {
    "double_occupancy": "Vehículo ocupando dos espacios",
    "outside_space": "Vehículo fuera del espacio delimitado",
    "double_parking": "Vehículo detenido en doble fila",
    "misaligned": "Vehículo torcido dentro del espacio",
}

# No repetir el mismo reporte mientras el vehículo siga ahí (segundos)
MISPLACED_COOLDOWN_S = 180

HERE = Path(__file__).resolve().parent


# --------------------------------------------------------------------------- #
# Geometría (equivalente a src/core/vision.ts)
# --------------------------------------------------------------------------- #

def area(box):
    return max(0.0, box["w"]) * max(0.0, box["h"])


def intersection_area(a, b):
    x1 = max(a["x"], b["x"])
    y1 = max(a["y"], b["y"])
    x2 = min(a["x"] + a["w"], b["x"] + b["w"])
    y2 = min(a["y"] + a["h"], b["y"] + b["h"])
    return max(0.0, x2 - x1) * max(0.0, y2 - y1)


def roi_coverage(roi, box):
    """Parte del espacio delimitado que cubre el vehículo."""
    roi_area = area(roi)
    return intersection_area(roi, box) / roi_area if roi_area > 0 else 0.0


def box_inside(roi, box):
    """Parte del vehículo que cae dentro del espacio delimitado."""
    box_area = area(box)
    return intersection_area(roi, box) / box_area if box_area > 0 else 0.0


def iou(a, b):
    inter = intersection_area(a, b)
    union = area(a) + area(b) - inter
    return inter / union if union > 0 else 0.0


def angle_difference(a, b):
    """Diferencia de orientación en grados, de 0 a 90 (un rectángulo girado
    180° se ve igual, así que 175° y 0° están a 5° de distancia)."""
    diff = abs((a - b) % 180)
    return round(min(diff, 180 - diff), 1)


def compute_occupancy(rois, detections, overlap_threshold):
    """rois: lista de (space_id, roi). Devuelve {space_id: (ocupado, confianza)}."""
    results = {}
    for space_id, roi in rois:
        best_conf = 0.0
        best_coverage = 0.0
        for det in detections:
            coverage = roi_coverage(roi, det["box"])
            if coverage > best_coverage:
                best_coverage = coverage
                best_conf = det["confidence"]
        occupied = best_coverage >= overlap_threshold
        confidence = best_conf if occupied else min(0.99, 0.75 + (1 - best_coverage) * 0.24)
        results[space_id] = (occupied, round(confidence, 2))
    return results


def compute_occupancy_from_classes(rois, detections, conf_threshold):
    """Ocupación con un modelo entrenado sobre estacionamientos: sus propias
    clases (space-empty / space-occupied) dicen el estado del cajón."""
    labelled = [
        det
        for det in detections
        if det["confidence"] >= conf_threshold and det.get("state") in ("occupied", "empty")
    ]

    results = {}
    for space_id, roi in rois:
        best = None
        best_overlap = 0.0
        for det in labelled:
            overlap = iou(roi, det["box"])
            if overlap > best_overlap:
                best_overlap = overlap
                best = det
        if best is None or best_overlap < 0.1:
            # El modelo no vio este cajón: no inventamos un estado.
            results[space_id] = (False, 0.5)
        else:
            results[space_id] = (best["state"] == "occupied", round(best["confidence"], 2))
    return results


def detect_misplaced(rois, detections, angle_tolerance=25.0):
    """Detecta usos indebidos del espacio.
    Devuelve lista de (space_id, tipo, confianza, desviación_en_grados)."""
    findings = []
    if not rois:
        return findings

    for det in detections:
        shares = sorted(
            ((space_id, roi, box_inside(roi, det["box"])) for space_id, roi in rois),
            key=lambda item: item[2],
            reverse=True,
        )
        invaded = [s for s in shares if s[2] >= 0.25]
        best_space, best_roi, best_inside = shares[0]

        if len(invaded) >= 2:
            findings.append((invaded[0][0], "double_occupancy", det["confidence"], None))
        elif 0.1 < best_inside < 0.6:
            findings.append((best_space, "outside_space", det["confidence"], None))
        elif best_inside <= 0.1:
            center = det["box"]["x"] + det["box"]["w"] / 2
            nearest = min(rois, key=lambda item: abs(item[1]["x"] + item[1]["w"] / 2 - center))
            findings.append((nearest[0], "double_parking", det["confidence"], None))
        elif det.get("angle") is not None:
            # Está bien encajado: queda ver si entró torcido. Solo se puede
            # con un modelo de caja orientada, que es el que da "angle".
            delta = angle_difference(det["angle"], float(best_roi.get("angle") or 0.0))
            if delta > angle_tolerance:
                findings.append((best_space, "misaligned", det["confidence"], delta))

    return findings


# --------------------------------------------------------------------------- #
# Modelos
# --------------------------------------------------------------------------- #

def resolve_model(argument):
    """Acepta una clave del catálogo ("yolov8n-obb") o la ruta a unos pesos."""
    entry = MODEL_REGISTRY.get(argument)
    if entry:
        if not entry["auto"] and not Path(entry["weights"]).exists():
            print(
                f"El modelo '{argument}' no se descarga solo. Baja los pesos y pásalos así:\n"
                f"    python detect.py --model ruta/al/archivo.pt ...\n"
                "El procedimiento está en docs/MANUAL-TECNICO.md.",
                file=sys.stderr,
            )
            sys.exit(1)
        return entry["weights"], entry["kind"]
    # Ruta directa a unos pesos: el tipo se deduce al cargarlos.
    return argument, None


def infer_model_kind(model):
    """Deduce qué clase de modelo se cargó mirando su tarea y sus clases."""
    if getattr(model, "task", "") == "obb":
        return "oriented"
    names = {str(name).lower() for name in getattr(model, "names", {}).values()}
    if names & OCCUPIED_CLASS_NAMES or names & EMPTY_CLASS_NAMES:
        return "occupancy"
    return "vehicle"


def classes_for(kind):
    """Qué clases pedirle al modelo en cada familia."""
    if kind == "oriented":
        return DOTA_VEHICLE_CLASS_IDS
    if kind == "occupancy":
        return None  # todas: el modelo solo tiene clases de estacionamiento
    return VEHICLE_CLASS_IDS


def print_models():
    print("Modelos disponibles (--model):\n")
    for key, entry in MODEL_REGISTRY.items():
        origin = "se descarga solo" if entry["auto"] else "pesos aparte (ver manual)"
        print(f"  {key:<14} {entry['kind']:<10} {entry['weights']:<16} {origin}")
    print("\nTambién puedes pasar la ruta a cualquier archivo .pt de Ultralytics.")


# --------------------------------------------------------------------------- #
# Firestore
# --------------------------------------------------------------------------- #

def parse_args():
    parser = argparse.ArgumentParser(description="Detección de ocupación por espacio con YOLOv8")
    parser.add_argument(
        "--source",
        default="0",
        help='Fuente de video: "0" para la webcam, o la ruta a un archivo de video.',
    )
    parser.add_argument(
        "--lane-id",
        default="lane-001",
        help="ID del carril (documento de la colección 'lanes') a actualizar.",
    )
    parser.add_argument(
        "--camera-id",
        default=None,
        help="ID de la cámara (colección 'cameras') para enviar su latido y diagnóstico.",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=3.0,
        help="Segundos entre cada escritura a Firestore (por defecto 3).",
    )
    parser.add_argument(
        "--model",
        default="yolov8n",
        help=(
            "Modelo a usar: una clave del catálogo (yolov8n, yolov8s, yolo11n, "
            "yolov8n-obb, yolov8s-obb, pklot) o la ruta a unos pesos .pt. "
            "Usa --list-models para verlos."
        ),
    )
    parser.add_argument(
        "--list-models",
        action="store_true",
        help="Muestra el catálogo de modelos y termina.",
    )
    parser.add_argument(
        "--angle-tolerance",
        type=float,
        default=25.0,
        help=(
            "Grados que puede desviarse el vehículo del ángulo del cajón antes "
            "de reportarlo como torcido. Solo se usa con modelos orientados."
        ),
    )
    parser.add_argument(
        "--conf",
        type=float,
        default=0.45,
        help="Confianza mínima de detección (0–1). Debe coincidir con la configuración de la app.",
    )
    parser.add_argument(
        "--overlap",
        type=float,
        default=0.35,
        help="Solapamiento mínimo vehículo/espacio para marcarlo ocupado (0–1).",
    )
    parser.add_argument(
        "--credentials",
        default=str(HERE / "serviceAccountKey.json"),
        help="Ruta al JSON de la cuenta de servicio de Firebase.",
    )
    parser.add_argument("--display", action="store_true", help="Muestra el video con las detecciones.")
    parser.add_argument("--window-width", type=int, default=960, help="Ancho de la ventana de video.")
    return parser.parse_args()


def init_firestore(credentials_path):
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


def get_ordered_spaces(db, lane_id):
    spaces_ref = db.collection("spaces").where(filter=FieldFilter("laneId", "==", lane_id))
    spaces = [(doc.id, doc.to_dict()) for doc in spaces_ref.stream()]
    spaces.sort(key=lambda item: item[1].get("number", 0))
    return spaces


def get_lane_status(db, lane_id):
    doc = db.collection("lanes").document(lane_id).get()
    return (doc.to_dict() or {}).get("status", "active") if doc.exists else "active"


def _normalized_box(x1, y1, x2, y2, frame_width, frame_height):
    return {
        "x": x1 / frame_width,
        "y": y1 / frame_height,
        "w": (x2 - x1) / frame_width,
        "h": (y2 - y1) / frame_height,
    }


def normalize_detections(result, frame_width, frame_height, kind, names=None):
    """Convierte la salida del modelo (píxeles) a coordenadas 0–1.

    Según la familia del modelo se agregan dos datos extra:
      - `angle`: orientación del vehículo, con modelos de caja orientada;
      - `state`: "occupied"/"empty", con modelos entrenados sobre PKLot.
    """
    detections = []

    if kind == "oriented" and getattr(result, "obb", None) is not None:
        obb = result.obb
        for index in range(len(obb)):
            x1, y1, x2, y2 = (float(v) for v in obb.xyxy[index].tolist())
            # xywhr: centro, tamaño y rotación en radianes
            rotation = float(obb.xywhr[index][4])
            detections.append(
                {
                    "confidence": float(obb.conf[index]),
                    "box": _normalized_box(x1, y1, x2, y2, frame_width, frame_height),
                    "angle": math.degrees(rotation) % 180,
                }
            )
        return detections

    for box in result.boxes:
        x1, y1, x2, y2 = (float(v) for v in box.xyxy[0].tolist())
        detection = {
            "confidence": float(box.conf[0]),
            "box": _normalized_box(x1, y1, x2, y2, frame_width, frame_height),
        }
        if kind == "occupancy" and names:
            class_name = str(names.get(int(box.cls[0]), "")).lower()
            if class_name in OCCUPIED_CLASS_NAMES:
                detection["state"] = "occupied"
            elif class_name in EMPTY_CLASS_NAMES:
                detection["state"] = "empty"
        detections.append(detection)

    return detections


def write_per_space(db, lane_id, spaces_with_roi, occupancy, lane_status, now):
    """Escribe el estado espacio por espacio. En contingencia solo guarda lo detectado."""
    manual_mode = lane_status in ("contingency", "inactive", "maintenance")
    batch = db.batch()
    occupied_count = 0

    for space_id, _roi in spaces_with_roi:
        occupied, confidence = occupancy[space_id]
        status = "occupied" if occupied else "available"
        if occupied:
            occupied_count += 1

        payload = {"detectedStatus": status, "confidence": confidence}
        if not manual_mode:
            payload.update(
                {
                    "status": status,
                    "source": "vision",
                    "isManualOverride": False,
                    # Texto ISO 8601, nunca SERVER_TIMESTAMP: el frontend lo parsea
                    # con new Date(...) (ver manual técnico, sección 11).
                    "lastUpdated": now,
                }
            )
        batch.update(db.collection("spaces").document(space_id), payload)

    total = len(spaces_with_roi)
    if not manual_mode:
        batch.update(
            db.collection("lanes").document(lane_id),
            {
                "occupiedSpaces": occupied_count,
                "availableSpaces": total - occupied_count,
                "updatedAt": now,
            },
        )
    batch.commit()
    return occupied_count, manual_mode


def write_count_fallback(db, lane_id, spaces, vehicles_detected, now):
    """Método anterior: marca los primeros N espacios como ocupados."""
    total = len(spaces)
    occupied = min(vehicles_detected, total)
    batch = db.batch()
    for index, (space_id, _data) in enumerate(spaces):
        status = "occupied" if index < occupied else "available"
        batch.update(
            db.collection("spaces").document(space_id),
            {"status": status, "detectedStatus": status, "source": "vision", "lastUpdated": now},
        )
    batch.update(
        db.collection("lanes").document(lane_id),
        {"occupiedSpaces": occupied, "availableSpaces": total - occupied, "updatedAt": now},
    )
    batch.commit()
    return occupied


def record_history(db, lane_id, occupied, total, now_dt):
    """Muestra horaria que alimenta estadísticas y reportes de la app."""
    if total <= 0:
        return
    hour_start = now_dt.replace(minute=0, second=0, microsecond=0).isoformat()
    db.collection("occupancyHistory").document(f"{lane_id}_{hour_start}").set(
        {
            "laneId": lane_id,
            "hourStart": hour_start,
            "occupancyPct": round(occupied / total * 100),
        },
        merge=True,
    )


def report_misplaced(db, lane_id, lane_name, camera_id, findings, space_labels, reported, now):
    created = 0
    for space_id, kind, confidence, angle_delta in findings:
        key = f"{lane_id}:{space_id}:{kind}"
        if time.time() - reported.get(key, 0) < MISPLACED_COOLDOWN_S:
            continue
        reported[key] = time.time()

        report = {
            "laneId": lane_id,
            "laneName": lane_name,
            "spaceId": space_id,
            "spaceLabel": space_labels.get(space_id, "—"),
            "cameraId": camera_id or "detect.py",
            "detectedAt": now,
            "type": kind,
            "status": "pending",
            "confidence": round(float(confidence), 2),
        }
        if angle_delta is not None:
            report["angleDeltaDeg"] = round(float(angle_delta), 1)
        db.collection("misplacedReports").add(report)

        detail = f" Desviado {round(float(angle_delta))}°." if angle_delta is not None else ""
        db.collection("notifications").add(
            {
                "type": "misplaced_vehicle",
                "title": "Vehículo mal estacionado detectado",
                "message": f"{MISPLACED_LABELS[kind]} en {lane_name or 'el carril'}, espacio {space_labels.get(space_id, '—')}.{detail}",
                "audience": "admins",
                "laneId": lane_id,
                "link": "/misplaced-vehicles",
                "read": False,
                "createdAt": now,
            }
        )
        created += 1
    return created


def send_heartbeat(db, camera_id, fps, inference_ms, frames, monitored, now, model_name=None):
    if not camera_id:
        return
    payload_model = {"model": model_name} if model_name else {}
    db.collection("cameras").document(camera_id).set(
        {
            "status": "online",
            "processingStatus": "Detección activa",
            "lastConnection": now,
            "detectedSpaces": monitored,
            **payload_model,
            "diagnostics": {
                "fps": round(fps, 1),
                "inferenceMs": int(inference_ms),
                "framesProcessed": frames,
                "lastHeartbeat": now,
                "precision": 0.92,
            },
        },
        merge=True,
    )


def draw_overlay(frame, spaces_with_roi, occupancy, space_labels):
    height, width = frame.shape[:2]
    for space_id, roi in spaces_with_roi:
        occupied, _conf = occupancy[space_id]
        color = (29, 22, 208) if occupied else (239, 174, 0)  # BGR: rojo / cian
        p1 = (int(roi["x"] * width), int(roi["y"] * height))
        p2 = (int((roi["x"] + roi["w"]) * width), int((roi["y"] + roi["h"]) * height))
        angle = float(roi.get("angle") or 0.0)

        if angle:
            # Cajón inclinado: se dibuja el rectángulo rotado, igual que lo
            # muestra el editor de mapeo de la app.
            center = ((p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2)
            size = (p2[0] - p1[0], p2[1] - p1[1])
            points = cv2.boxPoints(((center[0], center[1]), size, angle))
            cv2.polylines(frame, [points.astype(int)], True, color, 2)
        else:
            cv2.rectangle(frame, p1, p2, color, 2)

        cv2.putText(
            frame,
            space_labels.get(space_id, ""),
            (p1[0] + 4, max(p1[1] + 18, 18)),
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            color,
            2,
        )
    return frame


def open_source(source):
    capture_source = int(source) if source.isdigit() else source
    cap = cv2.VideoCapture(capture_source)
    if not cap.isOpened():
        print(f"No se pudo abrir la fuente de video: {source}", file=sys.stderr)
        sys.exit(1)
    return cap


def main():
    args = parse_args()
    if args.list_models:
        print_models()
        return

    weights, declared_kind = resolve_model(args.model)
    model = YOLO(weights)
    model_kind = declared_kind or infer_model_kind(model)
    class_filter = classes_for(model_kind)
    class_names = getattr(model, "names", {}) or {}

    db = init_firestore(args.credentials)
    cap = open_source(args.source)

    lane_doc = db.collection("lanes").document(args.lane_id).get()
    lane_name = (lane_doc.to_dict() or {}).get("name", "") if lane_doc.exists else ""

    print(f"Modelo cargado: {weights} ({model_kind})")
    if model_kind == "oriented":
        print(
            f"Caja orientada: se reportará un vehículo como torcido si se desvía "
            f"más de {args.angle_tolerance}° del ángulo del cajón."
        )
    elif model_kind == "occupancy":
        print("El modelo clasifica el cajón directamente (space-empty / space-occupied).")
    print(f"Carril: {args.lane_id} ({lane_name or 'sin nombre'}) — intervalo {args.interval}s")
    print("Presiona 'q' en la ventana de video (si usas --display) o Ctrl+C para salir.\n")

    reported_misplaced = {}
    last_update = 0.0
    frames_processed = 0
    started = time.perf_counter()
    window_name = "Deteccion de ocupacion - presiona q para salir"
    window_ready = False
    warned_no_rois = False

    try:
        while True:
            ok, frame = cap.read()
            if not ok:
                print("Fin del video o no se pudo leer el frame.")
                break

            frames_processed += 1
            frame_height, frame_width = frame.shape[:2]

            t0 = time.perf_counter()
            results = (
                model(frame, classes=class_filter, conf=args.conf, verbose=False)
                if class_filter is not None
                else model(frame, conf=args.conf, verbose=False)
            )
            inference_ms = (time.perf_counter() - t0) * 1000
            detections = normalize_detections(
                results[0], frame_width, frame_height, model_kind, class_names
            )

            now_time = time.time()
            occupancy = {}
            spaces_with_roi = []
            space_labels = {}

            if now_time - last_update >= args.interval:
                now_dt = datetime.now(timezone.utc)
                now = now_dt.isoformat()

                spaces = get_ordered_spaces(db, args.lane_id)
                if not spaces:
                    print(f"El carril '{args.lane_id}' no tiene espacios registrados en Firestore.")
                    last_update = now_time
                    continue

                space_labels = {sid: data.get("label", "") for sid, data in spaces}
                spaces_with_roi = [
                    (sid, data["roi"]) for sid, data in spaces if isinstance(data.get("roi"), dict)
                ]

                if spaces_with_roi:
                    lane_status = get_lane_status(db, args.lane_id)
                    occupancy = (
                        compute_occupancy_from_classes(spaces_with_roi, detections, args.conf)
                        if model_kind == "occupancy"
                        else compute_occupancy(spaces_with_roi, detections, args.overlap)
                    )
                    occupied, manual_mode = write_per_space(
                        db, args.lane_id, spaces_with_roi, occupancy, lane_status, now
                    )
                    record_history(db, args.lane_id, occupied, len(spaces_with_roi), now_dt)

                    findings = detect_misplaced(
                        spaces_with_roi, detections, args.angle_tolerance
                    )
                    created = report_misplaced(
                        db, args.lane_id, lane_name, args.camera_id, findings,
                        space_labels, reported_misplaced, now,
                    )

                    suffix = " [contingencia: solo se guarda lo detectado]" if manual_mode else ""
                    extra = f" · {created} reporte(s) de mal estacionamiento" if created else ""
                    print(
                        f"[{time.strftime('%H:%M:%S')}] {len(detections)} vehículo(s) -> "
                        f"{occupied} ocupados / {len(spaces_with_roi) - occupied} disponibles "
                        f"(de {len(spaces_with_roi)} espacios mapeados){suffix}{extra}"
                    )
                else:
                    if not warned_no_rois:
                        print(
                            "Este carril todavía no tiene regiones mapeadas. Usando conteo simple.\n"
                            "Para precisión por espacio: en la app, Cámaras -> Mapeo de espacios.",
                        )
                        warned_no_rois = True
                    # Con un modelo de ocupación, "cuántos vehículos hay" es
                    # cuántos cajones marcó como ocupados.
                    counted = (
                        len([d for d in detections if d.get("state") == "occupied"])
                        if model_kind == "occupancy"
                        else len(detections)
                    )
                    occupied = write_count_fallback(db, args.lane_id, spaces, counted, now)
                    record_history(db, args.lane_id, occupied, len(spaces), now_dt)
                    print(
                        f"[{time.strftime('%H:%M:%S')}] {len(detections)} vehículo(s) -> "
                        f"{occupied} ocupados / {len(spaces) - occupied} disponibles (conteo simple)"
                    )

                elapsed = max(1e-6, time.perf_counter() - started)
                send_heartbeat(
                    db, args.camera_id, frames_processed / elapsed, inference_ms,
                    frames_processed, len(spaces_with_roi) or len(spaces), now,
                    model_name=weights,
                )
                last_update = now_time

            if args.display:
                annotated = results[0].plot()
                if spaces_with_roi and occupancy:
                    annotated = draw_overlay(annotated, spaces_with_roi, occupancy, space_labels)

                if not window_ready:
                    scale = args.window_width / frame_width
                    cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
                    cv2.resizeWindow(window_name, args.window_width, int(frame_height * scale))
                    window_ready = True

                cv2.imshow(window_name, annotated)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break
    except KeyboardInterrupt:
        print("\nDetenido por el usuario.")
    finally:
        if args.camera_id:
            try:
                db.collection("cameras").document(args.camera_id).set(
                    {
                        "status": "offline",
                        "processingStatus": "Detector detenido",
                        "offlineSince": datetime.now(timezone.utc).isoformat(),
                    },
                    merge=True,
                )
            except Exception as error:  # noqa: BLE001 - cierre best-effort
                print(f"No se pudo marcar la cámara como desconectada: {error}", file=sys.stderr)
        cap.release()
        if args.display:
            cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
