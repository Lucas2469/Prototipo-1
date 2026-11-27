"""
Comparación formal de modelos: YOLO26 n/s/m frente a YOLOv8 (línea base).

Mide, con los MISMOS fotogramas, el mismo tamaño de entrada y el mismo equipo:
  - Velocidad: ms por inferencia (mediana, p95 y media) tras un calentamiento.
    Es el tiempo del detector completo: preparar la imagen, el modelo y la conversión de cajas.
  - Precisión del estado de los cajones sobre el conjunto etiquetado (dataset.py):
    precisión, recall y F1 de VALIDACIÓN con su intervalo de confianza del 95 % (bootstrap por fotograma).
  - Diferencia frente a la línea base, con la prueba de McNemar sobre las mismas celdas:
    p < 0.05 indica que la diferencia de aciertos no es casualidad.

Uso (PowerShell, desde vision\\):
    python compare_models.py --dataset dataset
    python compare_models.py --dataset dataset --modelos yolo26n yolo26s yolo26m yolov8n yolov8s --base yolov8n
    python compare_models.py --video parking_test.mp4 --aerial          # solo velocidad (sin etiquetas)

Resultado: una fila por modelo en comparacion_modelos.csv (se abre en Excel; agrega, no borra).
Guía completa: docs/GUIA-EVALUACION.md
"""

from __future__ import annotations

import argparse
import csv
import datetime
import math
import platform
import random
import sys
import time
from pathlib import Path

import evaluate

DEFAULT_MODELS = ["yolo26n", "yolo26s", "yolo26m", "yolov8n", "yolov8s"]
DEFAULT_BASE = "yolov8n"

CSV_COLUMNS = [
    "fecha", "equipo", "modelo", "familia", "imgsz", "mosaicos", "parametros_M", "tamano_MB",
    "muestras_velocidad", "ms_mediana", "ms_p95", "ms_media", "fps_mediana",
    "division", "celdas_validacion", "precision_val", "recall_val", "f1_val", "f1_val_ic95_inf", "f1_val_ic95_sup",
    "f1_cal", "conf", "overlap", "poligonos_f1", "indeterminados_pct",
    "base", "dif_f1_vs_base", "mcnemar_b", "mcnemar_c", "mcnemar_p", "veces_mas_rapido_que_base",
]


# --------------------------------------------------------------------------- #
# Estadística (pura)
# --------------------------------------------------------------------------- #

def family(model_name: str) -> str:
    name = Path(str(model_name)).stem.lower()
    for prefix, label in (("yolo26", "YOLO26"), ("yolov8", "YOLOv8"), ("yolo11", "YOLO11")):
        if name.startswith(prefix):
            return label
    return "otro"


def mcnemar(truth: dict, pred_a: dict, pred_b: dict):
    """Prueba exacta de McNemar sobre las celdas que ambos modelos decidieron.
    b = A acierta y B falla · c = B acierta y A falla. Devuelve (b, c, p bilateral)."""
    b = c = 0
    for key, real in truth.items():
        if key not in pred_a or key not in pred_b:
            continue
        ok_a, ok_b = pred_a[key] == real, pred_b[key] == real
        if ok_a and not ok_b:
            b += 1
        elif ok_b and not ok_a:
            c += 1
    n = b + c
    if n == 0:
        return b, c, 1.0
    tail = sum(math.comb(n, k) for k in range(0, min(b, c) + 1)) / 2 ** n
    return b, c, round(min(1.0, 2 * tail), 4)


def _f1(tp, fp, fn):
    precision = tp / (tp + fp) if tp + fp else 0.0
    recall = tp / (tp + fn) if tp + fn else 0.0
    return 2 * precision * recall / (precision + recall) if precision + recall else 0.0


def bootstrap_f1(truth: dict, predicted: dict, iterations: int = 1000, seed: int = 7):
    """IC 95 % del F1 remuestreando FOTOGRAMAS (no celdas: las celdas de un mismo
    fotograma no son independientes). Claves: ((video, segundo), cajón)."""
    per_frame = {}
    for key, real in truth.items():
        if key not in predicted:
            continue
        guess = predicted[key]
        counts = per_frame.setdefault(key[0], [0, 0, 0])
        if real and guess:
            counts[0] += 1
        elif guess and not real:
            counts[1] += 1
        elif real and not guess:
            counts[2] += 1
    frames = list(per_frame.values())
    if not frames:
        return 0.0, 0.0
    rng = random.Random(seed)
    scores = []
    for _ in range(iterations):
        tp = fp = fn = 0
        for _ in range(len(frames)):
            f = frames[rng.randrange(len(frames))]
            tp, fp, fn = tp + f[0], fp + f[1], fn + f[2]
        scores.append(_f1(tp, fp, fn))
    scores.sort()
    return round(scores[int(0.025 * (iterations - 1))], 4), round(scores[int(0.975 * (iterations - 1))], 4)


def speed_stats(latencies: list[float]) -> dict:
    if not latencies:
        return {"n": 0, "median": 0.0, "p95": 0.0, "mean": 0.0, "fps": 0.0}
    med = evaluate.median(latencies)
    return {
        "n": len(latencies),
        "median": round(med, 1),
        "p95": round(evaluate.percentile(latencies, 0.95), 1),
        "mean": round(sum(latencies) / len(latencies), 1),
        "fps": round(1000.0 / med, 1) if med > 0 else 0.0,
    }


# --------------------------------------------------------------------------- #
# Medición
# --------------------------------------------------------------------------- #

def device_info() -> str:
    try:
        import torch  # noqa: PLC0415

        if torch.cuda.is_available():
            return f"GPU {torch.cuda.get_device_name(0)}"
    except Exception:  # noqa: BLE001
        pass
    return f"CPU {platform.processor() or platform.machine()} ({platform.system()})"


def model_info(detector) -> tuple[float | str, float | str]:
    params = size = ""
    try:
        params = round(sum(p.numel() for p in detector.model.model.parameters()) / 1e6, 2)
    except Exception:  # noqa: BLE001
        pass
    try:
        path = Path(str(detector.weights))
        if path.exists():
            size = round(path.stat().st_size / 1e6, 1)
    except Exception:  # noqa: BLE001
        pass
    return params, size


def speed_images(dataset: str | None, video: str | None, count: int):
    """Imágenes para medir velocidad: los fotogramas etiquetados, o `count` del video repartidos."""
    import cv2  # noqa: PLC0415

    images = []
    if dataset:
        paths = []
        for v in evaluate.load_dataset(dataset):
            paths += [v["frames"][s] for s in sorted(v["frames"])]
        step = max(1, len(paths) // max(1, count))
        for path in paths[::step][:count]:
            image = cv2.imread(str(path))
            if image is not None:
                images.append(image)
    elif video:
        cap = cv2.VideoCapture(video)
        total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        if total <= 0:
            raise RuntimeError(f"No se pudo leer el video {video}")
        for index in range(count):
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(index * total / count))
            ok, frame = cap.read()
            if ok:
                images.append(frame)
        cap.release()
    if not images:
        raise RuntimeError("No hay imágenes para medir la velocidad.")
    return images


def measure_speed(detector, images, warmup: int = 10) -> list[float]:
    """Calentamiento (no cuenta) y luego una inferencia por imagen."""
    for i in range(min(warmup, len(images)) or 1):
        detector(images[i % len(images)])
    latencies = []
    for image in images:
        detector(image)
        latencies.append(detector.last_ms)
    return latencies


def compare(models, base, dataset=None, video=None, imgsz=640, tiles=1, aerial=False, split="tiempo",
            samples=100, warmup=10, detector_factory=None, detail_csv=None):
    """Mide cada modelo y lo compara con la línea base. Devuelve una fila (dict) por modelo."""
    if detector_factory is None:
        from vision_core import YoloDetector  # noqa: PLC0415

        def detector_factory(name):
            return YoloDetector(name, conf=min(evaluate.DEFAULT_CONFS), imgsz=imgsz, tiles=tiles, aerial=aerial)

    ordered = [base] + [m for m in models if m != base] if base in models else list(models)
    images = speed_images(dataset, video, samples)
    equipo = device_info()
    results = {}
    for name in ordered:
        print(f"\n--- {name} ---")
        detector = detector_factory(name)
        params, size = model_info(detector)
        t0 = time.perf_counter()
        speed = speed_stats(measure_speed(detector, images, warmup))
        print(f"Velocidad ({speed['n']} imágenes): mediana {speed['median']} ms · p95 {speed['p95']} ms · {speed['fps']} fps")
        report = None
        if dataset:
            report = evaluate.evaluate_dataset(evaluate.load_dataset(dataset), name, imgsz=imgsz, tiles=tiles, aerial=aerial,
                                               split=split, detector=detector, keep_predictions=True)
            evaluate.print_report(report)
            if detail_csv:
                evaluate.append_csv(detail_csv, [{k: v for k, v in report.items() if not k.startswith("_")}])
        print(f"({time.perf_counter() - t0:.0f} s)")
        results[name] = {"speed": speed, "report": report, "params": params, "size": size}

    stamp = datetime.datetime.now().strftime("%Y-%m-%d %H:%M")
    base_result = results.get(base)
    rows = []
    for name in ordered:
        r = results[name]
        speed, report = r["speed"], r["report"]
        row = {
            "fecha": stamp, "equipo": equipo, "modelo": name, "familia": family(name), "imgsz": imgsz, "mosaicos": tiles,
            "parametros_M": r["params"], "tamano_MB": r["size"], "muestras_velocidad": speed["n"],
            "ms_mediana": speed["median"], "ms_p95": speed["p95"], "ms_media": speed["mean"], "fps_mediana": speed["fps"],
            "base": base if base_result else "",
        }
        if base_result and base_result["speed"]["median"] and speed["median"]:
            row["veces_mas_rapido_que_base"] = round(base_result["speed"]["median"] / speed["median"], 2)
        if report:
            val = report["validation"]
            low, high = bootstrap_f1(report["_val_truth"], report["_val_pred"])
            eng = report.get("engine_polygons") or {}
            row.update({
                "division": report["split"], "celdas_validacion": val["samples"], "precision_val": val["precision"],
                "recall_val": val["recall"], "f1_val": val["f1"], "f1_val_ic95_inf": low, "f1_val_ic95_sup": high,
                "f1_cal": report["calibration"]["f1"], "conf": report["best_conf"], "overlap": report["best_overlap"],
                "poligonos_f1": eng.get("validation", {}).get("f1", ""),
                "indeterminados_pct": round(eng["unknown_rate"] * 100, 1) if eng else "",
            })
            if base_result and base_result["report"]:
                base_report = base_result["report"]
                row["dif_f1_vs_base"] = round(val["f1"] - base_report["validation"]["f1"], 4)
                b, c, p = mcnemar(report["_val_truth"], report["_val_pred"], base_report["_val_pred"])
                row.update({"mcnemar_b": b, "mcnemar_c": c, "mcnemar_p": p})
        rows.append(row)
    return rows


def append_rows(path, rows):
    path = Path(path)
    new_file = not path.exists()
    path.parent.mkdir(parents=True, exist_ok=True)
    with open(path, "a", newline="", encoding="utf-8-sig" if new_file else "utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_COLUMNS)
        if new_file:
            writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in CSV_COLUMNS})


def print_table(rows):
    print("\n=== Comparación de modelos ===")
    print(f"{'modelo':<10}{'familia':<8}{'ms med':>8}{'ms p95':>8}{'fps':>7}{'F1 val':>8}{'IC 95 %':>15}{'ΔF1':>8}{'McNemar p':>11}")
    for r in rows:
        ic = f"{r['f1_val_ic95_inf']:.2f}–{r['f1_val_ic95_sup']:.2f}" if r.get("f1_val_ic95_inf", "") != "" else "-"
        f1 = f"{r['f1_val']:.3f}" if r.get("f1_val", "") != "" else "-"
        diff = f"{r['dif_f1_vs_base']:+.3f}" if r.get("dif_f1_vs_base", "") != "" else "-"
        p = f"{r['mcnemar_p']:.3f}" if r.get("mcnemar_p", "") != "" else "-"
        print(f"{r['modelo']:<10}{r['familia']:<8}{r['ms_mediana']:>8}{r['ms_p95']:>8}{r['fps_mediana']:>7}{f1:>8}{ic:>15}{diff:>8}{p:>11}")
    print("ΔF1 y McNemar respecto de la línea base. p < 0.05: la diferencia de aciertos es significativa.")


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Compara modelos YOLO en velocidad y precisión.")
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--dataset", help="Conjunto etiquetado (dataset.py): velocidad + precisión")
    source.add_argument("--video", help="Solo velocidad, con fotogramas de este video")
    parser.add_argument("--modelos", nargs="+", default=DEFAULT_MODELS)
    parser.add_argument("--base", default=DEFAULT_BASE, help="Modelo de referencia (por omisión yolov8n)")
    parser.add_argument("--imgsz", type=int, default=640)
    parser.add_argument("--tiles", type=int, default=1)
    parser.add_argument("--aerial", action="store_true", help="Vista cenital (dron/techo)")
    parser.add_argument("--split", choices=["tiempo", "video"], default="tiempo")
    parser.add_argument("--muestras", type=int, default=100, help="Imágenes para medir velocidad")
    parser.add_argument("--calentamiento", type=int, default=10)
    parser.add_argument("--csv", help="Hoja de salida (por omisión <dataset>/comparacion_modelos.csv o comparacion_modelos.csv)")
    parser.add_argument("--detalle", help="Además agrega las filas de evaluate.py (global, por condición y video) a esta hoja")
    return parser.parse_args(argv)


def main(argv=None, detector_factory=None) -> int:
    args = parse_args(argv)
    out = args.csv or (str(Path(args.dataset) / "comparacion_modelos.csv") if args.dataset else "comparacion_modelos.csv")
    rows = compare(args.modelos, args.base, args.dataset, args.video, args.imgsz, args.tiles, args.aerial, args.split,
                   args.muestras, args.calentamiento, detector_factory, args.detalle)
    print_table(rows)
    append_rows(out, rows)
    print(f"\nFilas agregadas a {out}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
