"""
Motor en vivo por polígonos (lo usa detect.py con --engine polygons, el valor por defecto).

Une la tubería compartida (pipeline.py: calidad → movimiento de cámara → detección →
seguimiento → ocupación por polígono con 3 estados) con Firestore. Escribe en las
MISMAS colecciones de siempre (spaces, lanes, occupancyHistory, cameras): no crea
colecciones nuevas.
"""

import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import cv2

from parking_tracker import DwellSetting, ParkingTracker, report_items, touches_edge
from secret_store import redact
from space_views import STATE_TO_STATUS, fuse, lane_counts, view_for
from stability import ChangeGate, LatestFrameReader, RateLimiter


def _geometry_signature(spaces):
    import json  # noqa: PLC0415

    return tuple((sid, json.dumps(d.get("polygon") or d.get("roi"), sort_keys=True)) for sid, d in spaces)


def write_states(db, lane_id, spaces, statuses, unknown_since, lane_status, now, now_ts, unknown_after,
                 camera_id=None, all_spaces=None):
    """Escribe espacio por espacio con tres estados. Reglas:

    - libre / ocupado: se escribe como siempre (`available` / `occupied`).
    - indeterminado: NO se pisa el último estado confiable; solo si lleva más de
      `unknown_after` s se marca `unknown` para que el mapa no muestre un dato viejo.
    - Los contadores del carril excluyen los indeterminados persistentes.
    - Varias cámaras: se guarda la lectura de ESTA cámara en `observations.<cámara>` y el estado
      del cajón sale de fusionarla con las lecturas recientes de las demás (space_views.fuse).
      Los contadores se recalculan con TODOS los cajones del carril, no solo los de esta cámara.
    """
    manual_mode = lane_status in ("contingency", "inactive", "maintenance")
    batch = db.batch()
    now_ms = now_ts * 1000
    written = {}
    for sid, data in spaces:
        st = statuses.get(sid)
        if st is None:
            continue
        if st.state == "unknown":
            since = unknown_since.setdefault(sid, now_ts)
            if now_ts - since < unknown_after:
                continue  # indeterminado reciente: no se pisa el último estado confiable
        else:
            unknown_since.pop(sid, None)

        state, confidence, reason = st.state, st.confidence, st.reason
        payload = {}
        if camera_id:
            mine = {"state": st.state, "confidence": st.confidence, "reason": st.reason, "atMs": now_ms}
            payload[f"observations.{camera_id}"] = mine
            state, confidence, reason = fuse({**(data.get("observations") or {}), camera_id: mine}, now_ms)
        status = STATE_TO_STATUS[state]
        payload.update({"confidence": confidence, "statusReason": reason})
        if status != "unknown":
            payload["detectedStatus"] = status
        if not manual_mode:
            payload.update({"status": status, "source": "vision", "isManualOverride": False, "lastUpdated": now})
            written[sid] = status
        batch.update(db.collection("spaces").document(sid), payload)

    counts = lane_counts(all_spaces if all_spaces is not None else spaces, written)
    occupied, free, unknown_persist = counts["occupied"], counts["available"], counts["unknown"]
    if not manual_mode:
        batch.update(
            db.collection("lanes").document(lane_id),
            {
                "occupiedSpaces": occupied,
                "availableSpaces": free,
                "unknownSpaces": unknown_persist,
                "totalSpaces": counts["total"],
                "updatedAt": now,
            },
        )
    batch.commit()
    return occupied, free, unknown_persist, manual_mode


def run_polygons(args, H):
    """Cámara en vivo / video con la tubería compartida. `H` = módulo detect (acceso a Firestore y utilidades)."""
    from occupancy_engine import EngineConfig  # noqa: PLC0415
    from pipeline import VisionPipeline, draw_result  # noqa: PLC0415
    from sources import SingleInstance  # noqa: PLC0415
    from vision_core import YoloDetector  # noqa: PLC0415

    lock = SingleInstance(f"lane-{args.lane_id}")
    if not lock.acquire():
        print(
            f"Ya hay otro proceso detectando el carril '{args.lane_id}'. Ciérrelo antes de iniciar uno nuevo "
            "(dos procesos duplicarían escrituras y pelearían por la cámara).",
            file=sys.stderr,
        )
        return 2

    detector = None
    reader = None
    db = None
    try:
        detector = YoloDetector(args.model, conf=args.conf, imgsz=args.imgsz, tiles=args.tiles, tracker=args.tracker, aerial=getattr(args, "aerial", False))
        if detector.kind == "occupancy":
            print("Los modelos de ocupación directa usan el motor clásico: se usa --engine legacy.", file=sys.stderr)
            return 2
        db = H.init_firestore(args.credentials)
        cache = H.SpaceCache(db, args.lane_id)
        lane_doc = db.collection("lanes").document(args.lane_id).get()
        lane_name = (lane_doc.to_dict() or {}).get("name", "") if lane_doc.exists else ""

        is_file = Path(str(args.source)).is_file()
        open_source = getattr(H, "open_source", lambda a: a.source)
        reader = LatestFrameReader(open_source(args), is_file=is_file).start()
        limiter = RateLimiter(args.max_fps)
        gate = ChangeGate(max_silence_s=args.heartbeat)

        print(
            f"Modelo: {detector.weights} ({detector.kind}){' · GPU' if detector.half else ' · CPU'} · imgsz {args.imgsz} · "
            f"mosaicos {args.tiles} · seguimiento {args.tracker}\n"
            f"Carril: {args.lane_id} ({lane_name or 'sin nombre'}) — escritura cada {args.interval}s · máx. {args.max_fps} fps\n"
            "Ctrl+C para salir.\n"
        )

        waited = 0.0
        while not reader.read()[0] and waited < 15 and not reader.ended:
            time.sleep(0.2)
            waited += 0.2
        if not reader.read()[0]:
            print(
                f"No se pudo leer video de la fuente: {redact(args.source)}\n"
                "Revisa que la cámara esté encendida y en la misma red, o prueba con --source parking_test.mp4",
                file=sys.stderr,
            )
            return 2

        pipeline = None
        geometry = None
        spaces = []
        last_seq = -1
        last_cycle = 0.0
        last_heartbeat = 0.0
        last_ok = time.time()
        moved_reported = False
        stale_reported = False
        unknown_since = {}
        # Mal estacionado tras N minutos quieto (misplacedDwellMinutes de la app o --dwell-minutes)
        parking = ParkingTracker()
        dwell = DwellSetting(getattr(args, "dwell_minutes", None))
        window_ready = False
        write_errors = 0
        frames_done = 0
        latency = 0.0
        started = time.perf_counter()
        window_name = "Deteccion de ocupacion - presiona q para salir"

        while True:
            if reader.ended:
                print("Fin del video.")
                break
            ok, frame, seq = reader.read()
            now_ts = time.time()

            if ok and seq != last_seq and limiter.ready():
                last_seq = seq
                last_ok = now_ts
                stale_reported = False
                height, width = frame.shape[:2]

                # Solo los cajones que ESTA cámara ve (vista principal o adicional): ver space_views.py
                all_spaces = cache.spaces()
                spaces = [
                    (sid, {**{k: v for k, v in d.items() if k not in ("roi", "polygon")}, **view_for(d, args.camera_id)})
                    for sid, d in all_spaces if view_for(d, args.camera_id)
                ]
                signature = (_geometry_signature(spaces), width, height)
                if pipeline is None or signature != geometry:
                    pipeline = VisionPipeline(
                        detector, [{"id": sid, **{k: d[k] for k in ("polygon", "roi") if k in d}} for sid, d in spaces],
                        (width, height), use_external_ids=detector.uses_model_tracking,
                        check_quality=not args.no_quality_check,
                        # Vista cenital (--aerial): la huella es toda la caja y no hay oclusión
                        config=EngineConfig(top_down=True) if getattr(args, "aerial", False) else None,
                    )
                    geometry = signature
                    print(f"[{time.strftime('%H:%M:%S')}] Geometría cargada: {len(pipeline.polygons)} espacio(s) mapeado(s).")

                if not pipeline.polygons:
                    time.sleep(0.5)
                    if now_ts - last_cycle >= args.interval:
                        last_cycle = now_ts
                        print("Este carril no tiene espacios mapeados. En la app: Cámaras → Mapeo de espacios (o 'Mapear automáticamente').")
                    continue

                result = pipeline.process(frame, now=now_ts)
                frames_done += 1
                latency = detector.last_ms
                if result.camera_moved:
                    parking.reset()
                elif result.ok and not result.discarded:
                    parking.update(now_ts, [
                        {**d, "edge": touches_edge(d["box"]), "payload": frame} for d in result.detections
                    ])
                if result.camera_moved and not moved_reported:
                    moved_reported = True
                    print(f"[{time.strftime('%H:%M:%S')}] La cámara se movió: espacios indeterminados hasta que vuelva a su posición o se remapeen.")
                    H.set_camera_state(db, args.camera_id, "degraded", "La cámara se movió: remapear los espacios",
                                     datetime.now(timezone.utc).isoformat())
                elif not result.camera_moved and moved_reported:
                    moved_reported = False
                    H.set_camera_state(db, args.camera_id, "online", "Detección activa", datetime.now(timezone.utc).isoformat())

                if args.display:
                    shown = draw_result(frame, pipeline, result, {sid: d.get("label", "") for sid, d in spaces})
                    if not window_ready:
                        cv2.namedWindow(window_name, cv2.WINDOW_NORMAL)
                        cv2.resizeWindow(window_name, args.window_width, int(height * args.window_width / width))
                        window_ready = True
                    cv2.imshow(window_name, shown)
                    if cv2.waitKey(1) & 0xFF == ord("q"):
                        break
            else:
                if args.display and cv2.waitKey(10) & 0xFF == ord("q"):
                    break
                time.sleep(0.005)
                # Cámara muda: tras 30 s sin imagen nueva los estados se vuelven indeterminados
                if pipeline is not None and now_ts - last_ok > 30 and not stale_reported:
                    stale_reported = True
                    pipeline.engine.invalidate(now_ts, "sin imagen reciente")
                    print(f"[{time.strftime('%H:%M:%S')}] Sin imagen de la cámara hace más de 30 s: estados indeterminados.")

            if pipeline is None or not pipeline.polygons or now_ts - last_cycle < args.interval:
                continue
            last_cycle = now_ts

            statuses = pipeline.engine.statuses()
            if not statuses or frames_done == 0 or pipeline.warming_up(now_ts):
                continue

            now_dt = datetime.now(timezone.utc)
            now = now_dt.isoformat()
            try:
                stable = {}
                for sid, st in statuses.items():
                    stable[f"{sid}:occ"] = (st.state == "occupied",)
                    stable[f"{sid}:unk"] = (st.state == "unknown",)
                if gate.should_write(stable):
                    occupied, free, unknown_n, manual = write_states(
                        db, args.lane_id, spaces, statuses, unknown_since, cache.status(), now, now_ts, args.unknown_after,
                        camera_id=args.camera_id, all_spaces=cache.spaces(),
                    )
                    H.record_history(db, args.lane_id, occupied, len(statuses), now_dt)
                    print(
                        f"[{time.strftime('%H:%M:%S')}] {occupied} ocupados · {free} libres · "
                        f"{len(statuses) - occupied - free} indeterminados (de {len(statuses)})"
                        f"{' [contingencia: solo se guarda lo detectado]' if manual else ''}"
                    )

                # Mal estacionado: solo autos quietos N minutos, una vez por auto, con captura
                rois = [(sid, d["roi"]) for sid, d in spaces if isinstance(d.get("roi"), dict)]
                if rois:
                    dwell.refresh(db, now_ts)
                    found = parking.collect_misplaced(
                        rois, dwell.seconds, lambda r, dets: H.detect_misplaced(r, dets, args.angle_tolerance),
                    )
                    if found:
                        labels = {sid: d.get("label", "") for sid, d in spaces}
                        created = H.report_misplaced(db, args.lane_id, lane_name, args.camera_id, report_items(found), labels, now)
                        if created:
                            print(f"  {created} reporte(s) de mal estacionamiento (quietos ≥ {dwell.minutes:g} min)")

                if now_ts - last_heartbeat >= args.heartbeat_camera:
                    elapsed = max(1e-6, time.perf_counter() - started)
                    H.send_heartbeat(
                        db, args.camera_id, frames_done / elapsed, latency, frames_done, len(statuses), now,
                        model_name=detector.weights, discarded=pipeline.discarded, reconnects=reader.reconnects,
                    )
                    last_heartbeat = now_ts
                write_errors = 0
            except Exception as error:  # noqa: BLE001 - un fallo de red/Firestore no debe cerrar el detector
                write_errors += 1
                print(f"[{time.strftime('%H:%M:%S')}] Error al escribir en Firestore ({write_errors}): {error}", file=sys.stderr)
                if write_errors >= 10:
                    print("Demasiados errores seguidos; se detiene para no dejar datos inconsistentes.", file=sys.stderr)
                    break
                time.sleep(min(30, 2 ** write_errors))
    except KeyboardInterrupt:
        print("\nDetenido por el usuario.")
    finally:
        if db is not None:
            H.set_camera_state(db, args.camera_id, "offline", "Detector detenido", datetime.now(timezone.utc).isoformat())
        if reader is not None:
            reader.stop()
        if args.display:
            cv2.destroyAllWindows()
        lock.release()
    return 0
