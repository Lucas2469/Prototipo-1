"""
Tubería única de procesamiento: la usan imagen, video y cámara en vivo.

    captura (sources) → calidad → movimiento de cámara → detección (detector)
        → filtros → seguimiento → geometría/ocupación (occupancy_engine) → resultado

Persistencia (Firestore) y visualización van FUERA de este módulo: aquí solo se
calcula. `detect_fn(imagen_bgr)` devuelve detecciones normalizadas
[{'box': {x,y,w,h}, 'confidence': c, ['id': n]}]; así se puede probar sin modelo.
"""

from __future__ import annotations

import time
from dataclasses import dataclass, field

import cv2

from camera_motion import CameraMotion
from geometry import space_polygon
from occupancy_engine import FREE, OCCUPIED, UNKNOWN, EngineConfig, OccupancyEngine, SpaceStatus
from stability import FrameQuality, filter_detections, is_implausible_count
from tracking import IoUTracker, Track


class ExternalTracks:
    """Convierte las detecciones con `id` (ByteTrack/BoT-SORT de Ultralytics) en pistas con historial."""

    def __init__(self, max_gap_s: float = 3.0, history_s: float = 15.0):
        self.max_gap_s, self.history_s = max_gap_s, history_s
        self._tracks: dict[int, Track] = {}

    def reset(self) -> None:
        self._tracks.clear()

    def update(self, detections: list[dict], now: float) -> list[Track]:
        for det in detections:
            tid = det.get("id")
            if tid is None:
                continue
            b = det["box"]
            centre = (now, b["x"] + b["w"] / 2, b["y"] + b["h"] / 2)
            track = self._tracks.get(tid)
            if track is None:
                self._tracks[tid] = Track(id=tid, box=b, confidence=det["confidence"], first_seen=now, last_seen=now, history=[centre])
            else:
                track.box, track.confidence, track.last_seen = b, det["confidence"], now
                track.hits += 1
                track.history.append(centre)
        for tid in [t for t, tr in self._tracks.items() if now - tr.last_seen > self.max_gap_s]:
            del self._tracks[tid]
        for tr in self._tracks.values():
            tr.history = [h for h in tr.history if now - h[0] <= self.history_s]
        return self.confirmed()

    def confirmed(self) -> list[Track]:
        return [t for t in self._tracks.values() if t.hits >= 2]


@dataclass
class FrameResult:
    ok: bool
    problem: str = ""
    camera_moved: bool = False
    detections: list = field(default_factory=list)
    tracks: list = field(default_factory=list)
    statuses: dict = field(default_factory=dict)
    summary: dict = field(default_factory=dict)
    latency_ms: float = 0.0
    discarded: bool = False


class VisionPipeline:
    def __init__(self, detect_fn, spaces: list[dict], frame_size: tuple[int, int], config: EngineConfig | None = None,
                 use_external_ids: bool = False, check_quality: bool = True, check_motion: bool = True, warmup_s: float = 3.0):
        """spaces: [{'id': ..., 'polygon': [...] | 'roi': {...}}] en coordenadas normalizadas."""
        self.detect_fn = detect_fn
        self.width, self.height = frame_size
        self.config = config or EngineConfig()
        self.polygons: dict[str, list] = {}
        for s in spaces:
            poly = space_polygon(s, self.width, self.height)
            if poly:
                self.polygons[s["id"]] = poly
        self.engine = OccupancyEngine(self.polygons, frame_size, self.config)
        self.tracker = ExternalTracks() if use_external_ids else IoUTracker()
        self.use_external_ids = use_external_ids
        self.quality = FrameQuality() if check_quality else None
        self.motion = CameraMotion() if check_motion else None
        self.frames = 0
        self.discarded = 0
        self.moved_frames = 0
        self.warmup_s = warmup_s
        self._warm_start: float | None = None

    def warming_up(self, now: float) -> bool:
        return self._warm_start is None or now - self._warm_start < self.warmup_s

    def parked(self, min_stationary_s: float = 5.0) -> list[dict]:
        """Vehículos que llevan al menos `min_stationary_s` quietos (para los reportes de mal estacionamiento)."""
        return [{"box": t.box, "confidence": t.confidence} for t in self.tracker.confirmed() if t.stationary_for() >= min_stationary_s]

    def process(self, image, now: float | None = None) -> FrameResult:
        now = time.time() if now is None else now
        if image is None:
            self.discarded += 1
            self.engine.step([], now, frame_ok=False)
            return FrameResult(False, "sin imagen", statuses=self.engine.statuses(), summary=self.engine.summary(), discarded=True)

        if self.quality is not None:
            good, reason = self.quality.check(image)
            if not good:
                self.discarded += 1
                self.engine.step([], now, frame_ok=False)
                return FrameResult(False, f"imagen no válida: {reason}", statuses=self.engine.statuses(), summary=self.engine.summary(), discarded=True)

        if self.motion is not None and self.motion.update(image):
            self.moved_frames += 1
            self.engine.invalidate(now, "la cámara se movió: los cajones ya no coinciden")
            self.tracker.reset()
            self._warm_start = None
            return FrameResult(True, "la cámara se movió", camera_moved=True, statuses=self.engine.statuses(), summary=self.engine.summary())

        t0 = time.perf_counter()
        raw = self.detect_fn(image)
        latency = (time.perf_counter() - t0) * 1000
        detections, _dropped = filter_detections(raw)
        if is_implausible_count(len(detections), len(self.polygons)):
            self.discarded += 1
            self.engine.step([], now, frame_ok=False)
            return FrameResult(False, f"{len(detections)} vehículos es inverosímil para este carril", statuses=self.engine.statuses(),
                               summary=self.engine.summary(), latency_ms=latency, discarded=True)

        if self.use_external_ids:
            tracks = self.tracker.update(detections, now)
        else:
            tracks = self.tracker.update(detections, now)
        self.frames += 1
        # Calentamiento: sin historial no se puede decir "libre" (un auto aún sin confirmar parecería ausente)
        if self._warm_start is None:
            self._warm_start = now
        if now - self._warm_start < self.warmup_s:
            warm = {sid: SpaceStatus(sid, UNKNOWN, 0.0, "calibrando", now, now) for sid in self.polygons}
            return FrameResult(True, "calibrando", detections=detections, tracks=tracks, statuses=warm,
                               summary={FREE: 0, OCCUPIED: 0, UNKNOWN: len(warm), "total": len(warm)}, latency_ms=latency)
        statuses = self.engine.step(tracks, now)
        return FrameResult(True, detections=detections, tracks=tracks, statuses=statuses, summary=self.engine.summary(), latency_ms=latency)


def process_still(pipeline: "VisionPipeline", image) -> FrameResult:
    """Una sola foto: no hay historial para saber si algo se mueve, así que cada vehículo
    detectado se toma como estacionado y el estado sale al instante (sin esperas)."""
    base = pipeline.config
    cfg = EngineConfig(assume_stationary=True, dwell_occupied_s=0.0, dwell_free_s=0.0, dwell_unknown_s=0.0,
                       top_down=base.top_down, ground_fraction=base.ground_fraction, occluded_cover=base.occluded_cover,
                       inside_fraction=base.inside_fraction)
    pipeline.engine.config = cfg
    raw = pipeline.detect_fn(image)
    detections, _ = filter_detections(raw)
    tracks = [Track(id=i + 1, box=d["box"], confidence=d["confidence"], first_seen=0.0, last_seen=0.0, hits=2,
                    history=[(0.0, d["box"]["x"] + d["box"]["w"] / 2, d["box"]["y"] + d["box"]["h"] / 2)])
              for i, d in enumerate(detections)]
    pipeline.engine.reset()
    statuses = pipeline.engine.step(tracks, 0.0)
    pipeline.frames += 1
    return FrameResult(True, detections=detections, tracks=tracks, statuses=statuses, summary=pipeline.engine.summary())


STATE_COLOURS = {FREE: (80, 190, 70), OCCUPIED: (60, 60, 230), UNKNOWN: (0, 190, 255)}  # BGR


def draw_result(image, pipeline: VisionPipeline, result: FrameResult, labels: dict[str, str] | None = None):
    """Superposición: cajón verde = libre, rojo = ocupado, ámbar = indeterminado; cajas de vehículo en azul."""
    out = image.copy()
    h, w = out.shape[:2]
    overlay = out.copy()
    import numpy as np  # noqa: PLC0415

    for sid, poly in pipeline.polygons.items():
        st = result.statuses.get(sid)
        state = st.state if st else UNKNOWN
        col = STATE_COLOURS[state]
        pts = np.array(poly, dtype=np.int32)
        cv2.fillPoly(overlay, [pts], col)
        cv2.polylines(out, [pts], True, col, 2)
        c = pts.mean(axis=0).astype(int)
        text = (labels or {}).get(sid, sid)[:6]
        cv2.putText(out, text, (int(c[0]) - 14, int(c[1]) + 5), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 255), 2)
    out = cv2.addWeighted(overlay, 0.28, out, 0.72, 0)
    for t in result.tracks:
        b = t.box
        p1, p2 = (int(b["x"] * w), int(b["y"] * h)), (int((b["x"] + b["w"]) * w), int((b["y"] + b["h"]) * h))
        cv2.rectangle(out, p1, p2, (230, 160, 40), 2)
        cv2.putText(out, f"#{t.id} {t.confidence:.2f}", (p1[0], max(12, p1[1] - 4)), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (230, 160, 40), 1)
    s = result.summary
    banner = f"libres {s.get(FREE, 0)}  ocupados {s.get(OCCUPIED, 0)}  indet. {s.get(UNKNOWN, 0)}"
    if result.camera_moved:
        banner += "  | CAMARA MOVIDA"
    cv2.rectangle(out, (0, 0), (min(w, 520), 26), (0, 0, 0), -1)
    cv2.putText(out, banner, (8, 18), cv2.FONT_HERSHEY_SIMPLEX, 0.55, (255, 255, 255), 1)
    return out
