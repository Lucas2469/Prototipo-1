"""
Mal estacionado tras N minutos quieto (equivalente a src/core/parkingTracker.ts).

Un auto que entra o sale de un cajón se mueve; uno que quedó mal estacionado se
queda quieto. Por eso el reporte solo se emite cuando el MISMO auto lleva
`misplacedDwellMinutes` (ajuste de la app, 3 por omisión) sin moverse y además
sigue mal puesto en varias lecturas seguidas. Cada auto se reporta una sola vez
hasta que se mueva, y un auto que se pierde de vista un momento y reaparece en
el mismo lugar no genera un segundo reporte.

Módulo puro (sin YOLO ni Firebase) para poder probarlo: python test_parking_tracker.py
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field

# Mismos valores por omisión que la web
DEFAULT_DWELL_MINUTES = 3.0
MIN_DWELL_MINUTES = 0.5
SETTINGS_REFRESH_S = 60.0
# Un auto perdido y reencontrado en el mismo sitio dentro de este plazo es el mismo auto
DUPLICATE_WINDOW_S = 15 * 60.0
# Tope para la captura dentro del documento de Firestore (límite 1 MiB por documento)
MAX_IMAGE_CHARS = 700_000


def _iou(a: dict, b: dict) -> float:
    x1, y1 = max(a["x"], b["x"]), max(a["y"], b["y"])
    x2, y2 = min(a["x"] + a["w"], b["x"] + b["w"]), min(a["y"] + a["h"], b["y"] + b["h"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = a["w"] * a["h"] + b["w"] * b["h"] - inter
    return inter / union if union > 0 else 0.0


def _center(box: dict) -> tuple[float, float]:
    return box["x"] + box["w"] / 2, box["y"] + box["h"] / 2


def touches_edge(box: dict, margin: float = 0.01) -> bool:
    """Auto cortado por el borde del fotograma (cajas normalizadas 0–1): no se juzga."""
    return (
        box["x"] <= margin
        or box["y"] <= margin
        or box["x"] + box["w"] >= 1 - margin
        or box["y"] + box["h"] >= 1 - margin
    )


@dataclass
class ParkedTrack:
    id: int
    box: dict
    confidence: float
    first_seen: float
    last_seen: float
    anchor: tuple[float, float]
    hits: int = 1
    stationary_s: float = 0.0
    flags: int = 0
    reported: bool = False
    edge: bool = False
    angle: float | None = None
    payload: object = None

    @property
    def stationary_minutes(self) -> float:
        return max(MIN_DWELL_MINUTES, round(self.stationary_s / 60.0, 1))


@dataclass
class _Ledger:
    space_id: str
    kind: str
    box: dict
    last_seen: float


@dataclass
class ParkingTracker:
    move_tolerance: float = 0.3   # fracción del lado menor del auto que puede moverse su centro y seguir «quieto»
    max_miss_s: float = 10.0      # se olvida un auto que no se ve (estando su zona a la vista) este tiempo
    max_step_s: float = 5.0       # tope que cuenta una sola actualización (pausas, fotogramas descartados)
    tracks: list[ParkedTrack] = field(default_factory=list)
    _next_id: int = 1
    _last_now: float | None = None
    _ledger: dict[int, _Ledger] = field(default_factory=dict)

    def reset(self) -> None:
        """La cámara se movió: las posiciones anteriores ya no valen."""
        self.tracks = []
        self._last_now = None

    def update(self, now: float, observations: list[dict], is_observed=None) -> list[ParkedTrack]:
        """observations: [{'box': {x,y,w,h}, 'confidence', 'angle'?, 'edge'?, 'payload'?}] en coordenadas 0–1.
        `is_observed(box)`: ¿la cámara ve esa zona ahora? (cámara fija: siempre)."""
        dt = 0.0 if self._last_now is None else min(self.max_step_s, max(0.0, now - self._last_now))
        self._last_now = now

        pairs = []
        for t, track in enumerate(self.tracks):
            tcx, tcy = _center(track.box)
            reach = 0.6 * max(track.box["w"], track.box["h"])
            for o, obs in enumerate(observations):
                overlap = _iou(track.box, obs["box"])
                ocx, ocy = _center(obs["box"])
                dist = math.hypot(tcx - ocx, tcy - ocy)
                if overlap >= 0.2:
                    pairs.append((1 + overlap, t, o))
                elif reach > 0 and dist <= reach:
                    pairs.append((1 - dist / (reach * 2), t, o))
        pairs.sort(key=lambda p: p[0], reverse=True)

        used_t: set[int] = set()
        used_o: set[int] = set()
        for _score, t, o in pairs:
            if t in used_t or o in used_o:
                continue
            used_t.add(t)
            used_o.add(o)
            track, obs = self.tracks[t], observations[o]
            cx, cy = _center(obs["box"])
            side = max(1e-6, min(track.box["w"], track.box["h"]))
            moved = math.hypot(cx - track.anchor[0], cy - track.anchor[1]) / side
            if moved <= self.move_tolerance:
                track.stationary_s += dt
            else:
                track.anchor = (cx, cy)
                track.stationary_s = 0.0
                track.flags = 0
                track.reported = False
                self._ledger.pop(track.id, None)
            track.box = obs["box"]
            track.confidence = float(obs["confidence"])
            track.angle = obs.get("angle")
            track.edge = bool(obs.get("edge"))
            track.payload = obs.get("payload")
            track.last_seen = now
            track.hits += 1

        for o, obs in enumerate(observations):
            if o in used_o:
                continue
            self.tracks.append(
                ParkedTrack(
                    id=self._next_id,
                    box=obs["box"],
                    confidence=float(obs["confidence"]),
                    first_seen=now,
                    last_seen=now,
                    anchor=_center(obs["box"]),
                    edge=bool(obs.get("edge")),
                    angle=obs.get("angle"),
                    payload=obs.get("payload"),
                )
            )
            self._next_id += 1

        kept = []
        for index, track in enumerate(self.tracks):
            if index in used_t or track.last_seen == now:
                kept.append(track)
            elif is_observed is not None and not is_observed(track.box):
                track.last_seen = now  # su zona no se ve: el reloj de «no visto» no corre
                kept.append(track)
            elif now - track.last_seen <= self.max_miss_s:
                kept.append(track)
        self.tracks = kept

        for track in self.tracks:
            entry = self._ledger.get(track.id)
            if entry is not None:
                entry.box, entry.last_seen = track.box, track.last_seen
        return self.tracks

    def _is_duplicate(self, track: ParkedTrack, space_id: str, kind: str) -> bool:
        """¿Ya se reportó este mismo auto (perdido y reencontrado en el mismo sitio)?"""
        for tid, entry in list(self._ledger.items()):
            if track.last_seen - entry.last_seen > DUPLICATE_WINDOW_S:
                self._ledger.pop(tid, None)
                continue
            if tid != track.id and entry.space_id == space_id and entry.kind == kind and _iou(entry.box, track.box) >= 0.5:
                return True
        return False

    def collect_misplaced(self, rois, dwell_s: float, judge, confirm_reads: int = 3, min_hits: int = 5):
        """Autos quietos al menos `dwell_s` que además están mal puestos.

        `judge(rois, [det])` → [(space_id, tipo, confianza, desviación)] (detect.detect_misplaced).
        Devuelve [(track, finding)]; cada auto sale una sola vez hasta que se mueva."""
        out = []
        if not rois:
            return out
        for track in self.tracks:
            if track.reported or track.edge:
                continue
            if track.stationary_s < dwell_s or track.hits < min_hits:
                track.flags = 0
                continue
            det = {"box": track.box, "confidence": track.confidence}
            if track.angle is not None:
                det["angle"] = track.angle
            findings = judge(rois, [det])
            if not findings:
                track.flags = 0
                continue
            track.flags += 1
            if track.flags < confirm_reads:
                continue
            track.reported = True
            space_id, kind = findings[0][0], findings[0][1]
            if self._is_duplicate(track, space_id, kind):
                self._ledger[track.id] = _Ledger(space_id, kind, track.box, track.last_seen)
                continue
            self._ledger[track.id] = _Ledger(space_id, kind, track.box, track.last_seen)
            out.append((track, findings[0]))
        return out


class DwellSetting:
    """Lee `misplacedDwellMinutes` de settings/system (el mismo ajuste de la app) y lo
    refresca cada minuto. `override` (--dwell-minutes) manda sobre Firestore."""

    def __init__(self, override: float | None = None, refresh_s: float = SETTINGS_REFRESH_S):
        self.override = override
        self.refresh_s = refresh_s
        self.minutes = max(MIN_DWELL_MINUTES, override) if override is not None else DEFAULT_DWELL_MINUTES
        self._read_at: float | None = None

    @property
    def seconds(self) -> float:
        return self.minutes * 60.0

    def refresh(self, db, now: float) -> float:
        if self.override is not None:
            return self.minutes
        if self._read_at is not None and now - self._read_at < self.refresh_s:
            return self.minutes
        self._read_at = now
        try:
            snap = db.collection("settings").document("system").get()
            data = (snap.to_dict() or {}) if getattr(snap, "exists", False) else {}
            value = data.get("misplacedDwellMinutes")
            minutes = float(value) if isinstance(value, (int, float)) and not isinstance(value, bool) else DEFAULT_DWELL_MINUTES
            self.minutes = max(MIN_DWELL_MINUTES, minutes)
        except Exception:  # noqa: BLE001 - sin red se conserva el último valor
            pass
        return self.minutes


def crop_evidence(frame, box: dict, pad: float = 0.6, max_width: int = 520, quality: int = 72) -> str | None:
    """Captura recortada del vehículo como data URL JPEG (igual que la web: margen 60 %, ≤ 520 px)."""
    if frame is None:
        return None
    try:
        import base64  # noqa: PLC0415

        import cv2  # noqa: PLC0415

        height, width = frame.shape[:2]
        bx, by, bw, bh = box["x"] * width, box["y"] * height, box["w"] * width, box["h"] * height
        sx = max(0, int(bx - bw * pad))
        sy = max(0, int(by - bh * pad))
        ex = min(width, int(math.ceil(bx + bw * (1 + pad))))
        ey = min(height, int(math.ceil(by + bh * (1 + pad))))
        if ex - sx < 2 or ey - sy < 2:
            return None
        crop = frame[sy:ey, sx:ex].copy()
        cv2.rectangle(crop, (int(bx - sx), int(by - sy)), (int(bx - sx + bw), int(by - sy + bh)), (60, 76, 231), 2)
        scale = min(1.0, max_width / crop.shape[1])
        if scale < 1.0:
            crop = cv2.resize(crop, (max(1, round(crop.shape[1] * scale)), max(1, round(crop.shape[0] * scale))), interpolation=cv2.INTER_AREA)
        ok, buffer = cv2.imencode(".jpg", crop, [int(cv2.IMWRITE_JPEG_QUALITY), quality])
        if not ok:
            return None
        url = "data:image/jpeg;base64," + base64.b64encode(buffer.tobytes()).decode("ascii")
        return url if len(url) <= MAX_IMAGE_CHARS else None
    except Exception:  # noqa: BLE001 - la captura es un extra: nunca tumba el detector
        return None


def report_items(found) -> list[dict]:
    """[(track, finding)] → datos para detect.report_misplaced (con captura y minutos quieto)."""
    items = []
    for track, (space_id, kind, confidence, angle_delta) in found:
        items.append(
            {
                "space_id": space_id,
                "type": kind,
                "confidence": confidence,
                "angle_delta": angle_delta,
                "stationary_minutes": track.stationary_minutes,
                "image_url": crop_evidence(track.payload, track.box),
            }
        )
    return items
