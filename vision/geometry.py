"""
Geometría de cajones como polígonos.

Todo se calcula en PÍXELES (no en coordenadas normalizadas 0–1): al normalizar,
un cuadrado de la imagen se vuelve un rectángulo y los ángulos se deforman.

Un cajón es un polígono convexo (normalmente 4 puntos) en el plano de la imagen
de UNA cámara. No es una coordenada GPS: ubicarlo en el mapa requiere la
georreferenciación del carril (ver docs/VISION-AVANZADA.md).
"""

from __future__ import annotations

import math

import numpy as np

Point = tuple[float, float]


def rect_to_polygon(roi: dict, width: int, height: int) -> list[Point]:
    """ROI rectangular normalizado (con ángulo opcional, en grados) → polígono en píxeles."""
    cx = (roi["x"] + roi["w"] / 2) * width
    cy = (roi["y"] + roi["h"] / 2) * height
    w = roi["w"] * width
    h = roi["h"] * height
    angle = math.radians(float(roi.get("angle") or 0.0))
    cos, sin = math.cos(angle), math.sin(angle)
    corners = [(-w / 2, -h / 2), (w / 2, -h / 2), (w / 2, h / 2), (-w / 2, h / 2)]
    return [(cx + x * cos - y * sin, cy + x * sin + y * cos) for x, y in corners]


def normalized_to_pixels(points: list[dict] | list[Point], width: int, height: int) -> list[Point]:
    out: list[Point] = []
    for p in points:
        x, y = (p["x"], p["y"]) if isinstance(p, dict) else p
        out.append((x * width, y * height))
    return out


def pixels_to_normalized(points: list[Point], width: int, height: int) -> list[dict]:
    return [{"x": round(x / width, 5), "y": round(y / height, 5)} for x, y in points]


def space_polygon(space: dict, width: int, height: int) -> list[Point] | None:
    """Polígono de un documento de espacio de Firestore (o de un mapping.json).

    Prioriza `polygon` (puntos normalizados) y, si no existe, usa `roi` (rectángulo
    con ángulo) para que el mapeo antiguo siga funcionando."""
    poly = space.get("polygon")
    if isinstance(poly, list) and len(poly) >= 3:
        return normalized_to_pixels(poly, width, height)
    roi = space.get("roi")
    if isinstance(roi, dict):
        return rect_to_polygon(roi, width, height)
    return None


def polygon_area(points: list[Point]) -> float:
    if len(points) < 3:
        return 0.0
    xs = [p[0] for p in points]
    ys = [p[1] for p in points]
    return abs(sum(xs[i] * ys[(i + 1) % len(xs)] - xs[(i + 1) % len(xs)] * ys[i] for i in range(len(xs)))) / 2


def _ensure_ccw(points: list[Point]) -> list[Point]:
    area2 = sum(
        points[i][0] * points[(i + 1) % len(points)][1] - points[(i + 1) % len(points)][0] * points[i][1]
        for i in range(len(points))
    )
    return points if area2 >= 0 else list(reversed(points))


def convex_intersection_area(a: list[Point], b: list[Point]) -> float:
    """Área de la intersección de dos polígonos CONVEXOS (Sutherland–Hodgman).

    Se implementa a mano para no depender de bibliotecas geométricas extra."""
    if len(a) < 3 or len(b) < 3:
        return 0.0
    subject = _ensure_ccw(list(a))
    clip = _ensure_ccw(list(b))

    def inside(p: Point, e1: Point, e2: Point) -> bool:
        return (e2[0] - e1[0]) * (p[1] - e1[1]) - (e2[1] - e1[1]) * (p[0] - e1[0]) >= -1e-9

    def intersect(p1: Point, p2: Point, e1: Point, e2: Point) -> Point:
        x1, y1, x2, y2 = p1[0], p1[1], p2[0], p2[1]
        x3, y3, x4, y4 = e1[0], e1[1], e2[0], e2[1]
        den = (x1 - x2) * (y3 - y4) - (y1 - y2) * (x3 - x4)
        if abs(den) < 1e-12:
            return p2
        t = ((x1 - x3) * (y3 - y4) - (y1 - y3) * (x3 - x4)) / den
        return (x1 + t * (x2 - x1), y1 + t * (y2 - y1))

    output = subject
    for i in range(len(clip)):
        e1, e2 = clip[i], clip[(i + 1) % len(clip)]
        if not output:
            return 0.0
        source, output = output, []
        prev = source[-1]
        for cur in source:
            if inside(cur, e1, e2):
                if not inside(prev, e1, e2):
                    output.append(intersect(prev, cur, e1, e2))
                output.append(cur)
            elif inside(prev, e1, e2):
                output.append(intersect(prev, cur, e1, e2))
            prev = cur
    return polygon_area(output)


def box_polygon(box: dict, width: int, height: int) -> list[Point]:
    """Caja normalizada {x,y,w,h} → polígono en píxeles."""
    x, y = box["x"] * width, box["y"] * height
    w, h = box["w"] * width, box["h"] * height
    return [(x, y), (x + w, y), (x + w, y + h), (x, y + h)]


def footprint_polygon(box: dict, width: int, height: int, ground_fraction: float = 0.6) -> list[Point]:
    """Zona del vehículo que toca el suelo: la parte INFERIOR de su caja.

    En una cámara en perspectiva, la caja de un auto incluye el techo y el
    costado, que "invaden" visualmente el cajón de al lado. La huella en el
    suelo es la franja baja de la caja; así un auto no se cuenta en dos cajones.
    En una toma cenital (de arriba) usa ground_fraction=1.0."""
    x, y = box["x"] * width, box["y"] * height
    w, h = box["w"] * width, box["h"] * height
    top = y + h * (1 - ground_fraction)
    return [(x, top), (x + w, top), (x + w, y + h), (x, y + h)]


def polygon_centroid(points: list[Point]) -> Point:
    return (sum(p[0] for p in points) / len(points), sum(p[1] for p in points) / len(points))


def point_in_polygon(point: Point, polygon: list[Point]) -> bool:
    x, y = point
    inside = False
    j = len(polygon) - 1
    for i in range(len(polygon)):
        xi, yi = polygon[i]
        xj, yj = polygon[j]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi + 1e-12) + xi:
            inside = not inside
        j = i
    return inside


def order_quad(points: list[Point]) -> list[Point]:
    """Ordena 4 puntos alrededor de su centro (evita polígonos 'en moño')."""
    cx, cy = polygon_centroid(points)
    return sorted(points, key=lambda p: math.atan2(p[1] - cy, p[0] - cx))


def as_array(points: list[Point]) -> np.ndarray:
    return np.array(points, dtype=np.float32)
