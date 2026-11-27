"""
Evaluación del detector contra una verdad conocida, con control de
sobreajuste y subajuste.

Para qué sirve
--------------
El detector usa modelos ya entrenados, así que "entrenar" aquí significa ELEGIR
bien dos números: la confianza mínima (--conf) y el solapamiento mínimo
(--overlap). Si se afinan mirando los mismos fotogramas con los que luego se
presume el resultado, el número final miente (sobreajuste). Este script lo
evita:

  1. Tú etiquetas a mano unos instantes del video (CSV: segundo, cajón, ocupado).
  2. El video se parte en orden cronológico: 70 % CALIBRACIÓN, 30 % VALIDACIÓN.
     (Cronológico y no al azar: fotogramas vecinos son casi iguales y mezclarlos
     filtraría la respuesta de un grupo al otro.)
  3. Se prueban varias combinaciones conf × overlap SOLO sobre la calibración.
  4. La mejor se mide en la validación, que el ajuste nunca vio.
  5. Se compara F1 de calibración contra validación y se diagnostica:
        - mucha diferencia  -> sobreajuste (los valores solo sirven para ese video)
        - ambos bajos       -> subajuste (el modelo/ángulo no alcanza: probar
                               yolo26s, mejor cámara o mejor mapeo de cajones)
        - parecidos y altos -> equilibrado

También reporta precisión, exhaustividad (recall), F1, exactitud y la latencia
real de inferencia (media y p95), que es lo que decide si hay lag.

Formato del CSV de verdad (encabezado obligatorio):
    second,space_id,occupied
    5,space-001,1
    5,space-002,0
    20,space-001,1

Formato de los cajones (JSON), o usa --lane-id para leerlos de Firestore:
    {"space-001": {"x":0.1,"y":0.4,"w":0.12,"h":0.2}, ...}

Uso:
    python evaluate.py --video parking_test.mp4 --truth verdad.csv --rois cajones.json
    python evaluate.py --video v.mp4 --truth verdad.csv --lane-id lane-001 --model yolo26n --model yolo26s

Conjunto etiquetado de VARIOS videos (lo prepara dataset.py; guía en docs/GUIA-EVALUACION.md):
    python evaluate.py --dataset dataset --model yolo26n --csv dataset/resultados.csv
    python evaluate.py --dataset dataset --model yolo26n --split video   # valida con videos nunca vistos
  Se mide sobre los MISMOS fotogramas JPG que se etiquetaron. --split tiempo (por omisión) separa
  70/30 dentro de cada video en orden cronológico; --split video reserva videos completos.

Las funciones de métricas son puras y se prueban en test_stability.py.
"""

from __future__ import annotations

import argparse
import csv
import json
import math
import sys
import time
from pathlib import Path

DEFAULT_CONFS = [0.25, 0.35, 0.45, 0.55]
DEFAULT_OVERLAPS = [0.2, 0.3, 0.4, 0.5]


# --------------------------------------------------------------------------- #
# Métricas (puras)
# --------------------------------------------------------------------------- #

def confusion(truth, predicted):
    """truth, predicted: {(clave_tiempo, space_id): bool}. Solo cuenta claves
    presentes en ambos."""
    tp = fp = fn = tn = 0
    for key, real in truth.items():
        if key not in predicted:
            continue
        guess = predicted[key]
        if real and guess:
            tp += 1
        elif not real and guess:
            fp += 1
        elif real and not guess:
            fn += 1
        else:
            tn += 1
    return {"tp": tp, "fp": fp, "fn": fn, "tn": tn}


def metrics(c):
    tp, fp, fn, tn = c["tp"], c["fp"], c["fn"], c["tn"]
    total = tp + fp + fn + tn
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    accuracy = (tp + tn) / total if total else 0.0
    return {
        "precision": round(precision, 4),
        "recall": round(recall, 4),
        "f1": round(f1, 4),
        "accuracy": round(accuracy, 4),
        "samples": total,
        "tp": tp, "fp": fp, "fn": fn, "tn": tn,
    }


def split_calibration_validation(times, calibration_share=0.7):
    """Parte una lista de tiempos en orden cronológico, sin barajar."""
    ordered = sorted(times)
    cut = max(1, min(len(ordered) - 1, int(round(len(ordered) * calibration_share)))) if len(ordered) > 1 else len(ordered)
    return ordered[:cut], ordered[cut:]


def diagnose(f1_calibration, f1_validation, gap_limit=0.10, low_limit=0.70):
    gap = f1_calibration - f1_validation
    if f1_calibration < low_limit and f1_validation < low_limit:
        return (
            "Subajuste: el sistema no alcanza buena precisión ni en los datos con los que se afinó. "
            "Probar un modelo más grande (yolo26s), mejorar el ángulo/iluminación de la cámara "
            "o revisar el mapeo de cajones."
        )
    if gap > gap_limit:
        return (
            f"Posible sobreajuste: F1 baja de {f1_calibration:.2f} (calibración) a {f1_validation:.2f} "
            "(validación). Los umbrales sirven para este video pero no generalizan; "
            "etiquetar más momentos distintos (día, tarde, noche) y repetir."
        )
    return "Equilibrado: el rendimiento en validación es parecido al de calibración."


def percentile(values, q):
    if not values:
        return 0.0
    ordered = sorted(values)
    index = min(len(ordered) - 1, max(0, math.ceil(q * len(ordered)) - 1))
    return ordered[index]


# --------------------------------------------------------------------------- #
# Datos
# --------------------------------------------------------------------------- #

def load_truth(path):
    truth = {}
    with open(path, newline="", encoding="utf-8") as handle:
        reader = csv.DictReader(handle)
        required = {"second", "space_id", "occupied"}
        if not required.issubset(reader.fieldnames or []):
            raise ValueError("El CSV debe tener las columnas: second,space_id,occupied")
        for row in reader:
            value = str(row["occupied"]).strip().lower()
            if value not in {"0", "1", "true", "false"}:
                raise ValueError(f"Valor 'occupied' inválido en la fila {row}: usa 1 o 0")
            truth[(float(row["second"]), row["space_id"].strip())] = value in {"1", "true"}
    if not truth:
        raise ValueError("El CSV de verdad está vacío")
    return truth


def load_rois(path):
    """Cada cajón: {"x","y","w","h"} o {"polygon":[{"x","y"},…]} (coordenadas 0–1)."""
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
    rois = []
    for space_id, roi in data.items():
        if "polygon" in roi and len(roi["polygon"]) >= 3:
            rois.append((space_id, roi))
        elif all(k in roi for k in ("x", "y", "w", "h")):
            rois.append((space_id, roi))
        else:
            raise ValueError(f"Al cajón '{space_id}' le faltan x, y, w, h (o un polygon con 3+ puntos)")
    return rois


def bounding_rect(roi):
    """Rectángulo que envuelve al cajón (el motor clásico solo entiende rectángulos)."""
    if "polygon" not in roi:
        return roi
    xs = [p["x"] for p in roi["polygon"]]
    ys = [p["y"] for p in roi["polygon"]]
    return {"x": min(xs), "y": min(ys), "w": max(xs) - min(xs), "h": max(ys) - min(ys)}


# --------------------------------------------------------------------------- #
# Ejecución (requiere OpenCV y Ultralytics)
# --------------------------------------------------------------------------- #

def collect_detections(video, seconds, model_name, floor_conf, imgsz=640, tiles=1, aerial=False):
    """Corre el modelo una vez por instante etiquetado y guarda las cajas con
    confianza baja; así luego se prueban varios umbrales sin repetir inferencia."""
    import cv2  # noqa: PLC0415

    from stability import filter_detections  # noqa: PLC0415
    from vision_core import YoloDetector  # noqa: PLC0415

    detector = YoloDetector(model_name, conf=floor_conf, imgsz=imgsz, tiles=tiles, aerial=aerial)
    kind = detector.kind

    cap = cv2.VideoCapture(video)
    if not cap.isOpened():
        raise RuntimeError(f"No se pudo abrir el video: {video}")
    size = (int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT)))

    per_second = {}
    latencies = []
    for second in sorted(set(seconds)):
        cap.set(cv2.CAP_PROP_POS_MSEC, second * 1000)
        ok, frame = cap.read()
        if not ok:
            print(f"  aviso: no hay fotograma en el segundo {second}", file=sys.stderr)
            continue
        dets = detector(frame)
        latencies.append(detector.last_ms)
        per_second[second], _ = filter_detections(dets)
    cap.release()
    return per_second, latencies, kind, size


def predict(per_second, rois, conf, overlap, kind):
    import detect  # noqa: PLC0415

    rect_rois = [(sid, bounding_rect(roi)) for sid, roi in rois]
    predicted = {}
    for second, dets in per_second.items():
        usable = [d for d in dets if d["confidence"] >= conf]
        if kind == "occupancy":
            result = detect.compute_occupancy_from_classes(rect_rois, usable, conf)
        else:
            result = detect.compute_occupancy(rect_rois, usable, overlap)
        for space_id, (occupied, _confidence) in result.items():
            predicted[(second, space_id)] = occupied
    return predicted


def predict_engine(per_second, rois, conf, size):
    """Motor de polígonos sobre fotos sueltas. Devuelve (predicho, indeterminados):
    `indeterminados` son los cajones donde el motor prefirió no decidir."""
    from occupancy_engine import OCCUPIED, UNKNOWN  # noqa: PLC0415
    from pipeline import VisionPipeline, process_still  # noqa: PLC0415

    spaces = [{"id": sid, **({"polygon": roi["polygon"]} if "polygon" in roi else {"roi": roi})} for sid, roi in rois]
    predicted, unknown = {}, set()
    for second, dets in per_second.items():
        usable = [d for d in dets if d["confidence"] >= conf]
        pipeline = VisionPipeline(lambda _img, u=usable: u, spaces, size, check_quality=False, check_motion=False)
        result = process_still(pipeline, None)
        for sid, status in result.statuses.items():
            if status.state == UNKNOWN:
                unknown.add((second, sid))
            else:
                predicted[(second, sid)] = status.state == OCCUPIED
    return predicted, unknown


def median(values):
    if not values:
        return 0.0
    ordered = sorted(values)
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2


def subset(mapping, seconds):
    allowed = set(seconds)
    return {key: value for key, value in mapping.items() if key[0] in allowed}


def evaluate_model(video, truth, rois, model_name, confs, overlaps, calibration_share, imgsz=640, tiles=1, aerial=False):
    seconds = sorted({key[0] for key in truth})
    per_second, latencies, kind, size = collect_detections(video, seconds, model_name, min(confs), imgsz, tiles, aerial)
    available = [s for s in seconds if s in per_second]
    if len(available) < 4:
        raise RuntimeError("Se necesitan al menos 4 instantes etiquetados con fotograma para separar calibración y validación.")

    cal_seconds, val_seconds = split_calibration_validation(available, calibration_share)
    best = None
    for conf in confs:
        for overlap in overlaps if kind != "occupancy" else [overlaps[0]]:
            predicted = predict(per_second, rois, conf, overlap, kind)
            score = metrics(confusion(subset(truth, cal_seconds), subset(predicted, cal_seconds)))["f1"]
            # A igual F1 se prefiere el umbral más alto: menos falsos positivos.
            if best is None or score > best["f1"] or (score == best["f1"] and conf > best["conf"]):
                best = {"conf": conf, "overlap": overlap, "f1": score}

    predicted = predict(per_second, rois, best["conf"], best["overlap"], kind)
    cal = metrics(confusion(subset(truth, cal_seconds), subset(predicted, cal_seconds)))
    val = metrics(confusion(subset(truth, val_seconds), subset(predicted, val_seconds)))

    engine = None
    if kind != "occupancy":
        pred_e, unknown = predict_engine(per_second, rois, best["conf"], size)
        asked = subset(truth, val_seconds)
        decided = {k: v for k, v in subset(pred_e, val_seconds).items()}
        engine = {
            "validation": metrics(confusion(asked, decided)),
            "unknown_rate": round(len([k for k in asked if k in unknown]) / max(1, len(asked)), 3),
        }

    return {
        "model": model_name,
        "config": {"imgsz": imgsz, "tiles": tiles},
        "kind": kind,
        "best_conf": best["conf"],
        "best_overlap": best["overlap"],
        "calibration": cal,
        "validation": val,
        "engine_polygons": engine,
        "latency_mean_ms": round(sum(latencies) / len(latencies), 1) if latencies else 0.0,
        "latency_median_ms": round(median(latencies), 1),
        "latency_p95_ms": round(percentile(latencies, 0.95), 1),
        "diagnosis": diagnose(cal["f1"], val["f1"]),
    }


# --------------------------------------------------------------------------- #
# Conjunto etiquetado de varios videos (dataset.py)
# --------------------------------------------------------------------------- #

def load_dataset(folder):
    """Videos del conjunto con sus cajones, fotogramas y verdad (solo celdas 0/1)."""
    import dataset as ds  # noqa: PLC0415

    folder = Path(folder)
    rows = ds.read_labels(folder / "etiquetas.csv")
    if not rows:
        raise ValueError(f"No hay etiquetas en {folder / 'etiquetas.csv'} (usa dataset.py extraer/etiquetar)")
    videos = []
    for entry in ds.read_manifest(folder):
        truth, frames = {}, {}
        for row in rows:
            if row["video"] != entry["stem"]:
                continue
            value = (row.get("occupied") or "").strip()
            if value not in ("0", "1"):
                continue  # sin etiquetar o «no se ve»
            second = float(row["second"])
            truth[(second, row["space_id"])] = value == "1"
            frames[second] = folder / row["frame"]
        if truth:
            videos.append({"stem": entry["stem"], "condicion": entry["condicion"], "rois": ds.load_rois(entry["cajones"]),
                           "truth": truth, "frames": frames})
    if not videos:
        raise ValueError("Ningún video tiene celdas etiquetadas con 0/1 todavía.")
    return videos


def detections_from_frames(detector, frames):
    """Corre el detector sobre los JPG etiquetados. La primera inferencia (carga del modelo,
    reserva de memoria) se descarta de la latencia: no representa el uso continuo."""
    import cv2  # noqa: PLC0415

    from stability import filter_detections  # noqa: PLC0415

    per_second, latencies, size = {}, [], None
    for second in sorted(frames):
        image = cv2.imread(str(frames[second]))
        if image is None:
            print(f"  aviso: no se pudo leer {frames[second]}", file=sys.stderr)
            continue
        if size is None:
            size = (image.shape[1], image.shape[0])
            detector(image)  # calentamiento
        dets = detector(image)
        latencies.append(detector.last_ms)
        per_second[second], _ = filter_detections(dets)
    return per_second, latencies, size


def split_dataset(videos, share=0.7, mode="tiempo"):
    """Claves (video, segundo) de calibración y validación, sin mezclar fotogramas vecinos."""
    cal, val = set(), set()
    if mode == "video":
        stems = sorted(v["stem"] for v in videos)
        if len(stems) < 2:
            raise ValueError("--split video necesita al menos 2 videos")
        cut = max(1, min(len(stems) - 1, int(round(len(stems) * share))))
        cal_stems = set(stems[:cut])
        for v in videos:
            keys = {(v["stem"], s) for s in v["frames"]}
            (cal if v["stem"] in cal_stems else val).update(keys)
        return cal, val
    for v in videos:
        c, w = split_calibration_validation(list(v["frames"]), share)
        cal.update((v["stem"], s) for s in c)
        val.update((v["stem"], s) for s in w)
    return cal, val


def _prefixed(stem, mapping):
    return {((stem, key[0]), key[1]): value for key, value in mapping.items()}


def duplicate_stats(per_second, iou_limit=0.4, nested_limit=0.8):
    """Detecciones duplicadas que sobreviven al filtro: dos cajas sobre el MISMO vehículo (se solapan
    con IoU ≥ iou_limit, o una queda casi entera dentro de la otra, p. ej. «car» y «truck» a la vez).
    Devuelve pares, fotogramas afectados y el porcentaje de fotogramas con al menos un duplicado."""
    from stability import _area, _iou  # noqa: PLC0415

    pairs = frames_hit = 0
    for dets in per_second.values():
        boxes = [d["box"] for d in dets]
        found = 0
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, b = boxes[i], boxes[j]
                inter_w = min(a["x"] + a["w"], b["x"] + b["w"]) - max(a["x"], b["x"])
                inter_h = min(a["y"] + a["h"], b["y"] + b["h"]) - max(a["y"], b["y"])
                inter = max(0.0, inter_w) * max(0.0, inter_h)
                smaller = min(_area(a), _area(b))
                if _iou(a, b) >= iou_limit or (smaller > 0 and inter / smaller >= nested_limit):
                    found += 1
        pairs += found
        frames_hit += 1 if found else 0
    total = len(per_second)
    return {"pairs": pairs, "frames_with_duplicates": frames_hit, "frames": total,
            "rate": round(frames_hit / total, 3) if total else 0.0}


def evaluate_dataset(videos, model_name, confs=DEFAULT_CONFS, overlaps=DEFAULT_OVERLAPS, calibration_share=0.7,
                     imgsz=640, tiles=1, aerial=False, split="tiempo", detector=None, keep_predictions=False):
    """Igual que evaluate_model pero con varios videos/condiciones y sobre los fotogramas etiquetados.
    `keep_predictions`: agrega `_val_truth` y `_val_pred` (celda → bool) para comparar modelos celda a celda."""
    if detector is None:
        from vision_core import YoloDetector  # noqa: PLC0415

        detector = YoloDetector(model_name, conf=min(confs), imgsz=imgsz, tiles=tiles, aerial=aerial)
    kind = detector.kind

    truth, latencies = {}, []
    for v in videos:
        v["per_second"], lat, v["size"] = detections_from_frames(detector, v["frames"])
        latencies += lat
        truth.update(_prefixed(v["stem"], {k: x for k, x in v["truth"].items() if k[0] in v["per_second"]}))
    for v in videos:
        v["frames"] = {s: p for s, p in v["frames"].items() if s in v["per_second"]}
    videos = [v for v in videos if v["frames"]]
    if sum(len(v["frames"]) for v in videos) < 4:
        raise RuntimeError("Se necesitan al menos 4 fotogramas etiquetados y legibles.")
    cal_keys, val_keys = split_dataset(videos, calibration_share, split)

    def predict_all(conf, overlap):
        out = {}
        for v in videos:
            out.update(_prefixed(v["stem"], predict(v["per_second"], v["rois"], conf, overlap, kind)))
        return out

    best = None
    for conf in confs:
        for overlap in overlaps if kind != "occupancy" else [overlaps[0]]:
            score = metrics(confusion(subset(truth, cal_keys), subset(predict_all(conf, overlap), cal_keys)))["f1"]
            if best is None or score > best["f1"] or (score == best["f1"] and conf > best["conf"]):
                best = {"conf": conf, "overlap": overlap, "f1": score}

    predicted = predict_all(best["conf"], best["overlap"])
    cal = metrics(confusion(subset(truth, cal_keys), subset(predicted, cal_keys)))
    val = metrics(confusion(subset(truth, val_keys), subset(predicted, val_keys)))

    groups = {}
    for v in videos:
        keys = {(v["stem"], s) for s in v["frames"]} & val_keys
        groups.setdefault(f"condicion:{v['condicion']}", set()).update(keys)
        groups[f"video:{v['stem']}"] = keys
    by_group = {name: metrics(confusion(subset(truth, keys), subset(predicted, keys))) for name, keys in sorted(groups.items()) if keys}

    engine = None
    if kind != "occupancy":
        decided, unknown = {}, set()
        for v in videos:
            pred_e, unk = predict_engine(v["per_second"], v["rois"], best["conf"], v["size"])
            decided.update(_prefixed(v["stem"], pred_e))
            unknown.update(((v["stem"], k[0]), k[1]) for k in unk)
        asked = subset(truth, val_keys)
        engine = {
            "validation": metrics(confusion(asked, subset(decided, val_keys))),
            "unknown_rate": round(len([k for k in asked if k in unknown]) / max(1, len(asked)), 3),
        }

    report = {
        "model": model_name,
        "config": {"imgsz": imgsz, "tiles": tiles},
        "kind": kind,
        "split": split,
        "frames": {"calibration": len(cal_keys), "validation": len(val_keys)},
        "best_conf": best["conf"],
        "best_overlap": best["overlap"],
        "calibration": cal,
        "validation": val,
        "by_group": by_group,
        "engine_polygons": engine,
        "latency_mean_ms": round(sum(latencies) / len(latencies), 1) if latencies else 0.0,
        "latency_median_ms": round(median(latencies), 1),
        "latency_p95_ms": round(percentile(latencies, 0.95), 1),
        "diagnosis": diagnose(cal["f1"], val["f1"]),
        "duplicates": duplicate_stats({(v["stem"], k): d for v in videos for k, d in v["per_second"].items()}),
    }
    if keep_predictions:
        report["_val_truth"] = subset(truth, val_keys)
        report["_val_pred"] = subset(predicted, val_keys)
    return report


CSV_COLUMNS = [
    "fecha", "modelo", "tipo", "imgsz", "mosaicos", "division", "grupo", "conjunto", "muestras",
    "precision", "recall", "f1", "exactitud", "vp", "fp", "fn", "vn", "conf", "overlap",
    "lat_media_ms", "lat_mediana_ms", "lat_p95_ms", "poligonos_f1", "indeterminados_pct",
]


def report_rows(report, stamp):
    """Filas de la hoja de resultados: global (calibración y validación) y validación por grupo."""
    eng = report.get("engine_polygons") or {}
    common = {
        "fecha": stamp, "modelo": report["model"], "tipo": report["kind"],
        "imgsz": report.get("config", {}).get("imgsz", ""), "mosaicos": report.get("config", {}).get("tiles", ""),
        "division": report.get("split", "tiempo"), "conf": report["best_conf"], "overlap": report["best_overlap"],
        "lat_media_ms": report["latency_mean_ms"], "lat_mediana_ms": report.get("latency_median_ms", ""),
        "lat_p95_ms": report["latency_p95_ms"],
    }

    def row(group, subset_name, m, with_engine=False):
        out = dict(common, grupo=group, conjunto=subset_name, muestras=m["samples"], precision=m["precision"],
                   recall=m["recall"], f1=m["f1"], exactitud=m["accuracy"], vp=m["tp"], fp=m["fp"], fn=m["fn"], vn=m["tn"])
        if with_engine and eng:
            out["poligonos_f1"] = eng["validation"]["f1"]
            out["indeterminados_pct"] = round(eng["unknown_rate"] * 100, 1)
        return out

    rows = [row("global", "calibracion", report["calibration"]), row("global", "validacion", report["validation"], True)]
    for name, m in (report.get("by_group") or {}).items():
        rows.append(row(name, "validacion", m))
    return rows


def append_csv(path, reports):
    """Agrega filas a la hoja (se abre en Excel). No borra corridas anteriores."""
    import datetime  # noqa: PLC0415

    path = Path(path)
    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    new_file = not path.exists()
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", newline="", encoding="utf-8-sig" if new_file else "utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_COLUMNS)
        if new_file:
            writer.writeheader()
        for report in reports:
            for r in report_rows(report, stamp):
                writer.writerow({k: r.get(k, "") for k in CSV_COLUMNS})


def print_report(report):
    cfg = report.get("config", {})
    print(f"\n=== {report['model']} ({report['kind']}) · imgsz {cfg.get('imgsz', 640)} · mosaicos {cfg.get('tiles', 1)} ===")
    print(f"Umbrales elegidos con la calibración: --conf {report['best_conf']} --overlap {report['best_overlap']}")
    for name in ("calibration", "validation"):
        m = report[name]
        label = "Calibración" if name == "calibration" else "Validación  "
        print(
            f"{label} n={m['samples']:<3} precisión {m['precision']:.2f}  "
            f"exhaustividad {m['recall']:.2f}  F1 {m['f1']:.2f}  exactitud {m['accuracy']:.2f}"
        )
    eng = report.get("engine_polygons")
    if eng:
        m = eng["validation"]
        print(
            f"Motor de polígonos (validación) precisión {m['precision']:.2f}  exhaustividad {m['recall']:.2f}  F1 {m['f1']:.2f}  "
            f"· indeterminados {eng['unknown_rate'] * 100:.0f} % (se abstiene en vez de adivinar)"
        )
        v = report["validation"]
        print(f"Matriz de confusión (validación, motor clásico): VP {v['tp']} · FP {v['fp']} · FN {v['fn']} · VN {v['tn']}")
    if report.get("by_group"):
        for name, m in report["by_group"].items():
            print(f"  validación {name:<28} n={m['samples']:<4} precisión {m['precision']:.2f}  exhaustividad {m['recall']:.2f}  F1 {m['f1']:.2f}")
    print(
        f"Latencia de inferencia: media {report['latency_mean_ms']} ms · mediana {report.get('latency_median_ms', '-')} ms "
        f"· p95 {report['latency_p95_ms']} ms"
    )
    dup = report.get("duplicates")
    if dup:
        print(f"Detecciones duplicadas: {dup['pairs']} par(es) en {dup['frames_with_duplicates']} de {dup['frames']} fotogramas "
              f"({dup['rate'] * 100:.1f} %)")
    print(f"Diagnóstico: {report['diagnosis']}")


def parse_args():
    parser = argparse.ArgumentParser(description="Evalúa el detector con calibración/validación separadas.")
    parser.add_argument("--dataset", help="Carpeta preparada con dataset.py (videos.csv + etiquetas.csv + frames/)")
    parser.add_argument("--split", choices=["tiempo", "video"], default="tiempo",
                        help="Con --dataset: 70/30 cronológico dentro de cada video, o videos completos reservados")
    parser.add_argument("--csv", help="Agregar los resultados a esta hoja CSV (se abre en Excel)")
    parser.add_argument("--video", help="Un solo video (modo clásico)")
    parser.add_argument("--truth", help="CSV: second,space_id,occupied (modo clásico)")
    parser.add_argument("--rois", help="JSON con los cajones (x,y,w,h en 0–1)")
    parser.add_argument("--lane-id", help="Leer los cajones de Firestore en vez de --rois")
    parser.add_argument("--credentials", default=str(Path(__file__).resolve().parent / "serviceAccountKey.json"))
    parser.add_argument("--model", action="append", help="Puede repetirse para comparar modelos (por defecto yolo26n)")
    parser.add_argument("--imgsz", action="append", type=int, help="Tamaño de entrada; puede repetirse (por defecto 640)")
    parser.add_argument("--tiles", action="append", type=int, help="Mosaicos 1/2/3; puede repetirse (por defecto 1)")
    parser.add_argument("--aerial", action="store_true", help="Vista cenital: acepta etiquetas como 'cell phone' para los autos")
    parser.add_argument("--calibration-share", type=float, default=0.7)
    parser.add_argument("--json", help="Guardar el reporte en este archivo")
    return parser.parse_args()


def main_dataset(args):
    reports = []
    for model_name in args.model or ["yolo26n"]:
        for imgsz in args.imgsz or [640]:
            for tiles in args.tiles or [1]:
                videos = load_dataset(args.dataset)  # se recarga: evaluate_dataset anota cada video
                report = evaluate_dataset(videos, model_name, DEFAULT_CONFS, DEFAULT_OVERLAPS, args.calibration_share,
                                          imgsz, tiles, args.aerial, args.split)
                print_report(report)
                reports.append(report)
    if args.csv:
        append_csv(args.csv, reports)
        print(f"\nResultados agregados a {args.csv}")
    if args.json:
        Path(args.json).write_text(json.dumps(reports, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"Reporte guardado en {args.json}")
    return reports


def main():
    args = parse_args()
    if args.dataset:
        main_dataset(args)
        return
    if not (args.video and args.truth):
        print("Indica --dataset carpeta, o --video y --truth.", file=sys.stderr)
        sys.exit(2)
    truth = load_truth(args.truth)

    if args.rois:
        rois = load_rois(args.rois)
    elif args.lane_id:
        import detect  # noqa: PLC0415

        db = detect.init_firestore(args.credentials)
        rois = [(sid, ({"polygon": d["polygon"]} if d.get("polygon") else d["roi"]))
                for sid, d in detect.get_ordered_spaces(db, args.lane_id) if d.get("polygon") or isinstance(d.get("roi"), dict)]
    else:
        print("Indica --rois cajones.json o --lane-id.", file=sys.stderr)
        sys.exit(2)
    if not rois:
        print("No hay cajones con región mapeada.", file=sys.stderr)
        sys.exit(2)

    unknown = {key[1] for key in truth} - {sid for sid, _ in rois}
    if unknown:
        print(f"El CSV menciona cajones sin región mapeada: {sorted(unknown)}", file=sys.stderr)
        sys.exit(2)

    reports = []
    for model_name in args.model or ["yolo26n"]:
        for imgsz in args.imgsz or [640]:
            for tiles in args.tiles or [1]:
                report = evaluate_model(args.video, truth, rois, model_name, DEFAULT_CONFS, DEFAULT_OVERLAPS,
                                        args.calibration_share, imgsz, tiles, args.aerial)
                print_report(report)
                reports.append(report)

    if len(reports) > 1:
        print("\n=== Comparación (validación) ===")
        print(f"{'modelo':<14}{'imgsz':>6}{'mosaicos':>9}{'F1':>7}{'recall':>8}{'ms/img':>9}")
        for r in sorted(reports, key=lambda r: -r["validation"]["f1"]):
            print(f"{r['model']:<14}{r['config']['imgsz']:>6}{r['config']['tiles']:>9}{r['validation']['f1']:>7.2f}"
                  f"{r['validation']['recall']:>8.2f}{r['latency_mean_ms']:>9.1f}")
        print("Elija la configuración más rápida cuyo F1 de VALIDACIÓN no sea claramente peor que la mejor.")

    if args.csv:
        append_csv(args.csv, reports)
        print(f"\nResultados agregados a {args.csv}")
    if args.json:
        Path(args.json).write_text(json.dumps(reports, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"\nReporte guardado en {args.json}")


if __name__ == "__main__":
    main()
