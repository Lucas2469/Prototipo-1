"""
Pruebas de parking_tracker.py (mal estacionado tras N minutos quieto) y de su uso
en detect.py / detect_live.py. No necesitan cámara, modelo ni Firebase.

    cd vision
    python test_parking_tracker.py
"""

import sys
import types
import unittest

import numpy as np

import parking_tracker as pt
from parking_tracker import DwellSetting, ParkingTracker, crop_evidence, report_items, touches_edge


def _import_detect():
    """detect.py sin ultralytics ni firebase instalados (solo se usan sus funciones puras)."""
    stubs = {
        "ultralytics": types.SimpleNamespace(YOLO=object),
        "firebase_admin": types.SimpleNamespace(credentials=None, firestore=None, initialize_app=None),
        "google": types.ModuleType("google"),
        "google.cloud": types.ModuleType("google.cloud"),
        "google.cloud.firestore_v1": types.ModuleType("google.cloud.firestore_v1"),
        "google.cloud.firestore_v1.base_query": types.SimpleNamespace(FieldFilter=object),
    }
    for name, module in stubs.items():
        sys.modules.setdefault(name, module)
    import detect  # noqa: PLC0415

    return detect


detect = _import_detect()

MIN = 60.0
# Dos cajones lado a lado (coordenadas 0–1)
ROIS = [("s1", {"x": 0.20, "y": 0.30, "w": 0.10, "h": 0.25}), ("s2", {"x": 0.30, "y": 0.30, "w": 0.10, "h": 0.25})]
GOOD = {"x": 0.21, "y": 0.31, "w": 0.08, "h": 0.22}        # bien dentro de s1
STRADDLE = {"x": 0.25, "y": 0.31, "w": 0.09, "h": 0.22}    # ocupa s1 y s2


def judge(rois, dets):
    return detect.detect_misplaced(rois, dets, 25.0)


def obs(box, conf=0.9, **extra):
    return {"box": dict(box), "confidence": conf, **extra}


def shifted(box, dx):
    return {**box, "x": box["x"] + dx}


def run(tracker, box_at, seconds, step=1.0, start=0.0, dwell_s=3 * MIN, rois=ROIS):
    """Avanza el tiempo en pasos de `step` s; devuelve todo lo reportado."""
    found = []
    t = start
    while t <= start + seconds:
        box = box_at(t)
        tracker.update(t, [obs(box)] if box else [])
        found += tracker.collect_misplaced(rois, dwell_s, judge)
        t += step
    return found


class DwellRule(unittest.TestCase):
    def test_not_reported_before_dwell(self):
        tracker = ParkingTracker()
        found = run(tracker, lambda t: STRADDLE, seconds=2.5 * MIN)
        self.assertEqual(found, [])

    def test_reported_once_after_dwell_with_confirmation(self):
        tracker = ParkingTracker()
        reported_at = []
        for t in range(0, 5 * 60 + 1):
            tracker.update(float(t), [obs(STRADDLE)])
            for track, finding in tracker.collect_misplaced(ROIS, 3 * MIN, judge):
                reported_at.append((t, track.stationary_minutes, finding[1]))
        self.assertEqual(len(reported_at), 1)
        t, minutes, kind = reported_at[0]
        self.assertEqual(kind, "double_occupancy")
        # 3 min quieto + 3 lecturas seguidas mal puesto (no antes, no mucho después)
        self.assertGreaterEqual(t, 180)
        self.assertLessEqual(t, 183)
        self.assertEqual(minutes, 3.0)

    def test_well_parked_never_reported(self):
        tracker = ParkingTracker()
        self.assertEqual(run(tracker, lambda t: GOOD, seconds=10 * MIN), [])

    def test_moving_car_resets_clock(self):
        tracker = ParkingTracker()
        # se mueve medio auto cada 2 min: nunca llega a 3 min quieto
        found = run(tracker, lambda t: shifted(STRADDLE, 0.05 * int(t // 120)), seconds=8 * MIN)
        self.assertEqual(found, [])

    def test_small_jitter_still_counts_as_still(self):
        tracker = ParkingTracker()
        jitter = lambda t: shifted(STRADDLE, 0.004 if int(t) % 2 else 0.0)  # noqa: E731 (ruido de la detección)
        self.assertEqual(len(run(tracker, jitter, seconds=4 * MIN)), 1)

    def test_reported_again_only_after_moving(self):
        tracker = ParkingTracker()
        first = run(tracker, lambda t: STRADDLE, seconds=4 * MIN)
        self.assertEqual(len(first), 1)
        # se queda: no repite
        self.assertEqual(run(tracker, lambda t: STRADDLE, seconds=10 * MIN, start=4 * MIN + 1), [])
        # se mueve (sigue mal puesto en otro lado) y vuelve a quedarse quieto: nuevo reporte
        other = {**STRADDLE, "y": 0.36}  # se movió más de 0.3 del lado del auto y sigue en dos cajones
        again = run(tracker, lambda t: other, seconds=4 * MIN, start=14 * MIN + 2)
        self.assertEqual(len(again), 1)

    def test_custom_dwell(self):
        tracker = ParkingTracker()
        found = run(tracker, lambda t: STRADDLE, seconds=1.5 * MIN, dwell_s=1 * MIN)
        self.assertEqual(len(found), 1)

    def test_edge_car_not_judged(self):
        tracker = ParkingTracker()
        for t in range(0, 300):
            tracker.update(float(t), [obs(STRADDLE, edge=True)])
            self.assertEqual(tracker.collect_misplaced(ROIS, 3 * MIN, judge), [])

    def test_no_rois_no_reports(self):
        tracker = ParkingTracker()
        self.assertEqual(run(tracker, lambda t: STRADDLE, seconds=5 * MIN, rois=[]), [])

    def test_big_gap_does_not_jump_clock(self):
        tracker = ParkingTracker()
        tracker.update(0.0, [obs(STRADDLE)])
        tracker.update(500.0, [obs(STRADDLE)])  # p. ej. el PC estuvo dormido
        self.assertLessEqual(tracker.tracks[0].stationary_s, 5.0)


class NoDuplicates(unittest.TestCase):
    def test_lost_and_found_same_place_not_reported_twice(self):
        tracker = ParkingTracker()
        self.assertEqual(len(run(tracker, lambda t: STRADDLE, seconds=4 * MIN)), 1)
        # 30 s sin verlo (oclusión): el seguimiento lo olvida
        for t in range(241, 271):
            tracker.update(float(t), [])
        self.assertEqual(tracker.tracks, [])
        # reaparece en el mismo sitio y vuelve a cumplir los 3 min: es el mismo auto
        self.assertEqual(run(tracker, lambda t: STRADDLE, seconds=5 * MIN, start=271), [])

    def test_other_car_elsewhere_is_reported(self):
        tracker = ParkingTracker()
        self.assertEqual(len(run(tracker, lambda t: STRADDLE, seconds=4 * MIN)), 1)
        rois = ROIS + [("s3", {"x": 0.60, "y": 0.30, "w": 0.10, "h": 0.25}), ("s4", {"x": 0.70, "y": 0.30, "w": 0.10, "h": 0.25})]
        far = {"x": 0.65, "y": 0.31, "w": 0.09, "h": 0.22}
        tracker2_found = []
        for t in range(241, 241 + 300):
            tracker.update(float(t), [obs(STRADDLE), obs(far)])
            tracker2_found += tracker.collect_misplaced(rois, 3 * MIN, judge)
        self.assertEqual(len(tracker2_found), 1)
        self.assertEqual(tracker2_found[0][1][0], "s3")

    def test_hidden_zone_keeps_track(self):
        tracker = ParkingTracker()
        run(tracker, lambda t: STRADDLE, seconds=60)
        # la cámara mira a otro lado 60 s: no se olvida el auto
        for t in range(61, 121):
            tracker.update(float(t), [], is_observed=lambda box: False)
        self.assertEqual(len(tracker.tracks), 1)

    def test_camera_moved_reset(self):
        tracker = ParkingTracker()
        run(tracker, lambda t: STRADDLE, seconds=60)
        tracker.reset()
        self.assertEqual(tracker.tracks, [])


class Helpers(unittest.TestCase):
    def test_touches_edge(self):
        self.assertTrue(touches_edge({"x": 0.0, "y": 0.4, "w": 0.1, "h": 0.1}))
        self.assertTrue(touches_edge({"x": 0.5, "y": 0.4, "w": 0.5, "h": 0.1}))
        self.assertFalse(touches_edge(STRADDLE))

    def test_crop_evidence_is_small_jpeg(self):
        frame = np.full((1080, 1920, 3), 120, np.uint8)
        url = crop_evidence(frame, {"x": 0.3, "y": 0.3, "w": 0.3, "h": 0.3})
        self.assertTrue(url.startswith("data:image/jpeg;base64,"))
        import base64

        import cv2

        raw = base64.b64decode(url.split(",", 1)[1])
        image = cv2.imdecode(np.frombuffer(raw, np.uint8), cv2.IMREAD_COLOR)
        self.assertLessEqual(image.shape[1], 520)
        self.assertLess(len(url), pt.MAX_IMAGE_CHARS)

    def test_crop_without_frame(self):
        self.assertIsNone(crop_evidence(None, STRADDLE))

    def test_report_items(self):
        tracker = ParkingTracker()
        frame = np.zeros((360, 640, 3), np.uint8)
        items = []
        for t in range(0, 240):
            tracker.update(float(t), [obs(STRADDLE, payload=frame)])
            items += report_items(tracker.collect_misplaced(ROIS, 3 * MIN, judge))
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["space_id"], "s1")
        self.assertEqual(items[0]["type"], "double_occupancy")
        self.assertEqual(items[0]["stationary_minutes"], 3.0)
        self.assertTrue(items[0]["image_url"].startswith("data:image/jpeg"))


class FakeSnap:
    def __init__(self, data, exists=True):
        self._data, self.exists = data, exists

    def to_dict(self):
        return self._data


class SettingsDb:
    def __init__(self, data=None, exists=True, fail=False):
        self.data, self.exists, self.fail, self.reads, self.path = data, exists, fail, 0, None

    def collection(self, name):
        db = self

        class Col:
            def document(self, doc_id):
                db.path = f"{name}/{doc_id}"

                class Doc:
                    def get(self):
                        db.reads += 1
                        if db.fail:
                            raise RuntimeError("sin red")
                        return FakeSnap(db.data, db.exists)

                return Doc()

        return Col()


class DwellSettingTests(unittest.TestCase):
    def test_reads_app_setting(self):
        db = SettingsDb({"misplacedDwellMinutes": 5})
        dwell = DwellSetting()
        self.assertEqual(dwell.refresh(db, 0.0), 5.0)
        self.assertEqual(db.path, "settings/system")
        self.assertEqual(dwell.seconds, 300.0)

    def test_default_and_minimum(self):
        self.assertEqual(DwellSetting().refresh(SettingsDb({}), 0.0), 3.0)
        self.assertEqual(DwellSetting().refresh(SettingsDb(None, exists=False), 0.0), 3.0)
        self.assertEqual(DwellSetting().refresh(SettingsDb({"misplacedDwellMinutes": 0.1}), 0.0), 0.5)
        self.assertEqual(DwellSetting().refresh(SettingsDb({"misplacedDwellMinutes": "x"}), 0.0), 3.0)

    def test_cached_and_refreshed_every_minute(self):
        db = SettingsDb({"misplacedDwellMinutes": 4})
        dwell = DwellSetting()
        dwell.refresh(db, 0.0)
        db.data = {"misplacedDwellMinutes": 7}
        self.assertEqual(dwell.refresh(db, 30.0), 4.0)
        self.assertEqual(dwell.refresh(db, 61.0), 7.0)
        self.assertEqual(db.reads, 2)

    def test_override_and_network_failure(self):
        db = SettingsDb({"misplacedDwellMinutes": 4})
        self.assertEqual(DwellSetting(10).refresh(db, 0.0), 10.0)
        self.assertEqual(db.reads, 0)
        failing = DwellSettingTests._failing()
        self.assertEqual(DwellSetting().refresh(failing, 0.0), 3.0)

    @staticmethod
    def _failing():
        return SettingsDb(fail=True)


class FakeFirestore:
    def __init__(self):
        self.added = []

    def collection(self, name):
        log = self.added
        return types.SimpleNamespace(add=lambda data: log.append((name, data)))


class ReportWrite(unittest.TestCase):
    def test_report_includes_evidence_and_minutes(self):
        db = FakeFirestore()
        items = [{"space_id": "s1", "type": "double_occupancy", "confidence": 0.876, "angle_delta": None,
                  "stationary_minutes": 3.2, "image_url": "data:image/jpeg;base64,AAA"}]
        created = detect.report_misplaced(db, "lane-1", "Carril 1", "cam-1", items, {"s1": "A1"}, "2026-10-19T00:00:00Z")
        self.assertEqual(created, 1)
        (col1, report), (col2, notice) = db.added
        self.assertEqual(col1, "misplacedReports")
        self.assertEqual(report["stationaryMinutes"], 3.2)
        self.assertEqual(report["imageUrl"], "data:image/jpeg;base64,AAA")
        self.assertEqual(report["spaceLabel"], "A1")
        self.assertEqual(report["confidence"], 0.88)
        self.assertNotIn("angleDeltaDeg", report)
        self.assertEqual(col2, "notifications")
        self.assertEqual(notice["audience"], "admins")
        self.assertIn("3.2 min sin moverse", notice["message"])

    def test_no_items_no_writes(self):
        db = FakeFirestore()
        self.assertEqual(detect.report_misplaced(db, "l", "", None, [], {}, "now"), 0)
        self.assertEqual(db.added, [])

    def test_no_cooldown_constant_left(self):
        self.assertFalse(hasattr(detect, "MISPLACED_COOLDOWN_S"))


class LiveEngineDwell(unittest.TestCase):
    """detect_live con un video sintético: un auto atravesado en dos cajones se reporta
    una sola vez tras el tiempo quieto pedido, con captura."""

    def test_reports_once_after_dwell(self):
        import tempfile  # noqa: PLC0415
        from pathlib import Path  # noqa: PLC0415

        import cv2  # noqa: PLC0415

        import detect_live  # noqa: PLC0415
        import test_live  # noqa: PLC0415
        import vision_core  # noqa: PLC0415

        W, H = test_live.W, test_live.H_

        class Straddler(test_live.FakeDetector):
            def __call__(self, img):
                return [{"box": {"x": 160 / W, "y": 110 / H, "w": 60 / W, "h": 120 / H}, "confidence": 0.9}]

        path = str(Path(tempfile.mkdtemp()) / "v.avi")
        writer = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"MJPG"), 10, (W, H))
        for _ in range(12 * 10):
            writer.write(test_live.frame())
        writer.release()
        spaces = [(f"s{i}", {"label": f"A{i}", "number": i, "roi": {"x": (40 + i * 80 + 6) / W, "y": 90 / H, "w": 68 / W, "h": 160 / H}}) for i in range(4)]
        helpers, _calls = test_live.fake_helpers(test_live.FakeDb(), spaces)
        reports = []
        helpers.detect_misplaced = detect.detect_misplaced
        helpers.report_misplaced = lambda db, lane, name, cam, items, labels, now: reports.extend(items) or len(items)
        args = types.SimpleNamespace(
            source=path, lane_id="lane-dwell", camera_id="cam-test", model="fake", conf=0.25, imgsz=640, tiles=1, tracker="iou",
            max_fps=10.0, interval=1.0, heartbeat=60.0, heartbeat_camera=2.0, no_quality_check=False, display=False,
            window_width=960, credentials="x", angle_tolerance=25.0, unknown_after=60.0, dwell_minutes=2 / 60,
        )
        original_min, original_detector = pt.MIN_DWELL_MINUTES, vision_core.YoloDetector
        pt.MIN_DWELL_MINUTES = 0.01  # para no esperar 30 s reales en la prueba
        vision_core.YoloDetector = Straddler
        try:
            code = detect_live.run_polygons(args, helpers)
        finally:
            pt.MIN_DWELL_MINUTES = original_min
            vision_core.YoloDetector = original_detector
        self.assertEqual(code, 0)
        self.assertEqual(len(reports), 1, reports)
        self.assertEqual(reports[0]["type"], "outside_space")  # 57 % en A1 y 23 % en A2
        self.assertEqual(reports[0]["space_id"], "s1")
        self.assertTrue(reports[0]["image_url"].startswith("data:image/jpeg"))


if __name__ == "__main__":
    unittest.main()
