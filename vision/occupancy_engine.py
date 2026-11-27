"""
Ocupación por cajón: polígonos + vehículos seguidos en el tiempo.

La función principal del sistema no es contar vehículos: es decir, para cada
cajón, si está LIBRE, OCUPADO o INDETERMINADO, y resumir eso por carril.

Reglas (todas configurables en EngineConfig):

  1. Un vehículo cuenta como estacionado solo si lleva QUIETO un tiempo mínimo
     (seguimiento de tracking.py). Un auto en circulación que pasa sobre un
     cajón no lo ocupa: ese cajón queda INDETERMINADO mientras dure.
  2. Se mide la huella del vehículo en el suelo (franja baja de su caja), no
     toda la caja, para que el techo y el costado de un auto no "invadan" el
     cajón vecino por la perspectiva.
  3. Cada vehículo se asigna al cajón con el que más se solapa; los demás
     cajones que toque apenas quedan INDETERMINADOS si la invasión es seria.
  4. Si no hay evidencia suficiente (imagen inservible, vehículo a medio
     confirmar, solapamiento ambiguo) el estado es INDETERMINADO. Nunca se
     inventa disponibilidad.
  4b. OCLUSIÓN (cámara lateral): si la carrocería de un auto de ADELANTE (su
     base está más abajo en la imagen que el centro del cajón) tapa el cajón
     sin apoyarse en él, el cajón queda INDETERMINADO ("tapado"). Si estaba
     OCUPADO, se conserva ocupado durante `occluded_hold_s`: el auto de atrás
     no desaparece porque otro se estacionó adelante.
  5. Un cambio de estado solo se confirma tras mantenerse un tiempo (más
     exigente para pasar a LIBRE que a OCUPADO).
"""

from __future__ import annotations

from dataclasses import dataclass, field

from geometry import (
    Point,
    box_polygon,
    convex_intersection_area,
    footprint_polygon,
    polygon_area,
)

FREE = "free"
OCCUPIED = "occupied"
UNKNOWN = "unknown"


@dataclass
class EngineConfig:
    ground_fraction: float = 0.6
    occupied_cover: float = 0.35
    partial_cover: float = 0.12
    # Parte de la HUELLA dentro del cajón para darlo por ocupado aunque lo cubra poco (auto pequeño o
    # cajón grande visto de lejos). Igual que insideFraction en src/core/occupancyEngine.ts
    inside_fraction: float = 0.8
    invaded_cover: float = 0.20
    min_stationary_s: float = 2.0
    assume_stationary: bool = False
    dwell_occupied_s: float = 3.0
    dwell_free_s: float = 8.0
    dwell_unknown_s: float = 4.0
    stale_after_s: float = 30.0
    occluded_cover: float = 0.5
    occluded_hold_s: float = 600.0
    # Vista cenital (dron/techo): la huella es toda la caja y no hay oclusión
    top_down: bool = False


@dataclass
class SpaceStatus:
    space_id: str
    state: str
    confidence: float
    reason: str = ""
    since: float = 0.0
    observed_at: float = 0.0
    track_id: int | None = None


@dataclass
class _Raw:
    state: str
    confidence: float
    reason: str
    track_id: int | None = None
    occluded: bool = False


@dataclass
class _Dwell:
    state: str
    status: SpaceStatus
    candidate: str | None = None
    candidate_since: float = 0.0
    last_raw: _Raw | None = None
    last_seen_occupied: float = float("-inf")


class OccupancyEngine:
    def __init__(self, spaces: dict[str, list[Point]], frame_size: tuple[int, int], config: EngineConfig | None = None):
        """spaces: {space_id: polígono en píxeles}; frame_size: (ancho, alto) de la imagen."""
        self.config = config or EngineConfig()
        self.width, self.height = frame_size
        self.spaces = {sid: poly for sid, poly in spaces.items() if len(poly) >= 3 and polygon_area(poly) > 1}
        self._dwell: dict[str, _Dwell] = {}
        self._bad_since: float | None = None

    def reset(self) -> None:
        """Olvida el estado (p. ej. cuando la cámara se movió y los polígonos ya no valen)."""
        self._dwell.clear()
        self._bad_since = None

    # ---- evaluación de un instante ---------------------------------------------------

    def _raw(self, tracks: list, now: float) -> dict[str, _Raw]:
        cfg = self.config
        areas = {sid: polygon_area(poly) for sid, poly in self.spaces.items()}

        ground = 1.0 if cfg.top_down else cfg.ground_fraction
        # cobertura[vehículo][cajón] = parte del CAJÓN cubierta por la huella
        coverage: dict[int, dict[str, float]] = {}
        foot_area: dict[int, float] = {}
        for track in tracks:
            foot = footprint_polygon(track.box, self.width, self.height, ground)
            foot_area[track.id] = polygon_area(foot)
            row = {}
            for sid, poly in self.spaces.items():
                inter = convex_intersection_area(poly, foot)
                if inter > 0:
                    row[sid] = inter / areas[sid]
            coverage[track.id] = row

        by_id = {t.id: t for t in tracks}
        assigned: dict[str, list[tuple[float, int]]] = {sid: [] for sid in self.spaces}
        invaded: dict[str, float] = {sid: 0.0 for sid in self.spaces}
        for tid, row in coverage.items():
            if not row:
                continue
            best_sid = max(row, key=lambda s: row[s] * areas[s])
            assigned[best_sid].append((row[best_sid], tid))
            for sid, cover in row.items():
                if sid != best_sid:
                    invaded[sid] = max(invaded[sid], cover)

        # Oclusión: la carrocería de un auto de adelante tapa un cajón que no pisa
        occluded: dict[str, float] = {sid: 0.0 for sid in self.spaces}
        if not cfg.top_down:
            for track in tracks:
                body = box_polygon(track.box, self.width, self.height)
                bottom = (track.box["y"] + track.box["h"]) * self.height
                touched = coverage.get(track.id, {})
                for sid, poly in self.spaces.items():
                    if sid in touched:
                        continue
                    center_y = sum(p[1] for p in poly) / len(poly)
                    if bottom <= center_y:
                        continue
                    inter = convex_intersection_area(poly, body)
                    if inter > 0:
                        occluded[sid] = max(occluded[sid], inter / areas[sid])

        out: dict[str, _Raw] = {}
        for sid in self.spaces:
            mine = sorted(assigned[sid], reverse=True)
            if mine:
                cover, tid = mine[0]
                track = by_id[tid]
                if cover >= cfg.occupied_cover:
                    quiet = track.stationary_for()
                    if cfg.assume_stationary or quiet >= cfg.min_stationary_s:
                        conf = 0.5 * track.confidence + 0.5 * min(1.0, cover / 0.7)
                        out[sid] = _Raw(OCCUPIED, round(min(0.99, conf), 2), "vehículo estacionado", tid)
                    else:
                        out[sid] = _Raw(UNKNOWN, 0.4, "vehículo en movimiento o aún sin confirmar", tid)
                    continue
                inside = cover * areas[sid] / foot_area[tid] if foot_area.get(tid) else 0.0
                if cover >= cfg.partial_cover and inside >= cfg.inside_fraction:
                    quiet = track.stationary_for()
                    if cfg.assume_stationary or quiet >= cfg.min_stationary_s:
                        conf = 0.5 * track.confidence + 0.5 * min(1.0, inside)
                        out[sid] = _Raw(OCCUPIED, round(min(0.9, conf), 2), "vehículo dentro del cajón", tid)
                    else:
                        out[sid] = _Raw(UNKNOWN, 0.4, "vehículo en movimiento o aún sin confirmar", tid)
                    continue
                if cover >= cfg.partial_cover:
                    out[sid] = _Raw(UNKNOWN, 0.4, "vehículo solo parcialmente sobre el cajón", tid)
                    continue
            if invaded[sid] >= cfg.invaded_cover:
                out[sid] = _Raw(UNKNOWN, 0.4, "invadido por un vehículo de otro cajón")
                continue
            if occluded[sid] >= cfg.occluded_cover:
                out[sid] = _Raw(UNKNOWN, 0.3, "tapado por un vehículo de adelante", occluded=True)
                continue
            out[sid] = _Raw(FREE, 0.85, "cajón despejado")
        return out

    # ---- paso completo ---------------------------------------------------------------

    def step(self, tracks: list, now: float, frame_ok: bool = True) -> dict[str, SpaceStatus]:
        """Procesa un instante. `frame_ok=False` = imagen inservible: se conserva lo
        último confiable y, pasado `stale_after_s`, todo pasa a INDETERMINADO."""
        cfg = self.config
        if not frame_ok:
            if self._bad_since is None:
                self._bad_since = now
            if now - self._bad_since >= cfg.stale_after_s:
                for sid, dwell in self._dwell.items():
                    if dwell.state != UNKNOWN:
                        dwell.state = UNKNOWN
                        dwell.status = SpaceStatus(sid, UNKNOWN, 0.0, "sin imagen válida", now, dwell.status.observed_at)
            return self.statuses()
        self._bad_since = None

        raw = self._raw(tracks, now)
        for sid, reading in raw.items():
            dwell = self._dwell.get(sid)
            if dwell is None:
                status = SpaceStatus(sid, reading.state, reading.confidence, reading.reason, now, now, reading.track_id)
                self._dwell[sid] = _Dwell(reading.state, status, last_raw=reading,
                                          last_seen_occupied=now if reading.state == OCCUPIED else float("-inf"))
                continue

            dwell.last_raw = reading
            if reading.state == OCCUPIED:
                dwell.last_seen_occupied = now
            # Tapado: si estaba ocupado hace poco, se conserva «ocupado»
            if reading.occluded and dwell.state == OCCUPIED and now - dwell.last_seen_occupied <= cfg.occluded_hold_s:
                dwell.candidate = None
                dwell.status.confidence = 0.5
                dwell.status.reason = "ocupado (tapado ahora por un vehículo de adelante)"
                dwell.status.observed_at = now
                continue
            if reading.state == dwell.state:
                dwell.candidate = None
                dwell.status.confidence = reading.confidence
                dwell.status.reason = reading.reason
                dwell.status.observed_at = now
                dwell.status.track_id = reading.track_id
                continue

            if dwell.candidate != reading.state:
                dwell.candidate = reading.state
                dwell.candidate_since = now
            needed = {
                OCCUPIED: cfg.dwell_occupied_s,
                FREE: cfg.dwell_free_s,
                UNKNOWN: cfg.dwell_unknown_s,
            }[reading.state]
            if now - dwell.candidate_since >= needed:
                dwell.state = reading.state
                dwell.candidate = None
                dwell.status = SpaceStatus(sid, reading.state, reading.confidence, reading.reason, now, now, reading.track_id)
            else:
                # Cambio sin confirmar: se mantiene el estado, con confianza rebajada
                dwell.status.observed_at = now
                dwell.status.confidence = round(min(dwell.status.confidence, 0.6), 2)

        for gone in set(self._dwell) - set(self.spaces):
            self._dwell.pop(gone, None)
        return self.statuses()

    def invalidate(self, now: float, reason: str = "geometría no válida") -> None:
        """Marca todo como INDETERMINADO (p. ej. la cámara se movió y los polígonos ya no valen)."""
        for sid, dwell in self._dwell.items():
            if dwell.state != UNKNOWN:
                dwell.state = UNKNOWN
                dwell.status = SpaceStatus(sid, UNKNOWN, 0.0, reason, now, dwell.status.observed_at)
            else:
                dwell.status.reason = reason
        for sid in self.spaces:
            if sid not in self._dwell:
                st = SpaceStatus(sid, UNKNOWN, 0.0, reason, now, now)
                self._dwell[sid] = _Dwell(UNKNOWN, st)
        self._bad_since = None

    def statuses(self) -> dict[str, SpaceStatus]:
        return {sid: d.status for sid, d in self._dwell.items()}

    def summary(self) -> dict[str, int]:
        counts = {FREE: 0, OCCUPIED: 0, UNKNOWN: 0}
        for status in self.statuses().values():
            counts[status.state] += 1
        counts["total"] = sum(counts.values())
        return counts
