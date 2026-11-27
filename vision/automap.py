"""
Mapeo automático de cajones a partir de UNA imagen (foto, fotograma de video o cámara).

Dos fuentes, combinadas:
  1. LÍNEAS PINTADAS (OpenCV): se buscan las rayas blancas/amarillas que separan
     los cajones, se toma la orientación dominante, se agrupan las rayas paralelas
     y entre cada par consecutivo se propone un cajón (polígono de 4 puntos).
  2. VEHÍCULOS detectados: si no hay rayas legibles, los autos alineados en filas
     dan la dirección y el paso; se deducen los cajones vacíos entre ellos.

Todo se calcula en píxeles. Cada propuesta lleva `confidence`, `source`
(lines | vehicles | extrapolated) y `needsReview`. NADA se confirma solo: el
resultado es una propuesta ("proposed") que el administrador revisa y edita.
Las coordenadas son del plano de la imagen, no GPS.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

import cv2
import numpy as np

from geometry import convex_intersection_area, polygon_area


@dataclass
class MapConfig:
    min_segment_frac: float = 0.05    # largo mínimo de raya respecto al lado menor de la imagen
    angle_tol_deg: float = 12.0       # tolerancia respecto a la orientación dominante
    offset_merge_frac: float = 0.35   # rayas a menos de esta fracción del paso son la misma
    pitch_min_frac: float = 0.04      # paso mínimo / diagonal de la imagen
    pitch_max_frac: float = 0.25
    vehicle_mask_pad: float = 0.1     # margen al tapar vehículos antes de buscar rayas
    min_confidence: float = 0.25
    min_asphalt: float = 0.55         # fracción mínima de píxeles tipo asfalto en un cajón por rayas (vacío)
    min_line_frac: float = 0.10       # una raya cuenta si mide al menos esto del lado menor
    depth_ratio: float = 1.8          # profundidad mínima del cajón / ancho (los cajones son ~2× más largos)


@dataclass
class Proposal:
    polygon: list[tuple[float, float]]
    confidence: float
    source: str
    row: int = 0
    needs_review: bool = True

    def to_dict(self, width: int, height: int) -> dict:
        return {
            "polygon": [{"x": round(x / width, 5), "y": round(y / height, 5)} for x, y in self.polygon],
            "confidence": round(self.confidence, 3),
            "source": self.source,
            "row": self.row,
            "needsReview": self.needs_review,
        }


@dataclass
class MapResult:
    proposals: list[Proposal]
    method: str                    # lines | vehicles | lines+vehicles | none
    angle_deg: float | None
    pitch_px: float | None
    stats: dict = field(default_factory=dict)
    warnings: list[str] = field(default_factory=list)

    def to_dict(self, width: int, height: int) -> dict:
        return {
            "status": "proposed",          # nunca 'confirmed' desde el algoritmo
            "method": self.method,
            "imageSize": {"width": width, "height": height},
            "coordinateSystem": "image-pixels-normalized",
            "angleDeg": None if self.angle_deg is None else round(self.angle_deg, 2),
            "pitchPx": None if self.pitch_px is None else round(self.pitch_px, 1),
            "spaces": [p.to_dict(width, height) for p in self.proposals],
            "stats": self.stats,
            "warnings": self.warnings,
        }


# --------------------------------------------------------------------------- #
# Utilidades
# --------------------------------------------------------------------------- #

def _to_xy(t: float, d: float, theta: float) -> tuple[float, float]:
    c, s = math.cos(theta), math.sin(theta)
    return (t * c - d * s, t * s + d * c)


def _from_xy(x: float, y: float, theta: float) -> tuple[float, float]:
    c, s = math.cos(theta), math.sin(theta)
    return (x * c + y * s, -x * s + y * c)


def _quad(t0: float, t1: float, d0: float, d1: float, theta: float) -> list[tuple[float, float]]:
    return [_to_xy(t0, d0, theta), _to_xy(t1, d0, theta), _to_xy(t1, d1, theta), _to_xy(t0, d1, theta)]


def _inside(poly, w, h, slack=0.02) -> bool:
    cx = sum(p[0] for p in poly) / len(poly)
    cy = sum(p[1] for p in poly) / len(poly)
    return -slack * w <= cx <= (1 + slack) * w and -slack * h <= cy <= (1 + slack) * h


def _reading_order(props: list[Proposal]) -> list[Proposal]:
    rows: dict[int, list[Proposal]] = {}
    for p in props:
        rows.setdefault(p.row, []).append(p)

    def cy(p: Proposal) -> float:
        return sum(q[1] for q in p.polygon) / len(p.polygon)

    def cx(p: Proposal) -> float:
        return sum(q[0] for q in p.polygon) / len(p.polygon)

    ordered_rows = sorted(rows.values(), key=lambda r: sum(cy(p) for p in r) / len(r))
    out: list[Proposal] = []
    for i, r in enumerate(ordered_rows):
        for p in sorted(r, key=cx):
            p.row = i
            out.append(p)
    return out


# --------------------------------------------------------------------------- #
# 1) Rayas pintadas
# --------------------------------------------------------------------------- #

def detect_paint_segments(image: np.ndarray, vehicles_px: list[tuple[float, float, float, float]], cfg: MapConfig):
    """Segmentos de rayas claras. `vehicles_px` = cajas (x, y, w, h) a tapar."""
    gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    h, w = gray.shape
    clahe = cv2.createCLAHE(clipLimit=2.5, tileGridSize=(8, 8))
    eq = clahe.apply(gray)
    # Top-hat: resalta trazos claros y finos sobre fondo más oscuro (pintura sobre asfalto)
    k = max(5, int(min(h, w) * 0.025) | 1)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (k, k))
    tophat = cv2.morphologyEx(eq, cv2.MORPH_TOPHAT, kernel)
    thr = max(25, int(np.percentile(tophat, 93)))
    _, mask = cv2.threshold(tophat, thr, 255, cv2.THRESH_BINARY)

    for (x, y, bw, bh) in vehicles_px:
        pad_x, pad_y = bw * cfg.vehicle_mask_pad, bh * cfg.vehicle_mask_pad
        x0, y0 = int(max(0, x - pad_x)), int(max(0, y - pad_y))
        x1, y1 = int(min(w, x + bw + pad_x)), int(min(h, y + bh + pad_y))
        mask[y0:y1, x0:x1] = 0

    mask = cv2.morphologyEx(mask, cv2.MORPH_OPEN, np.ones((2, 2), np.uint8))
    edges = cv2.Canny(mask, 50, 150)
    min_len = max(12, int(min(h, w) * cfg.min_segment_frac))
    lines = cv2.HoughLinesP(edges, 1, np.pi / 180, threshold=max(15, min_len // 2),
                            minLineLength=min_len, maxLineGap=max(4, min_len // 3))
    if lines is None:
        return [], mask
    return [tuple(map(float, l)) for l in np.asarray(lines).reshape(-1, 4)], mask


def dominant_angle(segments) -> float | None:
    """Orientación dominante (rad, 0..π) ponderada por largo."""
    if not segments:
        return None
    angles = np.array([math.atan2(y2 - y1, x2 - x1) % math.pi for x1, y1, x2, y2 in segments])
    lens = np.array([math.hypot(x2 - x1, y2 - y1) for x1, y1, x2, y2 in segments])
    hist, edges = np.histogram(angles, bins=36, range=(0, math.pi), weights=lens)
    hist = np.convolve(np.r_[hist[-1], hist, hist[0]], np.ones(3) / 3, mode="valid")
    peak = int(np.argmax(hist))
    centre = (edges[peak] + edges[peak + 1]) / 2
    near = [(a, l) for a, l in zip(angles, lens) if min(abs(a - centre), math.pi - abs(a - centre)) < math.radians(10)]
    if not near:
        return centre
    # media circular (periodo π)
    s = sum(l * math.sin(2 * a) for a, l in near)
    c = sum(l * math.cos(2 * a) for a, l in near)
    return (math.atan2(s, c) / 2) % math.pi


def _group_lines(segments, theta: float, tol_deg: float):
    """Segmentos paralelos a theta → rayas (offset d, extensión t0..t1, largo total)."""
    items = []
    for x1, y1, x2, y2 in segments:
        a = math.atan2(y2 - y1, x2 - x1) % math.pi
        diff = min(abs(a - theta), math.pi - abs(a - theta))
        if diff > math.radians(tol_deg):
            continue
        t1, d1 = _from_xy(x1, y1, theta)
        t2, d2 = _from_xy(x2, y2, theta)
        items.append({"d": (d1 + d2) / 2, "t0": min(t1, t2), "t1": max(t1, t2), "len": abs(t2 - t1)})
    return items


def _estimate_pitch(offsets: list[float], min_p: float, max_p: float) -> float | None:
    """Paso típico entre rayas: el primer grupo dominante de separaciones."""
    if len(offsets) < 2:
        return None
    offs = sorted(offsets)
    gaps = [b - a for a, b in zip(offs, offs[1:]) if b - a >= min_p]
    gaps = [g for g in gaps if g <= max_p * 3]
    if not gaps:
        return None
    gaps.sort()
    # Se busca el grupo más poblado entre los pasos pequeños (un hueco doble no es el paso)
    best, best_n = gaps[0], 0
    for g in gaps:
        n = sum(1 for x in gaps if abs(x - g) <= 0.18 * g)
        if n > best_n or (n == best_n and g < best):
            best, best_n = g, n
    cluster = [x for x in gaps if abs(x - best) <= 0.18 * best]
    return float(np.median(cluster))


def spaces_from_lines(segments, image_size, cfg: MapConfig, pitch_hint: float | None = None):
    w, h = image_size
    theta = dominant_angle(segments)
    if theta is None:
        return [], None, None
    diag = math.hypot(w, h)
    items = _group_lines(segments, theta, cfg.angle_tol_deg)
    if len(items) < 3:
        return [], theta, None

    # Une segmentos con casi el mismo offset (misma raya partida o repetida)
    min_p, max_p = cfg.pitch_min_frac * diag, cfg.pitch_max_frac * diag
    tol = max(2.0, min_p * 0.5)
    items.sort(key=lambda i: i["d"])
    clusters: list[list[dict]] = []
    for it in items:
        if clusters and abs(it["d"] - clusters[-1][0]["d"]) <= tol:
            clusters[-1].append(it)
        else:
            clusters.append([it])
    gap_t = max(6.0, min_p * 0.4)
    lines: list[dict] = []
    for cl in clusters:
        cl.sort(key=lambda i: i["t0"])
        cur = None
        for it in cl:
            if cur and it["t0"] <= cur["t1"] + gap_t:
                tot = cur["len"] + it["len"]
                cur["d"] = (cur["d"] * cur["len"] + it["d"] * it["len"]) / tot
                cur["t1"] = max(cur["t1"], it["t1"])
                cur["len"] = tot
            else:
                if cur:
                    lines.append(cur)
                cur = dict(it)
        if cur:
            lines.append(cur)
    # Mismo offset pero separadas a lo largo: dos rayas distintas en filas distintas — ya cubierto arriba
    short = min(w, h)
    long_lines = [l for l in lines if l["len"] >= cfg.min_line_frac * short]
    if len(long_lines) >= 2:
        lines = long_lines
    pitch = pitch_hint or _estimate_pitch([l["d"] for l in lines], min_p, max_p)
    if not pitch:
        return [], theta, None
    lines = [l for l in lines if l["len"] >= pitch * 0.8]
    if len(lines) < 2:
        return [], theta, pitch

    # Filas: cadenas de rayas cuyo rango a lo largo se solapa y cuyo salto es ≈ 1 o 2 pasos
    lines.sort(key=lambda l: l["d"])
    used = [False] * len(lines)
    stalls: list[Proposal] = []
    row_id = 0
    for i in range(len(lines)):
        if used[i]:
            continue
        chain = [i]
        used[i] = True
        j = i
        while True:
            nxt = None
            for k in range(j + 1, len(lines)):
                gap = lines[k]["d"] - lines[j]["d"]
                if gap > pitch * 2.4:
                    break
                overlap = min(lines[j]["t1"], lines[k]["t1"]) - max(lines[j]["t0"], lines[k]["t0"])
                if not used[k] and gap >= pitch * 0.6 and overlap > pitch * 0.4:
                    nxt = k
                    break
            if nxt is None:
                break
            chain.append(nxt)
            used[nxt] = True
            j = nxt
        if len(chain) < 2:
            continue
        # Los cajones se acomodan entre rayas vecinas; la profundidad = rango común de la cadena
        t0 = float(np.median([lines[c]["t0"] for c in chain]))
        t1 = float(np.median([lines[c]["t1"] for c in chain]))
        depth = t1 - t0
        if depth < pitch * 0.8:
            continue
        want = pitch * cfg.depth_ratio
        if depth < want:  # las rayas visibles son cortas: se completa hasta una profundidad típica
            mid = (t0 + t1) / 2
            t0, t1, depth = mid - want / 2, mid + want / 2, want
        for a, b in zip(chain, chain[1:]):
            la, lb = lines[a], lines[b]
            gap = lb["d"] - la["d"]
            n = max(1, round(gap / pitch))
            support = min(1.0, (la["len"] + lb["len"]) / (2 * depth))
            for s in range(n):
                d0 = la["d"] + gap * s / n
                d1 = la["d"] + gap * (s + 1) / n
                poly = _quad(t0, t1, d0, d1, theta)
                if not _inside(poly, w, h):
                    continue
                if n == 1:
                    conf, src = 0.35 + 0.55 * support, "lines"
                else:
                    conf, src = (0.35 + 0.55 * support) * 0.6, "extrapolated"
                stalls.append(Proposal(poly, conf, src, row=row_id))
        row_id += 1
    return stalls, theta, pitch


# --------------------------------------------------------------------------- #
# 2) Vehículos (respaldo)
# --------------------------------------------------------------------------- #

def spaces_from_vehicles(vehicles_px, image_size, theta_hint: float | None = None, pitch_hint: float | None = None):
    """Vehículos → cajones. Los autos se estacionan con su LARGO a lo largo de las rayas, así que:
    t = eje del largo (el de las rayas), d = eje perpendicular, y los cajones de una misma columna se
    apilan a lo largo de d con paso ≈ ancho del auto. Se completan los huecos entre autos."""
    w, h = image_size
    if not vehicles_px:
        return [], None, None
    longs = np.array([max(bw, bh) for _, _, bw, bh in vehicles_px])
    shorts = np.array([min(bw, bh) for _, _, bw, bh in vehicles_px])
    med_long, med_short = float(np.median(longs)), float(np.median(shorts))
    theta = theta_hint
    if theta is None:  # sin rayas: el eje largo de las cajas
        wide = sum(1 for _, _, bw, bh in vehicles_px if bw >= bh)
        theta = 0.0 if wide >= len(vehicles_px) / 2 else math.pi / 2
    centres = np.array([(x + bw / 2, y + bh / 2) for x, y, bw, bh in vehicles_px])
    proj = np.array([_from_xy(cx, cy, theta) for cx, cy in centres])  # (t, d)

    # columnas: autos con t parecido (mismo bloque de cajones)
    order = np.argsort(proj[:, 0])
    cols: list[list[int]] = []
    for idx in order:
        if cols and abs(proj[idx, 0] - np.mean(proj[cols[-1], 0])) <= med_long * 0.6:
            cols[-1].append(int(idx))
        else:
            cols.append([int(idx)])

    pitch = pitch_hint or med_short * 1.12
    depth = med_long
    stalls: list[Proposal] = []
    for cid, col in enumerate(cols):
        ds = sorted(proj[col, 1])
        t_mean = float(np.mean(proj[col, 0]))
        slots = [(ds[0], True)]
        for a, b in zip(ds, ds[1:]):
            n = max(1, round((b - a) / pitch))
            for k in range(1, n):
                slots.append((a + (b - a) * k / n, False))
            slots.append((b, True))
        for d, real in slots:
            poly = _quad(t_mean - depth / 2, t_mean + depth / 2, d - pitch / 2, d + pitch / 2, theta)
            if _inside(poly, w, h):
                stalls.append(Proposal(poly, 0.7 if real else 0.4, "vehicles" if real else "extrapolated", row=cid))
    return stalls, theta, pitch


def _extend_rows(props: list[Proposal], count: int, image_size) -> list[Proposal]:
    """Si faltan cajones respecto al conteo declarado, prolonga las filas más largas."""
    w, h = image_size
    rows: dict[int, list[Proposal]] = {}
    for p in props:
        rows.setdefault(p.row, []).append(p)
    guard = count * 4
    while len(props) < count and guard > 0 and rows:
        guard -= 1
        grew = False
        for rid in sorted(rows, key=lambda r: -len(rows[r])):
            if len(props) >= count:
                break
            members = sorted(rows[rid], key=lambda p: sum(q[0] for q in p.polygon))
            if len(members) < 2:
                continue
            a, b = members[-2], members[-1]
            cand = []
            for src, nxt, sign in ((a, b, 1), (b, a, -1)):
                pass
            ca = np.mean(a.polygon, axis=0)
            cb = np.mean(b.polygon, axis=0)
            step = cb - ca
            end = members[-1] if True else None
            options = [
                ([(x + step[0], y + step[1]) for x, y in b.polygon]),
                ([(x - step[0], y - step[1]) for x, y in a.polygon]),
            ]
            # prefiere el lado con más sitio libre
            if np.mean(b.polygon, axis=0)[0] > w / 2:
                options.reverse()
            for poly in options:
                if _inside(poly, w, h, slack=-0.0):
                    p = Proposal(poly, 0.3, "extrapolated", row=rid)
                    props.append(p)
                    rows[rid].append(p)
                    grew = True
                    break
        if not grew:
            break
    return props


# --------------------------------------------------------------------------- #
# API principal
# --------------------------------------------------------------------------- #

def auto_map(image: np.ndarray, vehicles_px: list[tuple[float, float, float, float]] | None = None,
             count: int | None = None, cfg: MapConfig | None = None) -> MapResult:
    cfg = cfg or MapConfig()
    vehicles_px = vehicles_px or []
    h, w = image.shape[:2]
    warnings: list[str] = []

    segments, _ = detect_paint_segments(image, vehicles_px, cfg)
    line_props, theta, pitch = spaces_from_lines(segments, (w, h), cfg)
    veh_props, vtheta, vpitch = spaces_from_vehicles(vehicles_px, (w, h), theta_hint=theta if line_props else None,
                                                     pitch_hint=pitch if line_props else None)

    if line_props and veh_props:
        # Un cajón por rayas debe ser un cajón VACÍO: se exige que su interior parezca asfalto
        # (no pasto/árbol/vehículo) y que no se solape con un cajón ya explicado por un vehículo.
        line_props = [lp for lp in line_props
                      if asphalt_fraction(image, lp.polygon) >= cfg.min_asphalt
                      and all(convex_intersection_area(lp.polygon, vp.polygon) < 0.3 * polygon_area(lp.polygon) for vp in veh_props)]
    elif line_props:
        line_props = [lp for lp in line_props if asphalt_fraction(image, lp.polygon) >= cfg.min_asphalt]
    if line_props and veh_props:
        # Las rayas mandan; los vehículos aportan cajones que las rayas no cubrieron
        def centre(p): return np.mean(p.polygon, axis=0)
        extra = []
        for v in veh_props:
            if v.source != "vehicles":
                continue
            cv = centre(v)
            if not any(cv_in(cv, lp.polygon) for lp in line_props):
                extra.append(v)
        props, method = line_props + extra, ("lines+vehicles" if extra else "lines")
    elif line_props:
        props, method = line_props, "lines"
    elif veh_props:
        props, method, theta, pitch = veh_props, "vehicles", vtheta, vpitch
        warnings.append("No se vieron rayas pintadas: la propuesta sale de la posición de los vehículos.")
    else:
        props, method = [], "none"
        warnings.append("No se pudo proponer ningún cajón: sin rayas legibles ni vehículos detectados.")

    props = [p for p in props if p.confidence >= cfg.min_confidence and polygon_area(p.polygon) > 50]
    props = _dedupe(props)
    if count and props and len(props) < count:
        props = _extend_rows(props, count, (w, h))
    if count and len(props) > count:
        props = sorted(props, key=lambda p: -p.confidence)[:count]
        warnings.append(f"Había más candidatos que los {count} espacios del carril; se conservaron los de mayor confianza.")
    if count and 0 < len(props) < count:
        warnings.append(f"Se propusieron {len(props)} de {count} espacios: dibuje los restantes a mano.")
    props = _reading_order(props)
    for p in props:
        p.needs_review = p.confidence < 0.75 or p.source != "lines"

    stats = {
        "segments": len(segments),
        "fromLines": sum(1 for p in props if p.source == "lines"),
        "fromVehicles": sum(1 for p in props if p.source == "vehicles"),
        "extrapolated": sum(1 for p in props if p.source == "extrapolated"),
        "rows": len({p.row for p in props}),
        "meanConfidence": round(float(np.mean([p.confidence for p in props])), 3) if props else 0.0,
        "needsReview": sum(1 for p in props if p.needs_review),
    }
    return MapResult(props, method, None if theta is None else math.degrees(theta), pitch, stats, warnings)


def asphalt_fraction(image: np.ndarray, polygon) -> float:
    """Parte del cajón que parece asfalto o sombra: poco color (saturación baja) y no muy claro.
    Pasto, árboles, mulch y vehículos claros bajan este valor."""
    h, w = image.shape[:2]
    mask = np.zeros((h, w), np.uint8)
    cv2.fillPoly(mask, [np.array(polygon, dtype=np.int32)], 255)
    area = int(mask.sum() // 255)
    if area < 20:
        return 0.0
    hsv = cv2.cvtColor(image, cv2.COLOR_BGR2HSV)
    ok = (hsv[..., 1] < 80) & (hsv[..., 2] < 195)
    return float((ok & (mask > 0)).sum() / area)


def cv_in(point, polygon) -> bool:
    pts = np.array(polygon, dtype=np.float32).reshape(-1, 1, 2)
    return cv2.pointPolygonTest(pts, (float(point[0]), float(point[1])), False) >= 0


def _dedupe(props: list[Proposal]) -> list[Proposal]:
    out: list[Proposal] = []
    for p in sorted(props, key=lambda p: -p.confidence):
        c = np.mean(p.polygon, axis=0)
        if any(cv_in(c, q.polygon) for q in out):
            continue
        out.append(p)
    return out


def draw_proposals(image: np.ndarray, result: MapResult) -> np.ndarray:
    """Superpone la propuesta: color por origen (rayas verde, vehículos azul, deducido amarillo)."""
    out = image.copy()
    colours = {"lines": (80, 200, 80), "vehicles": (230, 140, 40), "extrapolated": (40, 200, 230)}
    overlay = out.copy()
    for i, p in enumerate(result.proposals):
        pts = np.array(p.polygon, dtype=np.int32)
        col = colours.get(p.source, (200, 200, 200))
        cv2.fillPoly(overlay, [pts], col)
        cv2.polylines(out, [pts], True, col, 2)
        c = pts.mean(axis=0).astype(int)
        cv2.putText(out, f"{i + 1}", tuple(c - 6), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 2)
    return cv2.addWeighted(overlay, 0.25, out, 0.75, 0)
