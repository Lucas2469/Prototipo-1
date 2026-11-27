"""
Núcleo de detección compartido por detect.py (cámara en vivo), analyze.py
(imagen/video) y evaluate.py. No toca Firebase.

Aquí vive todo lo que antes estaba repartido: catálogo de modelos, resolución de
pesos, conversión de la salida del modelo a cajas normalizadas y el detector con
sus opciones (tamaño de entrada, mosaicos para vehículos pequeños, seguimiento).
"""

from __future__ import annotations

import math
import sys
import time
from pathlib import Path

VEHICLE_CLASS_IDS = [2, 3, 5, 7]          # COCO: car, motorcycle, bus, truck
DOTA_VEHICLE_CLASS_IDS = [9, 10]          # DOTA: large vehicle, small vehicle
# Vista CENITAL (dron / cámara en el techo): los modelos COCO, entrenados con fotos a nivel de calle,
# etiquetan muchos autos vistos desde arriba como "cell phone", "tv", "laptop", "suitcase" o "boat"
# (techo rectangular con vidrios). En modo aéreo esas etiquetas se aceptan como vehículo siempre que
# la caja tenga tamaño y forma de auto y la confianza sea alta.
AERIAL_ALIAS_IDS = [8, 28, 62, 63, 67]      # boat, suitcase, tv, laptop, cell phone
AERIAL_CLASS_IDS = VEHICLE_CLASS_IDS + AERIAL_ALIAS_IDS
AERIAL_ALIAS_MIN_CONF = 0.50
AERIAL_ALIAS_MIN_AREA = 0.004               # fracción del fotograma (descarta objetos pequeños de verdad)
AERIAL_ALIAS_ASPECT = (1.0, 3.2)           # un auto visto desde arriba es ~1.8–2.6 veces más largo que ancho

OCCUPIED_CLASS_NAMES = {"space-occupied", "occupied", "space_occupied", "busy"}
EMPTY_CLASS_NAMES = {"space-empty", "empty", "space_empty", "free"}

MODEL_REGISTRY = {
    "yolo26n": {"weights": "yolo26n.pt", "kind": "vehicle", "auto": True},
    "yolo26s": {"weights": "yolo26s.pt", "kind": "vehicle", "auto": True},
    "yolo26m": {"weights": "yolo26m.pt", "kind": "vehicle", "auto": True},
    "yolo26l": {"weights": "yolo26l.pt", "kind": "vehicle", "auto": True},
    "yolo26x": {"weights": "yolo26x.pt", "kind": "vehicle", "auto": True},
    "yolo11m": {"weights": "yolo11m.pt", "kind": "vehicle", "auto": True},
    "yolo11x": {"weights": "yolo11x.pt", "kind": "vehicle", "auto": True},
    "yolov8x": {"weights": "yolov8x.pt", "kind": "vehicle", "auto": True},
    "yolov8n": {"weights": "yolov8n.pt", "kind": "vehicle", "auto": True},
    "yolov8s": {"weights": "yolov8s.pt", "kind": "vehicle", "auto": True},
    "yolov8m": {"weights": "yolov8m.pt", "kind": "vehicle", "auto": True},
    "yolo11n": {"weights": "yolo11n.pt", "kind": "vehicle", "auto": True},
    "yolo11s": {"weights": "yolo11s.pt", "kind": "vehicle", "auto": True},
    "yolo26n-obb": {"weights": "yolo26n-obb.pt", "kind": "oriented", "auto": True},
    "yolo26s-obb": {"weights": "yolo26s-obb.pt", "kind": "oriented", "auto": True},
    # Generación anterior: se conservan como línea base de compare_models.py y para cámaras antiguas
    "yolov8n-obb": {"weights": "yolov8n-obb.pt", "kind": "oriented", "auto": True},
    "yolov8s-obb": {"weights": "yolov8s-obb.pt", "kind": "oriented", "auto": True},
    "pklot": {"weights": "pklot.pt", "kind": "occupancy", "auto": False},
}


def resolve_model(argument):
    """Acepta una clave del catálogo ("yolo26n-obb") o la ruta a unos pesos."""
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
    return argument, None


def infer_model_kind(model):
    if getattr(model, "task", "") == "obb":
        return "oriented"
    names = {str(name).lower() for name in getattr(model, "names", {}).values()}
    if names & OCCUPIED_CLASS_NAMES or names & EMPTY_CLASS_NAMES:
        return "occupancy"
    return "vehicle"


def classes_for(kind):
    if kind == "oriented":
        return DOTA_VEHICLE_CLASS_IDS
    if kind == "occupancy":
        return None
    return VEHICLE_CLASS_IDS


def _normalized_box(x1, y1, x2, y2, frame_width, frame_height):
    return {
        "x": x1 / frame_width,
        "y": y1 / frame_height,
        "w": (x2 - x1) / frame_width,
        "h": (y2 - y1) / frame_height,
    }


def normalize_detections(result, frame_width, frame_height, kind, names=None):
    """Salida del modelo (píxeles) → cajas 0–1 (+ `angle` en OBB, + `state` en PKLot, + `id` si hay seguimiento)."""
    detections = []

    if kind == "oriented" and getattr(result, "obb", None) is not None:
        obb = result.obb
        for index in range(len(obb)):
            x1, y1, x2, y2 = (float(v) for v in obb.xyxy[index].tolist())
            rotation = float(obb.xywhr[index][4])
            det = {
                "confidence": float(obb.conf[index]),
                "box": _normalized_box(x1, y1, x2, y2, frame_width, frame_height),
                "angle": math.degrees(rotation) % 180,
            }
            if getattr(obb, "id", None) is not None:
                det["id"] = int(obb.id[index])
            detections.append(det)
        return detections

    for index, box in enumerate(result.boxes):
        x1, y1, x2, y2 = (float(v) for v in box.xyxy[0].tolist())
        detection = {
            "cls": int(box.cls[0]),
            "confidence": float(box.conf[0]),
            "box": _normalized_box(x1, y1, x2, y2, frame_width, frame_height),
        }
        if getattr(box, "id", None) is not None:
            detection["id"] = int(box.id[0])
        if kind == "occupancy" and names:
            class_name = str(names.get(int(box.cls[0]), "")).lower()
            if class_name in OCCUPIED_CLASS_NAMES:
                detection["state"] = "occupied"
            elif class_name in EMPTY_CLASS_NAMES:
                detection["state"] = "empty"
        detections.append(detection)
    return detections


# --------------------------------------------------------------------------- #
# Mosaicos (vehículos pequeños en cámaras altas o imágenes de dron)
# --------------------------------------------------------------------------- #

def build_tiles(width: int, height: int, grid: int, overlap: float = 0.25):
    """Rectángulos (x, y, w, h) en píxeles que cubren la imagen con solapamiento."""
    if grid <= 1:
        return [(0, 0, width, height)]
    tw = width / (1 + (grid - 1) * (1 - overlap))
    th = height / (1 + (grid - 1) * (1 - overlap))
    tiles = []
    for j in range(grid):
        for i in range(grid):
            x = i * tw * (1 - overlap)
            y = j * th * (1 - overlap)
            xi, yi = int(x), int(y)
            tiles.append((xi, yi, min(width - xi, math.ceil(tw)), min(height - yi, math.ceil(th))))
    return tiles


def _iou(a, b):
    x1, y1 = max(a["x"], b["x"]), max(a["y"], b["y"])
    x2, y2 = min(a["x"] + a["w"], b["x"] + b["w"]), min(a["y"] + a["h"], b["y"] + b["h"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = a["w"] * a["h"] + b["w"] * b["h"] - inter
    return inter / union if union > 0 else 0.0


def _containment(a, b):
    """Parte de la caja MENOR que está dentro de la otra (los mosaicos cortan autos en los bordes)."""
    x1, y1 = max(a["x"], b["x"]), max(a["y"], b["y"])
    x2, y2 = min(a["x"] + a["w"], b["x"] + b["w"]), min(a["y"] + a["h"], b["y"] + b["h"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    small = min(a["w"] * a["h"], b["w"] * b["h"])
    return inter / small if small > 0 else 0.0


def merge_detections(dets, iou_thr=0.5, contain_thr=0.85):
    kept = []
    for det in sorted(dets, key=lambda d: d["confidence"], reverse=True):
        if any(_iou(det["box"], k["box"]) >= iou_thr or _containment(det["box"], k["box"]) >= contain_thr for k in kept):
            continue
        kept.append(det)
    return kept


def filter_aerial(dets, width=1, height=1):
    """Modo aéreo: las clases-alias (celular, tv…) solo valen con confianza alta y forma/tamaño de auto."""
    out = []
    for d in dets:
        if d.get("cls") in AERIAL_ALIAS_IDS:
            b = d["box"]
            area = b["w"] * b["h"]
            pw, ph = b["w"] * width, b["h"] * height  # proporción en PÍXELES, no en fracciones del cuadro
            aspect = max(pw / ph, ph / pw) if pw > 0 and ph > 0 else 99
            if d["confidence"] < AERIAL_ALIAS_MIN_CONF or area < AERIAL_ALIAS_MIN_AREA:
                continue
            if not (AERIAL_ALIAS_ASPECT[0] <= aspect <= AERIAL_ALIAS_ASPECT[1]):
                continue
        out.append(d)
    return out


class YoloDetector:
    """Detector YOLO de Ultralytics con opciones medibles.

    tracker: 'iou' (propio, sin ids del modelo) | 'bytetrack' | 'botsort' (ids del modelo).
    tiles: 1 = imagen completa; 2 o 3 = cuadrícula de mosaicos (más lento, más recall en lo pequeño).
    """

    def __init__(self, model="yolo26n", conf=0.25, imgsz=960, tiles=1, tile_overlap=0.25, tracker="iou", iou=0.6, half=None, aerial=False):
        from ultralytics import YOLO  # noqa: PLC0415

        weights, declared = resolve_model(model)
        self.model = YOLO(weights)
        self.weights = weights
        self.kind = declared or infer_model_kind(self.model)
        self.aerial = bool(aerial) and self.kind == "vehicle"
        self.classes = AERIAL_CLASS_IDS if self.aerial else classes_for(self.kind)
        self.names = getattr(self.model, "names", {}) or {}
        self.conf, self.imgsz, self.tiles, self.tile_overlap, self.iou = conf, imgsz, tiles, tile_overlap, iou
        self.tracker = tracker
        if half is None:
            try:
                import torch  # noqa: PLC0415

                half = bool(torch.cuda.is_available())
            except Exception:  # noqa: BLE001
                half = False
        self.half = half
        self.last_ms = 0.0

    @property
    def uses_model_tracking(self) -> bool:
        return self.tracker in ("bytetrack", "botsort") and self.tiles <= 1

    def _kwargs(self):
        kw = {"conf": self.conf, "imgsz": self.imgsz, "iou": self.iou, "verbose": False}
        if self.half:
            kw["half"] = True
        if self.classes is not None:
            kw["classes"] = self.classes
        return kw

    def __call__(self, frame):
        import numpy as np  # noqa: PLC0415

        t0 = time.perf_counter()
        h, w = frame.shape[:2]
        if self.tiles <= 1:
            if self.uses_model_tracking:
                result = self.model.track(frame, persist=True, tracker=f"{self.tracker}.yaml", **self._kwargs())[0]
            else:
                result = self.model(frame, **self._kwargs())[0]
            dets = normalize_detections(result, w, h, self.kind, self.names)
        else:
            dets = []
            for (x, y, tw, th) in build_tiles(w, h, self.tiles, self.tile_overlap):
                crop = np.ascontiguousarray(frame[y:y + th, x:x + tw])
                result = self.model(crop, **self._kwargs())[0]
                for d in normalize_detections(result, tw, th, self.kind, self.names):
                    b = d["box"]
                    d["box"] = {"x": (b["x"] * tw + x) / w, "y": (b["y"] * th + y) / h, "w": b["w"] * tw / w, "h": b["h"] * th / h}
                    dets.append(d)
            # además la imagen completa: los autos grandes no se parten
            full = self.model(frame, **self._kwargs())[0]
            dets.extend(normalize_detections(full, w, h, self.kind, self.names))
            dets = merge_detections(dets)
        if self.aerial:
            dets = filter_aerial(dets, w, h)
        self.last_ms = (time.perf_counter() - t0) * 1000
        return dets
