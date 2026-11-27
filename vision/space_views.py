"""
Un cajón visto por varias cámaras (equivalente a src/core/spaceViews.ts).

- Vista principal: `roi`/`polygon` + `cameraId` del documento del cajón.
- Vistas adicionales: `views[<cámara>] = {roi, polygon}`, la región del MISMO cajón en otra cámara.
- Cada cámara guarda su lectura en `observations[<cámara>]` y el estado del cajón sale de
  fusionarlas. Se fusiona por CAJÓN, no por vehículo: un auto visto por dos cámaras no se
  cuenta dos veces.
"""

from __future__ import annotations

OBSERVATION_MAX_AGE_MS = 2 * 60_000
STATE_TO_STATUS = {"occupied": "occupied", "free": "available", "unknown": "unknown"}


def _has_shape(view) -> bool:
    if not isinstance(view, dict):
        return False
    poly = view.get("polygon")
    return isinstance(view.get("roi"), dict) or (isinstance(poly, list) and len(poly) >= 3)


def view_for(space: dict, camera_id: str | None) -> dict | None:
    """Región del cajón en esta cámara ({"roi": ..., "polygon": ...}) o None si no lo ve.
    Un cajón sin dueño lo usa cualquier cámara (compatibilidad con el mapeo antiguo)."""
    primary = {k: space[k] for k in ("roi", "polygon") if space.get(k) is not None}
    owner = space.get("cameraId")
    if not camera_id or not owner or owner == camera_id:
        return primary if _has_shape(primary) else None
    extra = (space.get("views") or {}).get(camera_id)
    if not _has_shape(extra):
        return None
    return {k: extra[k] for k in ("roi", "polygon") if extra.get(k) is not None}


def fuse(observations: dict | None, now_ms: float, max_age_ms: float = OBSERVATION_MAX_AGE_MS):
    """(estado, confianza, motivo). OCUPADO si alguna cámara lo ve ocupado; LIBRE solo si al menos
    una lo ve despejado y ninguna ocupado; si no, INDETERMINADO."""
    fresh = [o for o in (observations or {}).values() if isinstance(o, dict) and now_ms - float(o.get("atMs", 0)) <= max_age_ms]
    if not fresh:
        return "unknown", 0.0, "sin lecturas recientes de ninguna cámara"
    for state in ("occupied", "free"):
        matches = sorted((o for o in fresh if o.get("state") == state), key=lambda o: -float(o.get("confidence", 0)))
        if matches:
            note = f" ({len(fresh)} cámaras)" if len(fresh) > 1 else ""
            return state, float(matches[0].get("confidence", 0)), str(matches[0].get("reason", "")) + note
    best = max(fresh, key=lambda o: float(o.get("confidence", 0)))
    return "unknown", float(best.get("confidence", 0)), str(best.get("reason", ""))


def lane_counts(all_spaces: list[tuple[str, dict]], written: dict[str, str]) -> dict[str, int]:
    """Contadores del carril con TODOS sus cajones: lo recién escrito por esta cámara y, para el
    resto, el último estado guardado (lo escribieron otras cámaras o la contingencia manual)."""
    counts = {"occupied": 0, "available": 0, "unknown": 0}
    for sid, data in all_spaces:
        status = written.get(sid, data.get("status"))
        if status in counts:
            counts[status] += 1
    counts["total"] = len(all_spaces)
    return counts
