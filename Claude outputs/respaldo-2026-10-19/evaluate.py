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
                               yolov8s, mejor cámara o mejor mapeo de cajones)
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
    python evaluate.py --video v.mp4 --truth verdad.csv --lane-id lane-001 --model yolov8n --model yolov8s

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
            "Probar un modelo más grande (yolov8s), mejorar el ángulo/iluminación de la cámara "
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
        "latency_p95_ms": round(percentile(latencies, 0.95), 1),
        "diagnosis": diagnose(cal["f1"], val["f1"]),
    }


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
    print(f"Latencia de inferencia: media {report['latency_mean_ms']} ms · p95 {report['latency_p95_ms']} ms")
    print(f"Diagnóstico: {report['diagnosis']}")


def parse_args():
    parser = argparse.ArgumentParser(description="Evalúa el detector con calibración/validación separadas.")
    parser.add_argument("--video", required=True)
    parser.add_argument("--truth", required=True, help="CSV: second,space_id,occupied")
    parser.add_argument("--rois", help="JSON con los cajones (x,y,w,h en 0–1)")
    parser.add_argument("--lane-id", help="Leer los cajones de Firestore en vez de --rois")
    parser.add_argument("--credentials", default=str(Path(__file__).resolve().parent / "serviceAccountKey.json"))
    parser.add_argument("--model", action="append", help="Puede repetirse para comparar modelos (por defecto yolov8n)")
    parser.add_argument("--imgsz", action="append", type=int, help="Tamaño de entrada; puede repetirse (por defecto 640)")
    parser.add_argument("--tiles", action="append", type=int, help="Mosaicos 1/2/3; puede repetirse (por defecto 1)")
    parser.add_argument("--aerial", action="store_true", help="Vista cenital: acepta etiquetas como 'cell phone' para los autos")
    parser.add_argument("--calibration-share", type=float, default=0.7)
    parser.add_argument("--json", help="Guardar el reporte en este archivo")
    return parser.parse_args()


def main():
    args = parse_args()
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
    for model_name in args.model or ["yolov8n"]:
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

    if args.json:
        Path(args.json).write_text(json.dumps(reports, indent=2, ensure_ascii=False), encoding="utf-8")
        print(f"\nReporte guardado en {args.json}")


if __name__ == "__main__":
    main()
