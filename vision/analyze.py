"""
Analiza una IMAGEN, un VIDEO o una CÁMARA en vivo con la misma tubería que usa
detect.py, sin tocar Firebase. Sirve para mapear espacios, probar configuraciones
y medir antes de poner nada en producción.

Ejemplos (desde la carpeta vision):

    # Foto: propone los cajones por las rayas pintadas y los vehículos, y marca ocupación
    python analyze.py --source foto.jpg --auto-map --out resultado

    # Video grabado (2 fotogramas/s), con los cajones ya guardados en un JSON
    python analyze.py --source parking.mp4 --spaces espacios.json --sample-fps 2 --out resultado

    # Cámara IP en vivo durante 60 s (rtsp://... o http://...)
    python analyze.py --source "rtsp://192.168.1.64/Streaming/Channels/101" --auto-map --max-seconds 60 --out resultado

Salidas en --out: annotated.jpg|mp4, result.json, mapping.json (propuesta, status
"proposed"). Las coordenadas son del plano de la imagen; NO son GPS.
"""

from __future__ import annotations

import argparse
import json
import statistics
import sys
import time
from pathlib import Path

import cv2

from automap import auto_map, draw_proposals
from camera_motion import CameraMotion
from occupancy_engine import FREE, OCCUPIED, UNKNOWN, EngineConfig
from pipeline import VisionPipeline, draw_result, process_still
from sources import SingleInstance, SourceError, open_source, kind_of


def parse_args(argv=None):
    p = argparse.ArgumentParser(description="Analiza imagen, video o cámara con la tubería compartida")
    p.add_argument("--source", required=True, help="imagen, video o URL rtsp/http de una cámara IP")
    p.add_argument("--spaces", help="JSON con los cajones: [{'id','polygon':[{x,y}…]} | {'id','roi':{x,y,w,h}}] (coordenadas 0–1)")
    p.add_argument("--auto-map", action="store_true", help="proponer los cajones automáticamente")
    p.add_argument("--count", type=int, help="cantidad de espacios que tiene el carril (ayuda al mapeo)")
    p.add_argument("--model", default="yolo26n")
    p.add_argument("--aerial", action="store_true", help="vista cenital (dron/techo): acepta las etiquetas que YOLO da a los autos vistos desde arriba")
    p.add_argument("--imgsz", type=int, default=960)
    p.add_argument("--conf", type=float, default=0.25)
    p.add_argument("--tiles", type=int, default=1, help="1 = imagen completa; 2–3 = mosaicos para vehículos pequeños")
    p.add_argument("--tracker", default="iou", choices=["iou", "bytetrack", "botsort"])
    p.add_argument("--sample-fps", type=float, default=2.0, help="fotogramas por segundo de video a procesar")
    p.add_argument("--max-seconds", type=float, default=60.0, help="duración máxima en cámara en vivo")
    p.add_argument("--map-frames", type=int, default=6, help="fotogramas que se revisan para mapear un video/cámara")
    p.add_argument("--out", default="resultado")
    p.add_argument("--no-annotate", action="store_true")
    return p.parse_args(argv)


def load_spaces(path: str) -> list[dict]:
    try:
        data = json.loads(Path(path).read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError) as error:
        raise SourceError(f"No se pudo leer --spaces: {error}") from error
    spaces = data.get("spaces", data) if isinstance(data, dict) else data
    out = []
    for i, s in enumerate(spaces):
        if not isinstance(s, dict) or not ("polygon" in s or "roi" in s):
            raise SourceError(f"El espacio #{i + 1} no tiene 'polygon' ni 'roi'.")
        out.append({"id": str(s.get("id", f"E{i + 1}")), **{k: s[k] for k in ("polygon", "roi") if k in s}})
    return out


def stable_vehicles_px(samples: list[list[dict]], width: int, height: int, min_share: float = 0.4):
    """Vehículos que están en el mismo sitio en una parte suficiente de los fotogramas."""
    from vision_core import _iou  # noqa: PLC0415

    usable = [s for s in samples if s]
    if not usable:
        return []
    clusters: list[dict] = []
    for dets in usable:
        for d in dets:
            hit = next((c for c in clusters if _iou(c["box"], d["box"]) >= 0.5), None)
            if hit:
                hit["hits"] += 1
            else:
                clusters.append({"box": d["box"], "hits": 1})
    need = max(1, int(len(usable) * min_share + 0.999))
    keep = [c for c in clusters if c["hits"] >= need] or max(usable, key=len) and [{"box": d["box"]} for d in max(usable, key=len)]
    return [(c["box"]["x"] * width, c["box"]["y"] * height, c["box"]["w"] * width, c["box"]["h"] * height) for c in keep]


def space_dicts_from_map(result, width: int, height: int) -> list[dict]:
    return [{"id": f"E{i + 1}", "polygon": [{"x": x / width, "y": y / height} for x, y in p.polygon]} for i, p in enumerate(result.proposals)]


def main(argv=None) -> int:
    args = parse_args(argv)
    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)

    try:
        kind = kind_of(args.source)
        source = open_source(args.source, sample_fps=args.sample_fps)
        lock = None
        if kind == "live":
            lock = SingleInstance(f"live-{args.source}")
            if not lock.acquire():
                print("Ya hay un proceso usando esta cámara. Ciérrelo antes de iniciar otro.", file=sys.stderr)
                return 2
            source.check()
    except SourceError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2

    try:
        from vision_core import YoloDetector  # noqa: PLC0415

        detector = YoloDetector(args.model, conf=args.conf, imgsz=args.imgsz, tiles=args.tiles, tracker=args.tracker, aerial=args.aerial)
    except Exception as error:  # noqa: BLE001
        print(f"ERROR al cargar el modelo '{args.model}': {error}", file=sys.stderr)
        return 3

    started = time.perf_counter()
    info = source.info()
    frames_iter = source.frames()
    warnings: list[str] = []
    mapping = None

    # ---------------- muestreo inicial: solo para mapear o fijar el tamaño ----------------
    first = next(frames_iter, None)
    if first is None or first.image is None:
        print("ERROR: la fuente no entregó ningún fotograma legible.", file=sys.stderr)
        return 2
    height, width = first.image.shape[:2]
    buffered = [first]
    spaces: list[dict] = load_spaces(args.spaces) if args.spaces else []

    if not spaces:
        if not args.auto_map:
            print("ERROR: indique --spaces o --auto-map.", file=sys.stderr)
            return 2
        samples, probe = [], CameraMotion()
        moved = False
        pool = [first]
        while len(pool) < args.map_frames:
            nxt = next(frames_iter, None)
            if nxt is None:
                break
            pool.append(nxt)
        buffered = list(pool)
        for fr in pool:
            if fr.image is None:
                continue
            moved = probe.update(fr.image) or moved
            samples.append(detector(fr.image))
        if moved:
            warnings.append("La cámara se movió durante el muestreo: la propuesta de espacios es parcial; revise y complete a mano.")
        vehicles = stable_vehicles_px(samples, width, height) if kind != "image" else [
            (d["box"]["x"] * width, d["box"]["y"] * height, d["box"]["w"] * width, d["box"]["h"] * height) for d in (samples[0] if samples else [])
        ]
        mapping = auto_map(first.image, vehicles, args.count)
        warnings += mapping.warnings
        spaces = space_dicts_from_map(mapping, width, height)
        (out_dir / "mapping.json").write_text(json.dumps(mapping.to_dict(width, height), ensure_ascii=False, indent=2), encoding="utf-8")
        cv2.imwrite(str(out_dir / "mapping.jpg"), draw_proposals(first.image, mapping))
        print(f"Mapeo propuesto ({mapping.method}): {len(spaces)} espacios, {mapping.stats.get('needsReview', 0)} por revisar.")
        if not spaces:
            print("No se pudo proponer ningún espacio; no hay nada que medir.", file=sys.stderr)
            return 4

    pipeline = VisionPipeline(detector, spaces, (width, height), use_external_ids=detector.uses_model_tracking,
                              check_motion=(kind != "image"))

    # ---------------- procesamiento ----------------
    writer = None
    changes: dict[str, int] = {}
    last_state: dict[str, str] = {}
    latencies: list[float] = []
    last_result = None
    last_image = None
    n = 0
    cpu_ram = _resources()

    def consume(frame):
        nonlocal writer, last_result, last_image, n
        if kind == "image":
            res = process_still(pipeline, frame.image)
        else:
            res = pipeline.process(frame.image, now=frame.t if kind == "video" else None)
        n += 1
        if res.latency_ms:
            latencies.append(res.latency_ms)
        for sid, st in res.statuses.items():
            if sid in last_state and last_state[sid] != st.state:
                changes[sid] = changes.get(sid, 0) + 1
            last_state[sid] = st.state
        last_result, last_image = res, frame.image
        if frame.image is not None and not args.no_annotate and kind != "image":
            vis = draw_result(frame.image, pipeline, res)
            if writer is None:
                fps = max(1.0, args.sample_fps if kind == "video" else 5.0)
                writer = cv2.VideoWriter(str(out_dir / "annotated.mp4"), cv2.VideoWriter_fourcc(*"mp4v"), fps, (width, height))
            writer.write(vis)
        if kind == "video" and n % 10 == 0:
            print(f"  progreso {source.progress(frame) * 100:5.1f}%  libres {res.summary.get(FREE, 0)}  ocupados {res.summary.get(OCCUPIED, 0)}  indet. {res.summary.get(UNKNOWN, 0)}", flush=True)

    try:
        for frame in buffered:
            consume(frame)
        t_end = time.time() + args.max_seconds
        for frame in frames_iter:
            consume(frame)
            if kind == "live" and time.time() > t_end:
                break
    except KeyboardInterrupt:
        warnings.append("Interrumpido por el usuario.")
    finally:
        source.close()
        if writer is not None:
            writer.release()
        if lock:
            lock.release()

    if last_result is None:
        print("No se procesó ningún fotograma.", file=sys.stderr)
        return 4

    labels = {s["id"]: s["id"] for s in spaces}
    if last_image is not None and not args.no_annotate:
        cv2.imwrite(str(out_dir / "annotated.jpg"), draw_result(last_image, pipeline, last_result, labels))

    elapsed = time.perf_counter() - started
    final = {
        sid: {"state": st.state, "confidence": st.confidence, "reason": st.reason}
        for sid, st in last_result.statuses.items()
    }
    report = {
        "source": info,
        "config": {"model": args.model, "imgsz": args.imgsz, "conf": args.conf, "tiles": args.tiles, "tracker": args.tracker},
        "mappingStatus": "proposed" if mapping else "provided",
        "spaces": final,
        "summary": last_result.summary,
        "stats": {
            "framesProcessed": pipeline.frames,
            "framesDiscarded": pipeline.discarded,
            "cameraMovedFrames": pipeline.moved_frames,
            "meanInferenceMs": round(statistics.mean(latencies), 1) if latencies else None,
            "p95InferenceMs": round(sorted(latencies)[int(len(latencies) * 0.95) - 1], 1) if len(latencies) >= 20 else None,
            "fps": round(pipeline.frames / elapsed, 2) if elapsed > 0 else None,
            "stateChanges": sum(changes.values()),
            "stateChangesPerSpace": changes,
            **cpu_ram(),
        },
        "warnings": warnings,
    }
    (out_dir / "result.json").write_text(json.dumps(report, ensure_ascii=False, indent=2), encoding="utf-8")
    s = last_result.summary
    print(f"\nListo: libres {s.get(FREE, 0)} · ocupados {s.get(OCCUPIED, 0)} · indeterminados {s.get(UNKNOWN, 0)} (de {s.get('total', 0)})")
    print(f"Detalle en {out_dir / 'result.json'}")
    for w in warnings:
        print(f"AVISO: {w}")
    return 0


def _resources():
    try:
        import psutil  # noqa: PLC0415

        proc = psutil.Process()
        proc.cpu_percent(None)
        return lambda: {"cpuPercent": proc.cpu_percent(None), "ramMB": round(proc.memory_info().rss / 1e6, 1)}
    except Exception:  # noqa: BLE001
        return lambda: {}


if __name__ == "__main__":
    sys.exit(main())
