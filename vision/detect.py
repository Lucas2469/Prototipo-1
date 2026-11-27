"""
Detección de ocupación por espacio para el sistema de estacionamiento tarifado.

Lee un video (cámara en vivo o archivo), detecta vehículos con YOLO26 y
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

  vehicle    (yolo26n, yolo26s, yolo26m; yolov8n/s como línea base) Detecta autos, buses, camiones y motos
             con cajas rectas. La ocupación sale de la geometría del mapeo.
  oriented   (yolo26n-obb, yolo26s-obb) Cajas ORIENTADAS entrenadas con DOTAv1:
             además de la posición dan el ángulo del vehículo, así que se puede
             comparar con el ángulo del cajón y avisar si quedó TORCIDO.
  occupancy  (pesos propios entrenados con PKLot/CNRPark) El modelo ya clasifica
             el cajón como space-empty / space-occupied y no necesita mapeo.
             Estos pesos no vienen con el proyecto: se pasan con
             --model ruta/al/archivo.pt

La misma lógica está implementada en TypeScript en src/core/vision.ts y
src/core/models.ts, y cubierta por pruebas unitarias (npm test).

USO:
    python detect.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --lane-id lane-001 --camera-id cam-001 --display
    python detect.py --source parking_test.mp4 --lane-id lane-001 --camera-id cam-001
    python detect.py --source parking_test.mp4 --lane-id lane-001 --model yolo26n-obb   # ángulo
    (la contraseña de la cámara NO va en --source: se lee de esta PC con --camera-id)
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

from stability import (
    ChangeGate,
    FrameQuality,
    LatestFrameReader,
    OccupancySmoother,
    RateLimiter,
    filter_detections,
    is_implausible_count,
)

from parking_tracker import DwellSetting, ParkingTracker, report_items, touches_edge
import secret_store
from space_views import lane_counts, view_for


def open_source(args):
    """Fuente a abrir: si la cámara tiene usuario/clave guardados en ESTA PC (secret_store, los guarda
    el asistente al probar la conexión), se agregan solo en memoria. args.source nunca lleva la clave."""
    source = str(args.source or "").strip()
    if not source:
        raise SystemExit("Falta --source: la URL rtsp/http de la cámara IP o la ruta de un video de prueba.")
    if source.isdigit():
        raise SystemExit("La webcam del equipo no se admite como cámara: use la URL rtsp/http de una cámara IP o un video de prueba.")
    camera_id = getattr(args, "camera_id", None)
    if camera_id and "@" not in source:
        return secret_store.inject(source, secret_store.load(camera_id))
    return source

from vision_core import (  # noqa: E402  (catálogo, modelos y conversión de salida: núcleo compartido)
    DOTA_VEHICLE_CLASS_IDS,
    EMPTY_CLASS_NAMES,
    MODEL_REGISTRY,
    OCCUPIED_CLASS_NAMES,
    VEHICLE_CLASS_IDS,
    classes_for,
    infer_model_kind,
    normalize_detections,
    resolve_model,
)

# Etiquetas de los reportes informativos de mal estacionamiento
MISPLACED_LABELS = {
    "double_occupancy": "Vehículo ocupando dos espacios",
    "outside_space": "Vehículo fuera del espacio delimitado",
    "double_parking": "Vehículo detenido en doble fila",
    "misaligned": "Vehículo torcido dentro del espacio",
}

# Mal estacionado: solo tras N minutos quieto (ajuste misplacedDwellMinutes de la app).
# La lógica vive en parking_tracker.py (equivalente a src/core/parkingTracker.ts).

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
    parser = argparse.ArgumentParser(description="Detección de ocupación por espacio con YOLO26")
    parser.add_argument(
        "--source",
        default=None,
        help="Fuente de video: URL rtsp:// o http:// de una cámara IP / DVR / NVR, o la ruta a un video de prueba.",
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
        default="yolo26n",
        help=(
            "Modelo a usar: una clave del catálogo (yolo26n, yolo26s, yolo26m, yolo26n-obb, "
            "yolo26s-obb, pklot; yolov8n/yolov8s solo como línea base) o la ruta a unos pesos .pt. "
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
        default=None,
        help="Confianza mínima de detección (0–1). Por defecto 0.30 con --engine polygons (el seguimiento y la espera "
             "filtran los falsos positivos) y 0.45 con --engine legacy. Se calibra con evaluate.py.",
    )
    parser.add_argument(
        "--engine",
        choices=["polygons", "legacy"],
        default="polygons",
        help="polygons = seguimiento + polígonos + 3 estados (libre/ocupado/indeterminado). "
             "legacy = motor anterior (rectángulos y votación). Los modelos de ocupación directa usan legacy.",
    )
    parser.add_argument("--aerial", action="store_true",
                        help="Vista cenital (dron/techo): acepta las etiquetas que YOLO da a los autos vistos desde arriba (cell phone, tv…).")
    parser.add_argument("--tiles", type=int, default=1, help="1 = imagen completa; 2–3 = mosaicos para vehículos pequeños (más lento).")
    parser.add_argument(
        "--tracker", choices=["iou", "bytetrack", "botsort"], default="iou",
        help="Seguimiento: iou (propio, ligero) o bytetrack/botsort de Ultralytics (solo con --tiles 1).",
    )
    parser.add_argument(
        "--unknown-after", type=float, default=60.0,
        help="Segundos en 'indeterminado' antes de marcar el espacio como desconocido en la app (por defecto 60).",
    )
    parser.add_argument(
        "--dwell-minutes", type=float, default=None,
        help="Minutos quieto antes de reportar un mal estacionado. Por omisión se lee el ajuste "
             "de la app (Configuración → misplacedDwellMinutes, 3 min).",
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
    parser.add_argument(
        "--max-fps",
        type=float,
        default=4.0,
        help="Máximo de fotogramas por segundo que pasan por el modelo (por defecto 4). Menos = menos CPU.",
    )
    parser.add_argument(
        "--imgsz",
        type=int,
        default=640,
        help="Tamaño de imagen del modelo. 480 es más rápido en equipos modestos; 640 es el estándar.",
    )
    parser.add_argument(
        "--confirm-occupied",
        type=int,
        default=2,
        help="Ciclos seguidos que deben ver un auto para marcar el cajón OCUPADO (por defecto 2).",
    )
    parser.add_argument(
        "--confirm-free",
        type=int,
        default=4,
        help="Ciclos seguidos sin auto para marcar el cajón DISPONIBLE (por defecto 4).",
    )
    parser.add_argument(
        "--heartbeat",
        type=float,
        default=60.0,
        help="Segundos máximos sin escribir estados aunque no haya cambios (por defecto 60).",
    )
    parser.add_argument(
        "--heartbeat-camera",
        type=float,
        default=15.0,
        help="Segundos entre latidos de la cámara (por defecto 15).",
    )
    parser.add_argument("--no-smoothing", action="store_true", help="Desactiva la histéresis (solo para depurar).")
    parser.add_argument("--no-quality-check", action="store_true", help="Desactiva la revisión de calidad de imagen.")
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


def write_per_space(db, lane_id, spaces_with_roi, occupancy, lane_status, now, all_spaces=None):
    """Escribe el estado espacio por espacio. En contingencia solo guarda lo detectado.
    Los contadores del carril se recalculan con TODOS sus cajones (otras cámaras incluidas)."""
    manual_mode = lane_status in ("contingency", "inactive", "maintenance")
    batch = db.batch()
    occupied_count = 0

    written = {}
    for space_id, _roi in spaces_with_roi:
        occupied, confidence = occupancy[space_id]
        status = "occupied" if occupied else "available"
        if occupied:
            occupied_count += 1
        written[space_id] = status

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

    if not manual_mode:
        counts = lane_counts(all_spaces if all_spaces is not None else [(sid, {}) for sid, _ in spaces_with_roi], written)
        batch.update(
            db.collection("lanes").document(lane_id),
            {
                "occupiedSpaces": counts["occupied"],
                "availableSpaces": counts["available"],
                "unknownSpaces": counts["unknown"],
                "totalSpaces": counts["total"],
                "updatedAt": now,
            },
        )
    batch.commit()
    return occupied_count, manual_mode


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


def report_misplaced(db, lane_id, lane_name, camera_id, items, space_labels, now):
    """Crea un reporte (y un aviso a los administradores) por cada vehículo que
    parking_tracker confirmó: quieto N minutos y mal puesto. `items` sale de
    parking_tracker.report_items (incluye captura recortada y minutos quieto).
    No repite: el seguimiento ya entrega cada vehículo una sola vez."""
    created = 0
    for item in items:
        space_id, kind = item["space_id"], item["type"]
        confidence, angle_delta = item["confidence"], item.get("angle_delta")
        minutes = item.get("stationary_minutes")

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
        if minutes is not None:
            report["stationaryMinutes"] = float(minutes)
        if item.get("image_url"):
            report["imageUrl"] = item["image_url"]
        db.collection("misplacedReports").add(report)

        detail = f" Desviado {round(float(angle_delta))}°." if angle_delta is not None else ""
        if minutes is not None:
            detail += f" Lleva {minutes:g} min sin moverse."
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


def send_heartbeat(db, camera_id, fps, inference_ms, frames, monitored, now, model_name=None,
                   discarded=0, reconnects=0):
    """Latido de la cámara. Solo se informan medidas reales: no se inventa una
    "precisión" (esa se obtiene con evaluate.py contra una verdad etiquetada)."""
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
                "framesDiscarded": int(discarded),
                "reconnects": int(reconnects),
                "lastHeartbeat": now,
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


class SpaceCache:
    """Evita leer Firestore en cada ciclo. Los cajones y el estado del carril
    cambian rara vez; leerlos cada 3 s gastaría la cuota diaria del plan gratis
    (50 000 lecturas) solo con este detector."""

    def __init__(self, db, lane_id, spaces_ttl=30.0, status_ttl=10.0):
        self.db = db
        self.lane_id = lane_id
        self.spaces_ttl = spaces_ttl
        self.status_ttl = status_ttl
        self._spaces = None
        self._spaces_at = 0.0
        self._status = None
        self._status_at = 0.0

    def spaces(self):
        if self._spaces is None or time.time() - self._spaces_at > self.spaces_ttl:
            self._spaces = get_ordered_spaces(self.db, self.lane_id)
            self._spaces_at = time.time()
        return self._spaces

    def status(self):
        if self._status is None or time.time() - self._status_at > self.status_ttl:
            self._status = get_lane_status(self.db, self.lane_id)
            self._status_at = time.time()
        return self._status


class CycleAccumulator:
    """Junta las lecturas de todos los fotogramas de un ciclo y las resume por
    votación: un cajón está ocupado si lo estuvo en la mitad o más de los
    fotogramas buenos. Un solo fotograma malo ya no cambia el resultado."""

    def __init__(self):
        self.reset()

    def reset(self):
        self.votes = {}
        self.confidences = {}
        self.frames = 0
        self.last_detections = []

    def add(self, readings, detections):
        self.frames += 1
        self.last_detections = detections
        for space_id, (occupied, confidence) in readings.items():
            self.votes.setdefault(space_id, []).append(1 if occupied else 0)
            self.confidences.setdefault(space_id, []).append(confidence)

    def summary(self):
        result = {}
        for space_id, votes in self.votes.items():
            share = sum(votes) / len(votes)
            occupied = share >= 0.5
            agreeing = [c for v, c in zip(votes, self.confidences[space_id]) if bool(v) == occupied]
            confidence = sum(agreeing) / len(agreeing) if agreeing else 0.5
            # Si los fotogramas no se ponen de acuerdo, la confianza baja.
            agreement = max(share, 1 - share)
            result[space_id] = (occupied, round(min(0.99, confidence * (0.5 + agreement / 2)), 2))
        return result


def set_camera_state(db, camera_id, status, message, now):
    """Informa a la app el estado real de la cámara (sin inventar datos)."""
    if not camera_id:
        return
    try:
        db.collection("cameras").document(camera_id).set(
            {"status": status, "processingStatus": message, "lastConnection": now}, merge=True
        )
    except Exception as error:  # noqa: BLE001 - informar nunca debe tumbar el detector
        print(f"No se pudo actualizar el estado de la cámara: {error}", file=sys.stderr)


def _wants_legacy_fallback(args):
    """Los modelos de ocupación directa (PKLot) no pasan por el motor de polígonos."""
    try:
        weights, kind = resolve_model(args.model)
    except SystemExit:
        return False
    return kind == "occupancy" or "pklot" in str(weights).lower()


def main():
    args = parse_args()
    if args.list_models:
        print_models()
        return

    if args.conf is None:
        args.conf = 0.30 if args.engine == "polygons" else 0.45

    if args.engine == "polygons":
        import detect_live  # noqa: PLC0415  (tubería compartida; se importa aquí para no cargarla en las pruebas)

        code = detect_live.run_polygons(args, sys.modules[__name__])
        if code != 2 or not _wants_legacy_fallback(args):
            if code:
                sys.exit(code)
            return
        args.engine = "legacy"

    weights, declared_kind = resolve_model(args.model)
    model = YOLO(weights)
    model_kind = declared_kind or infer_model_kind(model)
    class_filter = classes_for(model_kind)
    class_names = getattr(model, "names", {}) or {}

    # GPU si existe: la inferencia baja de cientos a decenas de milisegundos.
    use_half = False
    try:
        import torch  # noqa: PLC0415

        use_half = bool(torch.cuda.is_available())
    except Exception:  # noqa: BLE001 - torch es opcional para este chequeo
        pass

    db = init_firestore(args.credentials)
    cache = SpaceCache(db, args.lane_id)

    is_file = Path(str(args.source)).is_file()
    reader = LatestFrameReader(open_source(args), is_file=is_file).start()
    limiter = RateLimiter(args.max_fps)
    quality = None if args.no_quality_check else FrameQuality()
    smoother = OccupancySmoother(args.confirm_occupied, args.confirm_free)
    gate = ChangeGate(max_silence_s=args.heartbeat)
    accumulator = CycleAccumulator()

    lane_doc = db.collection("lanes").document(args.lane_id).get()
    lane_name = (lane_doc.to_dict() or {}).get("name", "") if lane_doc.exists else ""

    print(f"Modelo cargado: {weights} ({model_kind}){' · GPU' if use_half else ' · CPU'}")
    if model_kind == "oriented":
        print(
            f"Caja orientada: se reportará un vehículo como torcido si se desvía "
            f"más de {args.angle_tolerance}° del ángulo del cajón."
        )
    elif model_kind == "occupancy":
        print("El modelo clasifica el cajón directamente (space-empty / space-occupied).")
    print(
        f"Carril: {args.lane_id} ({lane_name or 'sin nombre'}) — ciclo {args.interval}s · "
        f"máx. {args.max_fps} fotogramas/s · confirmación {args.confirm_occupied}/{args.confirm_free} ciclos"
    )
    print("Presiona 'q' en la ventana de video (si usas --display) o Ctrl+C para salir.\n")

    # Esperar el primer fotograma (la conexión de red puede tardar unos segundos)
    waited = 0.0
    while not reader.read()[0] and waited < 15 and not reader.ended:
        time.sleep(0.2)
        waited += 0.2
    if not reader.read()[0]:
        print(
            f"No se pudo leer video de la fuente: {secret_store.redact(args.source)}\n"
            "Revisa que la cámara esté encendida y en la misma red, o prueba con un video "
            "de ejemplo: --source parking_test.mp4",
            file=sys.stderr,
        )
        reader.stop()
        sys.exit(1)

    parking = ParkingTracker()
    dwell = DwellSetting(args.dwell_minutes)
    last_cycle = time.time()
    last_seq = -1
    frames_processed = 0
    started = time.perf_counter()
    window_name = "Deteccion de ocupacion - presiona q para salir"
    window_ready = False
    warned_no_rois = False
    inference_ms = 0.0
    rejected_quality = 0
    anomalies = 0
    last_quality_reason = ""
    last_annotated = None
    last_heartbeat = 0.0
    write_errors = 0
    stable = {}
    spaces_with_roi = []
    space_labels = {}

    try:
        while True:
            if reader.ended:
                print("Fin del video.")
                break

            ok, frame, seq = reader.read()
            if not ok or seq == last_seq or not limiter.ready():
                if args.display and cv2.waitKey(10) & 0xFF == ord("q"):
                    break
                time.sleep(0.005)
                # El ciclo de escritura se evalúa aunque no haya fotograma nuevo
                if time.time() - last_cycle < args.interval:
                    continue
            else:
                last_seq = seq
                frame_height, frame_width = frame.shape[:2]

                # 1) Calidad de imagen: si no se puede interpretar, no se interpreta
                if quality is not None:
                    good, reason = quality.check(frame)
                    if not good:
                        rejected_quality += 1
                        if reason != last_quality_reason:
                            print(f"[{time.strftime('%H:%M:%S')}] Imagen descartada: {reason}. Se conserva el último estado.")
                            set_camera_state(
                                db, args.camera_id, "degraded", f"Imagen no válida: {reason}",
                                datetime.now(timezone.utc).isoformat(),
                            )
                            last_quality_reason = reason
                        good_frame = False
                    else:
                        if last_quality_reason:
                            print(f"[{time.strftime('%H:%M:%S')}] La imagen volvió a la normalidad.")
                            last_quality_reason = ""
                        good_frame = True
                else:
                    good_frame = True

                if good_frame:
                    frames_processed += 1
                    t0 = time.perf_counter()
                    infer_kwargs = {"conf": args.conf, "imgsz": args.imgsz, "verbose": False}
                    if use_half:
                        infer_kwargs["half"] = True
                    if class_filter is not None:
                        infer_kwargs["classes"] = class_filter
                    results = model(frame, **infer_kwargs)
                    inference_ms = (time.perf_counter() - t0) * 1000

                    raw = normalize_detections(results[0], frame_width, frame_height, model_kind, class_names)
                    detections, _dropped = filter_detections(raw)

                    spaces = cache.spaces()
                    space_labels = {sid: data.get("label", "") for sid, data in spaces}
                    # Solo los cajones que ESTA cámara ve (vista principal o adicional): ver space_views.py
                    spaces_with_roi = [
                        (sid, view_for(d, args.camera_id)["roi"])
                        for sid, d in spaces
                        if view_for(d, args.camera_id) and isinstance(view_for(d, args.camera_id).get("roi"), dict)
                    ]

                    if is_implausible_count(len(detections), len(spaces_with_roi) or len(spaces)):
                        anomalies += 1
                        print(f"[{time.strftime('%H:%M:%S')}] {len(detections)} vehículos es inverosímil para este carril: fotograma descartado.")
                    elif spaces_with_roi:
                        readings = (
                            compute_occupancy_from_classes(spaces_with_roi, detections, args.conf)
                            if model_kind == "occupancy"
                            else compute_occupancy(spaces_with_roi, detections, args.overlap)
                        )
                        accumulator.add(readings, detections)
                        if model_kind != "occupancy":
                            parking.update(time.time(), [
                                {**d, "edge": touches_edge(d["box"]), "payload": frame} for d in detections
                            ])
                    else:
                        accumulator.add({}, detections)

                    if args.display:
                        last_annotated = results[0].plot()
                        if spaces_with_roi and all(sid in stable for sid, _ in spaces_with_roi):
                            last_annotated = draw_overlay(last_annotated, spaces_with_roi, stable, space_labels)

            if args.display and last_annotated is not None:
                if not window_ready:
                    h, w = last_annotated.shape[:2]
                    cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
                    cv2.resizeWindow(window_name, args.window_width, int(h * args.window_width / w))
                    window_ready = True
                cv2.imshow(window_name, last_annotated)
                if cv2.waitKey(1) & 0xFF == ord("q"):
                    break

            # 2) Cierre del ciclo: resumir, estabilizar y (si cambió algo) escribir
            if time.time() - last_cycle < args.interval:
                continue
            last_cycle = time.time()

            if accumulator.frames == 0:
                continue

            now_dt = datetime.now(timezone.utc)
            now = now_dt.isoformat()
            detections = accumulator.last_detections

            try:
                spaces = cache.spaces()
                if not spaces:
                    print(f"El carril '{args.lane_id}' no tiene espacios registrados en Firestore.")
                    accumulator.reset()
                    continue

                if spaces_with_roi:
                    summary = accumulator.summary()
                    stable = summary if args.no_smoothing else smoother.update(summary)

                    if gate.should_write(stable):
                        occupied, manual_mode = write_per_space(
                            db, args.lane_id, spaces_with_roi, stable, cache.status(), now, all_spaces=spaces
                        )
                        record_history(db, args.lane_id, occupied, len(spaces_with_roi), now_dt)
                        suffix = " [contingencia: solo se guarda lo detectado]" if manual_mode else ""
                        print(
                            f"[{time.strftime('%H:%M:%S')}] {len(detections)} vehículo(s) -> "
                            f"{occupied} ocupados / {len(spaces_with_roi) - occupied} disponibles "
                            f"(de {len(spaces_with_roi)} mapeados){suffix}"
                        )

                    # Mal estacionado: solo autos quietos N minutos (no el fotograma suelto)
                    if model_kind != "occupancy":
                        dwell.refresh(db, time.time())
                        found = parking.collect_misplaced(
                            spaces_with_roi, dwell.seconds,
                            lambda rois, dets: detect_misplaced(rois, dets, args.angle_tolerance),
                        )
                        created = report_misplaced(
                            db, args.lane_id, lane_name, args.camera_id, report_items(found), space_labels, now,
                        )
                        if created:
                            print(f"  {created} reporte(s) de mal estacionamiento (quietos ≥ {dwell.minutes:g} min)")
                else:
                    # Sin cajones mapeados no se inventa la ocupación: antes se marcaban ocupados
                    # los primeros N cajones según cuántos autos se veían (datos falsos).
                    if not warned_no_rois:
                        print(
                            "Este carril todavía no tiene cajones mapeados: no se escribirá ningún estado.\n"
                            "Mapéelos en la app: Cámaras -> Mapeo de espacios (o 'Mapear automáticamente').",
                        )
                        warned_no_rois = True

                if time.time() - last_heartbeat >= args.heartbeat_camera:
                    elapsed = max(1e-6, time.perf_counter() - started)
                    send_heartbeat(
                        db, args.camera_id, frames_processed / elapsed, inference_ms,
                        frames_processed, len(spaces_with_roi) or len(spaces), now,
                        model_name=weights,
                        discarded=rejected_quality + anomalies,
                        reconnects=reader.reconnects,
                    )
                    last_heartbeat = time.time()
                write_errors = 0
            except Exception as error:  # noqa: BLE001 - un fallo de red/Firestore no debe cerrar el detector
                write_errors += 1
                print(f"[{time.strftime('%H:%M:%S')}] Error al escribir en Firestore ({write_errors}): {error}", file=sys.stderr)
                if write_errors >= 10:
                    print("Demasiados errores seguidos; se detiene para no dejar datos inconsistentes.", file=sys.stderr)
                    break
                time.sleep(min(30, 2 ** write_errors))
            finally:
                accumulator.reset()
    except KeyboardInterrupt:
        print("\nDetenido por el usuario.")
    finally:
        set_camera_state(db, args.camera_id, "offline", "Detector detenido", datetime.now(timezone.utc).isoformat())
        reader.stop()
        if args.display:
            cv2.destroyAllWindows()


if __name__ == "__main__":
    main()
