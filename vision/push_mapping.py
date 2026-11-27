"""
Lleva a Firestore el mapeo propuesto por `analyze.py --auto-map` (mapping.json).

Por seguridad NO escribe nada sin `--apply`: por defecto solo muestra qué haría.
Las propuestas se guardan con mappingStatus "proposed" (la app muestra un aviso
hasta que un administrador las revise y guarde); con `--confirm` quedan
"confirmed". Se usan los espacios que el carril YA tiene en Firestore (por orden
de número): no se crean colecciones ni espacios nuevos.

Cada espacio recibe:
  polygon  contorno exacto (0–1, plano de la imagen; NO es GPS)
  roi      rectángulo que lo envuelve, para que el editor de la app lo pueda mostrar y ajustar
  mappingStatus, cameraId (si se indica)

    python push_mapping.py --mapping resultado/mapping.json --lane-id lane-001            # simulación
    python push_mapping.py --mapping resultado/mapping.json --lane-id lane-001 --apply
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import datetime, timezone
from pathlib import Path


def load_mapping(path: str) -> dict:
    data = json.loads(Path(path).read_text(encoding="utf-8"))
    if data.get("coordinateSystem") != "image-pixels-normalized" or not isinstance(data.get("spaces"), list):
        raise ValueError("El archivo no es un mapping.json válido de analyze.py.")
    for i, s in enumerate(data["spaces"]):
        pts = s.get("polygon") or []
        if len(pts) < 3 or not all(0 <= p["x"] <= 1 and 0 <= p["y"] <= 1 for p in pts):
            raise ValueError(f"El espacio propuesto #{i + 1} tiene un polígono inválido (debe tener 3+ puntos entre 0 y 1).")
    return data


def bounding_roi(polygon: list[dict]) -> dict:
    xs, ys = [p["x"] for p in polygon], [p["y"] for p in polygon]
    return {"x": round(min(xs), 5), "y": round(min(ys), 5), "w": round(max(xs) - min(xs), 5), "h": round(max(ys) - min(ys), 5)}


def build_updates(mapping: dict, spaces: list[tuple[str, dict]], confirm: bool, camera_id: str | None,
                  allow_partial: bool, now: str) -> tuple[list[tuple[str, dict]], list[str]]:
    """Empareja propuestas y espacios por orden. Devuelve (actualizaciones, avisos); lanza ValueError si no cuadra."""
    proposals = mapping["spaces"]
    notes: list[str] = []
    if len(proposals) != len(spaces):
        msg = f"El mapeo propone {len(proposals)} espacios y el carril tiene {len(spaces)}."
        if not allow_partial:
            raise ValueError(msg + " Corrija el mapeo o use --allow-partial para asignar solo los primeros que coincidan.")
        notes.append(msg + " Se asignan solo los primeros que coinciden.")
    updates = []
    for (space_id, _data), prop in zip(spaces, proposals):
        poly = [{"x": round(p["x"], 5), "y": round(p["y"], 5)} for p in prop["polygon"]]
        payload = {
            "polygon": poly,
            "roi": bounding_roi(poly),
            "mappingStatus": "confirmed" if confirm else "proposed",
            "lastUpdated": now,
        }
        if camera_id:
            payload["cameraId"] = camera_id
        updates.append((space_id, payload))
    low = [i + 1 for i, p in enumerate(proposals) if p.get("needsReview")]
    if low and confirm:
        notes.append(f"Se confirman {len(low)} espacio(s) marcados 'por revisar' (#{', #'.join(map(str, low[:10]))}…): revíselos en la app.")
    return updates, notes


def main(argv=None) -> int:
    p = argparse.ArgumentParser(description="Guarda en Firestore el mapeo propuesto por analyze.py")
    p.add_argument("--mapping", required=True)
    p.add_argument("--lane-id", required=True)
    p.add_argument("--camera-id")
    p.add_argument("--confirm", action="store_true", help="marcar como confirmado (por defecto: propuesto)")
    p.add_argument("--allow-partial", action="store_true")
    p.add_argument("--apply", action="store_true", help="escribir de verdad (sin esto solo simula)")
    p.add_argument("--credentials", default=str(Path(__file__).resolve().parent / "serviceAccountKey.json"))
    args = p.parse_args(argv)

    try:
        mapping = load_mapping(args.mapping)
    except (OSError, ValueError, json.JSONDecodeError) as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2

    import firebase_admin  # noqa: PLC0415
    from firebase_admin import credentials, firestore  # noqa: PLC0415
    from google.cloud.firestore_v1.base_query import FieldFilter  # noqa: PLC0415

    cred = Path(args.credentials)
    if not cred.exists():
        print(f"ERROR: no se encontró {cred} (ver README, paso 3).", file=sys.stderr)
        return 2
    firebase_admin.initialize_app(credentials.Certificate(str(cred)))
    db = firestore.client()

    docs = db.collection("spaces").where(filter=FieldFilter("laneId", "==", args.lane_id)).stream()
    spaces = sorted(((d.id, d.to_dict()) for d in docs), key=lambda item: item[1].get("number", 0))
    if not spaces:
        print(f"ERROR: el carril '{args.lane_id}' no tiene espacios en Firestore.", file=sys.stderr)
        return 2

    try:
        updates, notes = build_updates(mapping, spaces, args.confirm, args.camera_id, args.allow_partial,
                                       datetime.now(timezone.utc).isoformat())
    except ValueError as error:
        print(f"ERROR: {error}", file=sys.stderr)
        return 2

    for note in notes:
        print(f"AVISO: {note}")
    for space_id, payload in updates:
        print(f"  {space_id}: {len(payload['polygon'])} puntos · {payload['mappingStatus']}")
    if not args.apply:
        print("\nSimulación: no se escribió nada. Añada --apply para guardar.")
        return 0

    batch = db.batch()
    for space_id, payload in updates:
        batch.update(db.collection("spaces").document(space_id), payload)
    batch.commit()
    print(f"\nGuardados {len(updates)} espacios en el carril {args.lane_id}. Abra la app → Cámaras → Mapeo para revisarlos.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
