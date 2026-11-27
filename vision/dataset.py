"""
Conjunto etiquetado para medir la ocupación por cajón (precisión, recall, F1).

Flujo completo (detalle en docs/GUIA-EVALUACION.md):

  1) Cajones de cada cámara/carril → JSON (o escríbelos a mano):
        python dataset.py cajones --lane-id lane-001 --salida dataset/cajones/lane-001.json

  2) Lista de videos en dataset/videos.csv (uno por fila):
        video,cajones,condicion,carril
        videos/carril1_manana.mp4,dataset/cajones/lane-001.json,dia,lane-001
        videos/carril1_noche.mp4,dataset/cajones/lane-001.json,noche,lane-001

  3) Extraer fotogramas (reparte el total entre los videos, separados ≥ 2 s):
        python dataset.py extraer --dataset dataset --total 300

  4) Etiquetar a mano cada cajón (ventana con clics):
        python dataset.py etiquetar --dataset dataset

  5) Revisar que esté completo y balanceado:
        python dataset.py revisar --dataset dataset

  6) Medir:  python evaluate.py --dataset dataset --model yolo26n --csv dataset/resultados.csv

Formato de dataset/etiquetas.csv (lo crea el paso 3; el paso 4 lo llena):
    video,second,frame,space_id,occupied,condicion
    carril1_manana,12.50,frames/carril1_manana/carril1_manana_t0012.50.jpg,space-001,1,dia
  occupied: 1 = ocupado · 0 = libre · ? = no se ve (se excluye) · vacío = sin etiquetar.
"""

from __future__ import annotations

import argparse
import csv
import json
import sys
from collections import Counter, defaultdict
from pathlib import Path

LABEL_COLUMNS = ["video", "second", "frame", "space_id", "occupied", "condicion"]
VALID = {"0", "1", "?"}
MIN_FRAMES = 200
MAX_FRAMES = 500


# --------------------------------------------------------------------------- #
# Archivos (puro)
# --------------------------------------------------------------------------- #

def read_manifest(dataset: Path) -> list[dict]:
    path = dataset / "videos.csv"
    if not path.exists():
        raise FileNotFoundError(f"Falta {path} (columnas: video,cajones,condicion,carril)")
    rows = []
    with open(path, newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = {"video", "cajones"} - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"A videos.csv le faltan columnas: {sorted(missing)}")
        for row in reader:
            if not (row.get("video") or "").strip():
                continue
            video = _resolve(dataset, row["video"].strip())
            rows.append(
                {
                    "video": video,
                    "stem": video.stem,
                    "cajones": _resolve(dataset, row["cajones"].strip()),
                    "condicion": (row.get("condicion") or "").strip() or "sin_dato",
                    "carril": (row.get("carril") or "").strip(),
                }
            )
    stems = Counter(r["stem"] for r in rows)
    repeated = [s for s, n in stems.items() if n > 1]
    if repeated:
        raise ValueError(f"Dos videos con el mismo nombre de archivo: {repeated}. Renómbralos.")
    return rows


def _resolve(dataset: Path, value: str) -> Path:
    """Rutas relativas: primero a la carpeta actual, luego a la del dataset."""
    path = Path(value)
    if path.is_absolute() or path.exists():
        return path
    return dataset / path if (dataset / path).exists() else path


def load_rois(path: Path) -> list[tuple[str, dict]]:
    """{"space-001": {"x","y","w","h"} | {"polygon": [{"x","y"},…]}} en coordenadas 0–1."""
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    rois = []
    for space_id, roi in data.items():
        if isinstance(roi, dict) and (("polygon" in roi and len(roi["polygon"]) >= 3) or all(k in roi for k in ("x", "y", "w", "h"))):
            entry = {"polygon": roi["polygon"]} if "polygon" in roi else {k: float(roi[k]) for k in ("x", "y", "w", "h")}
            if "label" in roi:
                entry["label"] = roi["label"]
            rois.append((space_id, entry))
        else:
            raise ValueError(f"Cajón '{space_id}' en {path}: faltan x,y,w,h o un polygon con 3+ puntos")
    if not rois:
        raise ValueError(f"{path} no tiene cajones")
    return rois


def read_labels(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with open(path, newline="", encoding="utf-8-sig") as handle:
        reader = csv.DictReader(handle)
        missing = set(LABEL_COLUMNS) - set(reader.fieldnames or [])
        if missing:
            raise ValueError(f"A {path.name} le faltan columnas: {sorted(missing)}")
        return [dict(row) for row in reader]


def write_labels(path: Path, rows: list[dict]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    with open(tmp, "w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(handle, fieldnames=LABEL_COLUMNS)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in LABEL_COLUMNS})
    tmp.replace(path)  # escritura atómica: un corte de luz no deja el CSV a medias


def sample_seconds(duration_s: float, count: int, min_gap_s: float = 2.0, margin_s: float = 0.5) -> list[float]:
    """Instantes repartidos de forma pareja en el video, separados al menos `min_gap_s`
    (fotogramas casi iguales no aportan información nueva y inflan las cifras)."""
    usable = duration_s - 2 * margin_s
    if usable <= 0 or count <= 0:
        return []
    count = min(count, int(usable // min_gap_s) + 1)
    if count == 1:
        return [round(margin_s + usable / 2, 2)]
    step = usable / (count - 1)
    return [round(margin_s + i * step, 2) for i in range(count)]


def split_total(total: int, durations: list[float], min_gap_s: float = 2.0) -> list[int]:
    """Reparte `total` fotogramas entre videos en proporción a su duración, sin pasar
    lo que cada uno puede dar con la separación mínima."""
    capacity = [max(0, int(max(0.0, d - 1.0) // min_gap_s) + 1) if d > 1.0 else 0 for d in durations]
    weight = sum(durations) or 1.0
    shares = [min(cap, int(round(total * d / weight))) for d, cap in zip(durations, capacity)]
    # reparte lo que falte entre los que aún tienen capacidad
    missing = total - sum(shares)
    while missing > 0 and any(s < c for s, c in zip(shares, capacity)):
        for i in sorted(range(len(shares)), key=lambda i: -(capacity[i] - shares[i])):
            if missing <= 0:
                break
            if shares[i] < capacity[i]:
                shares[i] += 1
                missing -= 1
    return shares


def template_rows(stem: str, seconds: list[float], frame_paths: list[str], rois, condicion: str, existing: list[dict]) -> list[dict]:
    """Filas nuevas (una por fotograma × cajón), sin duplicar las que ya existen."""
    have = {(r["video"], f"{float(r['second']):.2f}", r["space_id"]) for r in existing}
    rows = []
    for second, frame in zip(seconds, frame_paths):
        for space_id, _roi in rois:
            key = (stem, f"{second:.2f}", space_id)
            if key in have:
                continue
            rows.append({"video": stem, "second": f"{second:.2f}", "frame": frame, "space_id": space_id,
                         "occupied": "", "condicion": condicion})
    return rows


def summarize(rows: list[dict]) -> dict:
    """Conteos para revisar el conjunto antes de medir."""
    frames = defaultdict(set)
    pending_frames = set()
    labels = Counter()
    invalid = []
    by_condition = defaultdict(Counter)
    for row in rows:
        key = (row["video"], row["second"])
        frames[row["video"]].add(row["second"])
        value = (row.get("occupied") or "").strip()
        if value == "":
            pending_frames.add(key)
            labels["pendiente"] += 1
        elif value not in VALID:
            invalid.append(row)
        else:
            name = {"1": "ocupado", "0": "libre", "?": "no_visible"}[value]
            labels[name] += 1
            by_condition[row.get("condicion") or "sin_dato"][name] += 1
    total_frames = sum(len(s) for s in frames.values())
    complete_frames = total_frames - len(pending_frames)
    decided = labels["ocupado"] + labels["libre"]
    minority = min(labels["ocupado"], labels["libre"]) / decided if decided else 0.0
    warnings = []
    if complete_frames < MIN_FRAMES:
        warnings.append(f"Solo {complete_frames} fotogramas completos: el objetivo es {MIN_FRAMES}–{MAX_FRAMES}.")
    if decided and minority < 0.15:
        warnings.append(f"Clases desbalanceadas: la minoritaria es {minority:.0%} de los cajones. Agrega horas pico y horas vacías.")
    if len(by_condition) < 2:
        warnings.append("Una sola condición (día/tarde/noche…): las cifras no dirán nada de otras horas.")
    if invalid:
        warnings.append(f"{len(invalid)} celdas con valores inválidos (usa 1, 0 o ?).")
    return {
        "videos": {v: len(s) for v, s in sorted(frames.items())},
        "frames_total": total_frames,
        "frames_completos": complete_frames,
        "etiquetas": dict(labels),
        "por_condicion": {k: dict(v) for k, v in sorted(by_condition.items())},
        "minoritaria": round(minority, 3),
        "avisos": warnings,
    }


# --------------------------------------------------------------------------- #
# Comandos
# --------------------------------------------------------------------------- #

def cmd_cajones(args) -> int:
    import detect  # noqa: PLC0415  (necesita firebase-admin y serviceAccountKey.json)

    db = detect.init_firestore(args.credentials)
    out = {}
    for space_id, data in detect.get_ordered_spaces(db, args.lane_id):
        if data.get("polygon"):
            out[space_id] = {"polygon": data["polygon"], "label": data.get("label", "")}
        elif isinstance(data.get("roi"), dict):
            out[space_id] = {**{k: data["roi"][k] for k in ("x", "y", "w", "h")}, "label": data.get("label", "")}
    if not out:
        print(f"El carril {args.lane_id} no tiene cajones mapeados.", file=sys.stderr)
        return 2
    Path(args.salida).parent.mkdir(parents=True, exist_ok=True)
    Path(args.salida).write_text(json.dumps(out, indent=2, ensure_ascii=False), encoding="utf-8")
    print(f"{len(out)} cajones guardados en {args.salida}")
    return 0


def cmd_extraer(args) -> int:
    import cv2  # noqa: PLC0415

    dataset = Path(args.dataset)
    manifest = read_manifest(dataset)
    durations = []
    for entry in manifest:
        cap = cv2.VideoCapture(str(entry["video"]))
        if not cap.isOpened():
            print(f"No se pudo abrir {entry['video']}", file=sys.stderr)
            return 2
        fps = cap.get(cv2.CAP_PROP_FPS) or 0.0
        frames = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0.0
        cap.release()
        durations.append(frames / fps if fps > 0 else 0.0)

    shares = split_total(args.total, durations, args.separacion)
    labels_path = dataset / "etiquetas.csv"
    existing = read_labels(labels_path)
    new_rows = []
    for entry, duration, share in zip(manifest, durations, shares):
        rois = load_rois(entry["cajones"])
        seconds = sample_seconds(duration, share, args.separacion)
        folder = dataset / "frames" / entry["stem"]
        folder.mkdir(parents=True, exist_ok=True)
        cap = cv2.VideoCapture(str(entry["video"]))
        saved_seconds, saved_paths = [], []
        for second in seconds:
            name = f"{entry['stem']}_t{second:07.2f}.jpg"
            target = folder / name
            if not target.exists():
                cap.set(cv2.CAP_PROP_POS_MSEC, second * 1000)
                ok, frame = cap.read()
                if not ok:
                    print(f"  aviso: sin fotograma en {entry['stem']} @ {second}s", file=sys.stderr)
                    continue
                cv2.imwrite(str(target), frame, [int(cv2.IMWRITE_JPEG_QUALITY), 95])
            saved_seconds.append(second)
            saved_paths.append(target.relative_to(dataset).as_posix())
        cap.release()
        rows = template_rows(entry["stem"], saved_seconds, saved_paths, rois, entry["condicion"], existing + new_rows)
        new_rows += rows
        print(f"{entry['stem']}: {duration:.0f} s de video → {len(saved_seconds)} fotogramas × {len(rois)} cajones")

    write_labels(labels_path, existing + new_rows)
    print(f"\n{len(new_rows)} filas nuevas en {labels_path}. Ahora: python dataset.py etiquetar --dataset {args.dataset}")
    return 0


def _point_in_roi(px: float, py: float, roi: dict) -> bool:
    if "polygon" in roi:
        inside = False
        pts = roi["polygon"]
        j = len(pts) - 1
        for i in range(len(pts)):
            xi, yi, xj, yj = pts[i]["x"], pts[i]["y"], pts[j]["x"], pts[j]["y"]
            if (yi > py) != (yj > py) and px < (xj - xi) * (py - yi) / ((yj - yi) or 1e-12) + xi:
                inside = not inside
            j = i
        return inside
    return roi["x"] <= px <= roi["x"] + roi["w"] and roi["y"] <= py <= roi["y"] + roi["h"]


def next_label(value: str) -> str:
    """Clic izquierdo: vacío → ocupado → libre → ocupado …"""
    return "0" if value == "1" else "1"


HELP = (
    "Clic izq: ocupado/libre · Clic der: no se ve (?) · L: resto libre · O: resto ocupado · "
    "C: copiar el anterior · N/espacio: siguiente · P: anterior · F: siguiente pendiente · Q: guardar y salir"
)


def cmd_etiquetar(args) -> int:
    import cv2  # noqa: PLC0415
    import numpy as np  # noqa: PLC0415

    dataset = Path(args.dataset)
    labels_path = dataset / "etiquetas.csv"
    rows = read_labels(labels_path)
    if not rows:
        print("No hay etiquetas.csv: corre primero  python dataset.py extraer", file=sys.stderr)
        return 2
    rois_by_video = {e["stem"]: dict(load_rois(e["cajones"])) for e in read_manifest(dataset)}

    frames = []  # [(video, second, frame, [índices de filas])]
    index = {}
    for i, row in enumerate(rows):
        key = (row["video"], row["second"])
        if key not in index:
            index[key] = len(frames)
            frames.append([row["video"], row["second"], row["frame"], []])
        frames[index[key]][3].append(i)

    def pending(f):
        return any((rows[i]["occupied"] or "").strip() == "" for i in f[3])

    position = next((k for k, f in enumerate(frames) if pending(f)), 0)
    window = "Etiquetado de cajones"
    cv2.namedWindow(window, cv2.WINDOW_NORMAL)
    state = {"click": None}

    def on_mouse(event, x, y, _flags, _param):
        if event in (cv2.EVENT_LBUTTONDOWN, cv2.EVENT_RBUTTONDOWN):
            state["click"] = (x, y, event == cv2.EVENT_RBUTTONDOWN)

    cv2.setMouseCallback(window, on_mouse)
    colors = {"1": (60, 60, 230), "0": (90, 200, 90), "?": (0, 200, 230), "": (170, 170, 170)}
    cache = {}
    print(HELP)
    while True:
        video, second, frame_rel, idxs = frames[position]
        if frame_rel not in cache:
            cache.clear()
            image = cv2.imread(str(dataset / frame_rel))
            if image is None:
                image = np.zeros((480, 640, 3), np.uint8)
                cv2.putText(image, f"No existe {frame_rel}", (20, 240), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 1)
            cache[frame_rel] = image
        base = cache[frame_rel]
        h, w = base.shape[:2]
        rois = rois_by_video.get(video, {})

        if state["click"] is not None:
            cx, cy, right = state["click"]
            state["click"] = None
            for i in idxs:
                roi = rois.get(rows[i]["space_id"])
                if roi and _point_in_roi(cx / w, cy / h, roi):
                    rows[i]["occupied"] = "?" if right else next_label((rows[i]["occupied"] or "").strip())
                    break

        shown = base.copy()
        overlay = base.copy()
        for i in idxs:
            roi = rois.get(rows[i]["space_id"])
            if not roi:
                continue
            value = (rows[i]["occupied"] or "").strip()
            if "polygon" in roi:
                pts = np.array([[p["x"] * w, p["y"] * h] for p in roi["polygon"]], np.int32)
            else:
                x, y, rw, rh = roi["x"] * w, roi["y"] * h, roi["w"] * w, roi["h"] * h
                pts = np.array([[x, y], [x + rw, y], [x + rw, y + rh], [x, y + rh]], np.int32)
            cv2.fillPoly(overlay, [pts], colors.get(value, colors[""]))
            cv2.polylines(shown, [pts], True, colors.get(value, colors[""]), 2)
            cx, cy = pts.mean(axis=0).astype(int)
            text = roi.get("label") or rows[i]["space_id"]
            cv2.putText(shown, f"{text}:{value or '-'}", (int(cx) - 20, int(cy)), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 2)
        shown = cv2.addWeighted(overlay, 0.25, shown, 0.75, 0)
        done = sum(1 for f in frames if not pending(f))
        cv2.putText(shown, f"{position + 1}/{len(frames)} | {video} @ {second}s | completos {done}/{len(frames)}",
                    (10, 24), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        cv2.imshow(window, shown)

        key = cv2.waitKey(30) & 0xFF
        if key == 255:
            if cv2.getWindowProperty(window, cv2.WND_PROP_VISIBLE) < 1:
                break
            continue
        if key in (ord("q"), 27):
            break
        if key in (ord("l"), ord("o")):
            fill = "0" if key == ord("l") else "1"
            for i in idxs:
                if (rows[i]["occupied"] or "").strip() == "":
                    rows[i]["occupied"] = fill
        elif key == ord("c") and position > 0:
            previous = {rows[i]["space_id"]: rows[i]["occupied"] for i in frames[position - 1][3]}
            for i in idxs:
                if rows[i]["space_id"] in previous:
                    rows[i]["occupied"] = previous[rows[i]["space_id"]]
        elif key in (ord("n"), ord(" "), 83):
            write_labels(labels_path, rows)
            position = min(len(frames) - 1, position + 1)
        elif key in (ord("p"), 81):
            write_labels(labels_path, rows)
            position = max(0, position - 1)
        elif key == ord("f"):
            write_labels(labels_path, rows)
            position = next((k for k in range(position + 1, len(frames)) if pending(frames[k])),
                            next((k for k, f in enumerate(frames) if pending(f)), position))
    write_labels(labels_path, rows)
    cv2.destroyAllWindows()
    print(f"Guardado en {labels_path}")
    return 0


def cmd_revisar(args) -> int:
    rows = read_labels(Path(args.dataset) / "etiquetas.csv")
    if not rows:
        print("No hay etiquetas.csv todavía.", file=sys.stderr)
        return 2
    report = summarize(rows)
    print(f"Fotogramas: {report['frames_completos']} completos de {report['frames_total']}")
    for video, n in report["videos"].items():
        print(f"  {video}: {n}")
    print(f"Celdas: {report['etiquetas']}")
    for condicion, counts in report["por_condicion"].items():
        print(f"  {condicion}: {counts}")
    for warning in report["avisos"]:
        print(f"AVISO: {warning}")
    if not report["avisos"]:
        print("Listo para medir: python evaluate.py --dataset " + args.dataset)
    return 0


def parse_args(argv=None):
    parser = argparse.ArgumentParser(description="Conjunto etiquetado de cajones (libre/ocupado).")
    sub = parser.add_subparsers(dest="cmd", required=True)

    p = sub.add_parser("cajones", help="Guardar los cajones de un carril (Firestore) en JSON")
    p.add_argument("--lane-id", required=True)
    p.add_argument("--salida", required=True)
    p.add_argument("--credentials", default=str(Path(__file__).resolve().parent / "serviceAccountKey.json"))

    p = sub.add_parser("extraer", help="Sacar fotogramas de los videos de videos.csv")
    p.add_argument("--dataset", default="dataset")
    p.add_argument("--total", type=int, default=300, help=f"Fotogramas en total ({MIN_FRAMES}–{MAX_FRAMES} recomendado)")
    p.add_argument("--separacion", type=float, default=2.0, help="Segundos mínimos entre fotogramas del mismo video")

    p = sub.add_parser("etiquetar", help="Ventana para marcar cada cajón")
    p.add_argument("--dataset", default="dataset")

    p = sub.add_parser("revisar", help="Contar lo etiquetado y avisar de problemas")
    p.add_argument("--dataset", default="dataset")
    return parser.parse_args(argv)


def main(argv=None) -> int:
    args = parse_args(argv)
    return {"cajones": cmd_cajones, "extraer": cmd_extraer, "etiquetar": cmd_etiquetar, "revisar": cmd_revisar}[args.cmd](args)


if __name__ == "__main__":
    sys.exit(main())
