"""
Seguimiento temporal de vehículos (un 'SORT' sencillo y verificable).

Sin seguimiento, un auto que pasa por encima de un cajón durante 2 segundos se
confunde con un auto estacionado, y un mismo auto cuenta una vez por fotograma.
Aquí cada vehículo recibe un identificador estable y se mide cuánto se movió:
solo los vehículos QUIETOS cuentan como estacionados.

Asociación: voraz por IoU, con respaldo por distancia entre centros (cuando se
muestrean pocos fotogramas por segundo y el auto se movió más que su ancho).
Es deliberadamente simple y determinista. ByteTrack/BoT-SORT de Ultralytics se
pueden activar en detect.py/analyze.py con --tracker bytetrack|botsort cuando se
quiera comparar; la lógica de ocupación solo necesita (id, caja, tiempo).
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field


def _iou(a: dict, b: dict) -> float:
    x1, y1 = max(a["x"], b["x"]), max(a["y"], b["y"])
    x2, y2 = min(a["x"] + a["w"], b["x"] + b["w"]), min(a["y"] + a["h"], b["y"] + b["h"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = a["w"] * a["h"] + b["w"] * b["h"] - inter
    return inter / union if union > 0 else 0.0


def _center(box: dict) -> tuple[float, float]:
    return box["x"] + box["w"] / 2, box["y"] + box["h"] / 2


@dataclass
class Track:
    id: int
    box: dict
    confidence: float
    first_seen: float
    last_seen: float
    hits: int = 1
    missed: int = 0
    history: list = field(default_factory=list)  # (t, cx, cy)

    def stationary_for(self, tolerance: float = 0.25, window_s: float = 8.0) -> float:
        """Segundos que el vehículo lleva prácticamente quieto (0 si se movió).

        'Quieto' = su centro no se alejó más de `tolerance` veces su propio
        tamaño respecto de su posición más reciente, mirando hacia atrás hasta
        `window_s` segundos. Se mide contra el tamaño del vehículo para que
        funcione igual de cerca que de lejos de la cámara."""
        if not self.history:
            return 0.0
        size = max(self.box["w"], self.box["h"], 1e-6)
        t_last, cx, cy = self.history[-1]
        earliest = t_last
        for t, x, y in reversed(self.history):
            if t_last - t > window_s:
                break
            if math.hypot(x - cx, y - cy) > tolerance * size:
                break
            earliest = t
        return t_last - earliest

    def speed(self) -> float:
        """Desplazamiento por segundo, en tamaños de vehículo (0 = quieto)."""
        if len(self.history) < 2:
            return 0.0
        t0, x0, y0 = self.history[max(0, len(self.history) - 6)]
        t1, x1, y1 = self.history[-1]
        dt = max(1e-6, t1 - t0)
        size = max(self.box["w"], self.box["h"], 1e-6)
        return math.hypot(x1 - x0, y1 - y0) / size / dt


class IoUTracker:
    def __init__(self, iou_min: float = 0.2, max_gap_s: float = 3.0, min_hits: int = 2, history_s: float = 15.0):
        self.iou_min = iou_min
        self.max_gap_s = max_gap_s
        self.min_hits = min_hits
        self.history_s = history_s
        self._tracks: list[Track] = []
        self._next_id = 1

    def reset(self) -> None:
        self._tracks.clear()
        self._next_id = 1

    @property
    def tracks(self) -> list[Track]:
        return list(self._tracks)

    def update(self, detections: list[dict], now: float) -> list[Track]:
        """detections: [{'box': {x,y,w,h}, 'confidence': float}] → pistas actualizadas."""
        unmatched = list(range(len(detections)))
        pairs: list[tuple[float, int, int]] = []
        for ti, track in enumerate(self._tracks):
            for di in unmatched:
                box = detections[di]["box"]
                score = _iou(track.box, box)
                if score < self.iou_min:
                    # Respaldo: centros cercanos (movimiento rápido o pocos fps)
                    (tx, ty), (dx, dy) = _center(track.box), _center(box)
                    size = max(track.box["w"], track.box["h"], 1e-6)
                    dist = math.hypot(tx - dx, ty - dy) / size
                    score = 0.15 * (1 - dist / 1.2) if dist < 1.2 else 0.0
                if score > 0:
                    pairs.append((score, ti, di))
        pairs.sort(reverse=True)

        used_tracks: set[int] = set()
        used_dets: set[int] = set()
        for _score, ti, di in pairs:
            if ti in used_tracks or di in used_dets:
                continue
            used_tracks.add(ti)
            used_dets.add(di)
            track = self._tracks[ti]
            det = detections[di]
            track.box = det["box"]
            track.confidence = det["confidence"]
            track.last_seen = now
            track.hits += 1
            track.missed = 0
            track.history.append((now, *_center(det["box"])))

        for di in range(len(detections)):
            if di in used_dets:
                continue
            det = detections[di]
            track = Track(
                id=self._next_id,
                box=det["box"],
                confidence=det["confidence"],
                first_seen=now,
                last_seen=now,
                history=[(now, *_center(det["box"]))],
            )
            self._next_id += 1
            self._tracks.append(track)

        for ti, track in enumerate(self._tracks):
            if ti not in used_tracks and track.last_seen != now:
                track.missed += 1

        self._tracks = [t for t in self._tracks if now - t.last_seen <= self.max_gap_s]
        for t in self._tracks:
            t.history = [h for h in t.history if now - h[0] <= self.history_s]
        return self.confirmed()

    def confirmed(self) -> list[Track]:
        """Pistas vistas en al menos `min_hits` fotogramas (descarta destellos de 1 cuadro)."""
        return [t for t in self._tracks if t.hits >= self.min_hits]
