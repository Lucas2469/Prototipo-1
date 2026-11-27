"""
Mosaico y mapeo a partir de un video de CÁMARA EN MOVIMIENTO (dron, recorrido a pie).

Une fotogramas muestreados en un solo plano (SIFT + RANSAC, transformación de
similitud encadenada), detecta los vehículos en cada fotograma, los fusiona en el
plano y propone los cajones con automap.py. Sirve para MAPEAR un lote; no para
medir ocupación en vivo (la cámara se mueve).

    python mosaic_map.py --source parking_test.mp4 --out lote --model yolo11x

Salidas: mosaic.jpg, mosaic_overlay.jpg, maqueta.json (cajones, autos y rayas en
píxeles del mosaico) y mapping.json (status "proposed"; coordinateSystem
"mosaic-pixels-normalized": NO se puede subir con push_mapping.py porque no
corresponde a la imagen de ninguna cámara).
"""

from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import cv2
import numpy as np

import automap as A
from pipeline import VisionPipeline, process_still


def sample_frames(path: str, step: int, width: int = 1280):
    cap = cv2.VideoCapture(path)
    if not cap.isOpened():
        raise SystemExit(f"No se pudo abrir el video: {path}")
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
    frames, idx = [], []
    i = 0
    while True:
        cap.set(cv2.CAP_PROP_POS_FRAMES, i)
        ok, f = cap.read()
        if not ok:
            break
        h, w = f.shape[:2]
        frames.append(cv2.resize(f, (width, int(h * width / w))))
        idx.append(i)
        i += step
        if total and i >= total:
            break
    cap.release()
    return idx, frames


def chain_transforms(frames):
    """Matriz 3×3 de cada fotograma → coordenadas del fotograma 0. Devuelve (M, calidad)."""
    sift = cv2.SIFT_create(4000)
    feats = [sift.detectAndCompute(cv2.cvtColor(f, cv2.COLOR_BGR2GRAY), None) for f in frames]
    bf = cv2.BFMatcher()
    M, inliers = [np.eye(3)], []
    for k in range(1, len(frames)):
        (k1, d1), (k2, d2) = feats[k], feats[k - 1]
        if d1 is None or d2 is None or len(k1) < 20 or len(k2) < 20:
            raise SystemExit(f"Fotograma {k}: muy pocos rasgos para alinear (imagen lisa o borrosa).")
        good = [a for a, b in bf.knnMatch(d1, d2, k=2) if a.distance < 0.7 * b.distance]
        if len(good) < 12:
            raise SystemExit(f"Fotograma {k}: solo {len(good)} coincidencias; los fotogramas están demasiado separados (use --step menor).")
        p1 = np.float32([k1[a.queryIdx].pt for a in good])
        p2 = np.float32([k2[a.trainIdx].pt for a in good])
        A_, inl = cv2.estimateAffinePartial2D(p1, p2, method=cv2.RANSAC, ransacReprojThreshold=3.0)
        if A_ is None or int(inl.sum()) < 10:
            raise SystemExit(f"Fotograma {k}: no se pudo estimar el movimiento de la cámara.")
        inliers.append(int(inl.sum()))
        M.append(M[-1] @ np.vstack([A_, [0, 0, 1]]))
    return M, inliers


def build_mosaic(frames, M):
    h, w = frames[0].shape[:2]
    corners = np.vstack([cv2.perspectiveTransform(np.float32([[0, 0], [w, 0], [w, h], [0, h]]).reshape(-1, 1, 2), T).reshape(-1, 2) for T in M])
    x0, y0 = np.floor(corners.min(0))
    x1, y1 = np.ceil(corners.max(0))
    S = np.array([[1, 0, -x0], [0, 1, -y0], [0, 0, 1]], float)
    W, H = int(x1 - x0), int(y1 - y0)
    if W * H > 60_000_000:
        raise SystemExit("El mosaico resultante es enorme: la alineación derivó. Pruebe otro --step.")
    best = np.full((H, W), -1, np.float32)
    mos = np.zeros((H, W, 3), np.uint8)
    yy, xx = np.mgrid[0:h, 0:w]
    wt = ((1 - np.abs(xx - w / 2) / (w / 2)) * (1 - np.abs(yy - h / 2) / (h / 2))).astype(np.float32) + 1e-3
    for im, T in zip(frames, M):
        Tm = S @ T
        wp = cv2.warpPerspective(wt, Tm, (W, H))
        img = cv2.warpPerspective(im, Tm, (W, H))
        valid = cv2.warpPerspective(np.ones((h, w), np.float32), Tm, (W, H)) > 0.99
        take = (wp > best) & valid           # cada píxel viene del fotograma donde queda más centrado
        mos[take] = img[take]
        best[take] = wp[take]
    return mos, [S @ T for T in M]


def merge_vehicles(frames, M, detector, min_hits=2):
    def iou(a, b):
        ix = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])); iy = max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
        i = ix * iy
        return i / (a[2] * a[3] + b[2] * b[3] - i + 1e-9)

    def cont(a, b):
        ix = max(0, min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])); iy = max(0, min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1]))
        return ix * iy / (min(a[2] * a[3], b[2] * b[3]) + 1e-9)

    h, w = frames[0].shape[:2]
    clusters = []
    per_frame = []
    for im, T in zip(frames, M):
        found = detector(im)
        per_frame.append(len(found))
        for d in found:
            b = d["box"]
            pts = np.float32([[b["x"] * w, b["y"] * h], [(b["x"] + b["w"]) * w, b["y"] * h],
                              [(b["x"] + b["w"]) * w, (b["y"] + b["h"]) * h], [b["x"] * w, (b["y"] + b["h"]) * h]]).reshape(-1, 1, 2)
            q = cv2.perspectiveTransform(pts, T).reshape(-1, 2)
            box = [float(q[:, 0].min()), float(q[:, 1].min()), float(np.ptp(q[:, 0])), float(np.ptp(q[:, 1]))]
            edge = b["x"] < 0.01 or b["y"] < 0.01 or b["x"] + b["w"] > 0.99 or b["y"] + b["h"] > 0.99
            if edge and any(cont(k["box"], box) > 0.5 for k in clusters if not k["partial"]):
                continue            # auto cortado por el borde y ya visto completo en otro fotograma
            hit = next((k for k in clusters if iou(k["box"], box) > 0.3 or cont(k["box"], box) > (0.5 if edge else 0.7)), None)
            if hit:
                n = hit["n"]
                hit["box"] = [(hit["box"][j] * n + box[j]) / (n + 1) for j in range(4)]
                hit["n"] = n + 1
                hit["conf"] = max(hit["conf"], d["confidence"])
                hit["partial"] = hit["partial"] and edge
            else:
                clusters.append({"box": box, "n": 1, "conf": d["confidence"], "partial": edge})
    print("Detecciones por fotograma:", per_frame)
    return [k for k in clusters if k["n"] >= min_hits or k["conf"] >= 0.5]


def main(argv=None):
    ap = argparse.ArgumentParser(description="Mosaico + mapeo desde un video con cámara en movimiento")
    ap.add_argument("--source", required=True)
    ap.add_argument("--out", default="lote")
    ap.add_argument("--model", default="yolo26x")
    ap.add_argument("--imgsz", type=int, default=960)
    ap.add_argument("--conf", type=float, default=0.15, help="bajo a propósito: un vehículo solo cuenta si se repite en 2+ fotogramas o tiene confianza ≥ 0.5")
    ap.add_argument("--step", type=int, default=6, help="cada cuántos fotogramas de video se usa uno")
    ap.add_argument("--count", type=int)
    args = ap.parse_args(argv)
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)

    from vision_core import YoloDetector  # noqa: PLC0415

    idx, frames = sample_frames(args.source, args.step)
    if len(frames) < 2:
        raise SystemExit("El video tiene muy pocos fotogramas para armar un mosaico.")
    print(f"{len(frames)} fotogramas muestreados. Alineando…")
    M, inliers = chain_transforms(frames)
    mosaic, M = build_mosaic(frames, M)
    H, W = mosaic.shape[:2]
    print(f"Mosaico {W}×{H}. Detectando vehículos con {args.model} (modo aéreo)…")
    det = YoloDetector(args.model, conf=args.conf, imgsz=args.imgsz, aerial=True)
    cars = merge_vehicles(frames, M, det)
    print(f"{len(cars)} vehículos distintos.")

    veh = [tuple(k["box"]) for k in cars]
    res = A.auto_map(mosaic, veh, args.count)
    spaces = [{"id": f"E{i + 1}", "polygon": [{"x": x / W, "y": y / H} for x, y in p.polygon]} for i, p in enumerate(res.proposals)]
    dets = [{"box": {"x": k["box"][0] / W, "y": k["box"][1] / H, "w": k["box"][2] / W, "h": k["box"][3] / H}, "confidence": k["conf"]} for k in cars]
    pl = VisionPipeline(lambda _im: dets, spaces, (W, H), check_quality=False, check_motion=False)
    st = process_still(pl, mosaic)

    seg, _ = A.detect_paint_segments(mosaic, veh, A.MapConfig())
    th = A.dominant_angle(seg)
    lines = []
    for x1, y1, x2, y2 in seg if th is not None else []:
        a = math.atan2(y2 - y1, x2 - x1) % math.pi
        if min(abs(a - th), math.pi - abs(a - th)) > math.radians(8) or math.hypot(x2 - x1, y2 - y1) < 55:
            continue
        mx, my = int((x1 + x2) / 2), int((y1 + y2) / 2)
        patch = cv2.cvtColor(mosaic[max(0, my - 12):my + 12, max(0, mx - 12):mx + 12], cv2.COLOR_BGR2HSV)
        if patch[..., 1].mean() <= 70:
            lines.append([round(x1), round(y1), round(x2), round(y2)])

    maqueta = {
        "w": W, "h": H, "angle": None if th is None else round(math.degrees(th), 1),
        "stalls": [{"id": s["id"], "poly": [[round(x), round(y)] for x, y in p.polygon], "source": p.source, "conf": round(p.confidence, 2),
                    "state": st.statuses[s["id"]].state, "reason": st.statuses[s["id"]].reason, "sconf": st.statuses[s["id"]].confidence}
                   for s, p in zip(spaces, res.proposals)],
        "cars": [{"box": [round(v) for v in k["box"]], "conf": round(k["conf"], 2), "frames": k["n"], "partial": bool(k["partial"])} for k in cars],
        "lines": lines, "summary": st.summary,
    }
    (out / "maqueta.json").write_text(json.dumps(maqueta), encoding="utf-8")
    mp = res.to_dict(W, H)
    mp["coordinateSystem"] = "mosaic-pixels-normalized"
    mp["warnings"] = mp.get("warnings", []) + ["Coordenadas del MOSAICO, no de una cámara: no usar con push_mapping.py."]
    (out / "mapping.json").write_text(json.dumps(mp, ensure_ascii=False, indent=2), encoding="utf-8")
    cv2.imwrite(str(out / "mosaic.jpg"), mosaic)
    cv2.imwrite(str(out / "mosaic_overlay.jpg"), A.draw_proposals(mosaic, res))
    print(f"Listo en {out}: {st.summary}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
