"""
Prueba de extremo a extremo del motor en vivo (detect_live.py) con un video
sintético, un detector simulado y un Firestore falso que registra lo escrito.

    cd vision
    python test_live.py
"""

import tempfile
import types
import unittest
from pathlib import Path

import cv2
import numpy as np

import vision_core
import detect_live

W, H_ = 640, 360


def frame():
    img = np.full((H_, W, 3), 95, np.uint8)
    rng = np.random.default_rng(1)
    img = np.clip(img + rng.normal(0, 8, img.shape), 0, 255).astype(np.uint8)
    for x in range(40, 600, 80):
        cv2.line(img, (x, 80), (x, 260), (240, 240, 240), 4)
    cv2.putText(img, "TEXTURA", (200, 320), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (200, 200, 200), 3)
    return img


class Ref(str):
    def get(self):
        return types.SimpleNamespace(exists=True, to_dict=lambda: {"name": "Carril de prueba"})


class FakeBatch:
    def __init__(self, log): self.log = log
    def update(self, ref, payload): self.log.append((ref, payload))
    def commit(self): pass


class FakeDb:
    def __init__(self):
        self.writes = []
    def batch(self): return FakeBatch(self.writes)
    def collection(self, name):
        return types.SimpleNamespace(document=lambda i: Ref(f"{name}/{i}"))


class FakeDetector:
    uses_model_tracking = False
    kind = "vehicle"
    weights = "fake.pt"
    half = False
    last_ms = 5.0
    def __init__(self, *a, **k): pass
    def __call__(self, img):
        return [{"box": {"x": 130 / W, "y": 110 / H_, "w": 60 / W, "h": 120 / H_}, "confidence": 0.9}]


def fake_helpers(db, spaces):
    calls = {"heartbeat": 0, "history": 0, "state": []}
    helpers = types.SimpleNamespace(
        init_firestore=lambda path: db,
        SpaceCache=lambda d, lane: types.SimpleNamespace(spaces=lambda: spaces, status=lambda: "active"),
        set_camera_state=lambda *a, **k: calls["state"].append(a[2]),
        record_history=lambda *a, **k: calls.__setitem__("history", calls["history"] + 1),
        send_heartbeat=lambda *a, **k: calls.__setitem__("heartbeat", calls["heartbeat"] + 1),
        detect_misplaced=lambda *a, **k: [],
        report_misplaced=lambda *a, **k: 0,
    )
    return helpers, calls


class LiveEngine(unittest.TestCase):
    def run_video(self, seconds=9, detector=FakeDetector):
        vision_core.YoloDetector = detector
        tmp = tempfile.mkdtemp()
        path = str(Path(tmp) / "v.avi")
        vw = cv2.VideoWriter(path, cv2.VideoWriter_fourcc(*"MJPG"), 10, (W, H_))
        for _ in range(seconds * 10):
            vw.write(frame())
        vw.release()
        spaces = [(f"s{i}", {"label": f"A{i}", "number": i, "roi": {"x": (40 + i * 80 + 6) / W, "y": 90 / H_, "w": 68 / W, "h": 160 / H_}}) for i in range(4)]
        db = FakeDb()
        helpers, calls = fake_helpers(db, spaces)
        args = types.SimpleNamespace(
            source=path, lane_id="lane-test", camera_id="cam-test", model="fake", conf=0.25, imgsz=640, tiles=1, tracker="iou",
            max_fps=10.0, interval=1.0, heartbeat=60.0, heartbeat_camera=2.0, no_quality_check=False, display=False,
            window_width=960, credentials="x", angle_tolerance=25.0, unknown_after=60.0,
        )
        code = detect_live.run_polygons(args, helpers)
        return code, db, calls

    def test_writes_three_state_counts_without_inventing(self):
        code, db, calls = self.run_video()
        self.assertEqual(code, 0)
        space_writes = [p for ref, p in db.writes if str(ref).startswith("spaces/")]
        lane_writes = [p for ref, p in db.writes if str(ref).startswith("lanes/")]
        self.assertTrue(space_writes, "debería haber escrito espacios")
        # nada se escribe durante el calentamiento: la primera escritura ya trae estados definitivos
        self.assertTrue(all(p["detectedStatus"] in ("available", "occupied") for p in space_writes))
        last = lane_writes[-1]
        self.assertEqual(last["occupiedSpaces"], 1)
        self.assertEqual(last["availableSpaces"], 3)
        self.assertEqual(last["unknownSpaces"], 0)
        self.assertTrue(all(p["occupiedSpaces"] + p["availableSpaces"] <= 4 for p in lane_writes))
        # el cajón del auto (s1) quedó ocupado; sin escrituras inútiles (ChangeGate)
        occupied_ids = {str(ref) for ref, p in db.writes if p.get("status") == "occupied"}
        self.assertEqual(occupied_ids, {"spaces/s1"})
        self.assertLessEqual(len(lane_writes), 3)
        self.assertGreaterEqual(calls["heartbeat"], 1)
        self.assertEqual(calls["state"][-1], "offline")

    def test_lock_blocks_second_process(self):
        import contextlib
        import io
        import os

        from sources import SingleInstance

        lock = SingleInstance("lane-lane-test")
        lock.path.parent.mkdir(parents=True, exist_ok=True)
        lock.path.write_text(str(os.getppid()))  # "otro proceso" vivo
        try:
            with contextlib.redirect_stderr(io.StringIO()) as err:
                code, db, _ = self.run_video(seconds=2)
            self.assertEqual(code, 2)
            self.assertEqual(db.writes, [])
            self.assertIn("Ya hay otro proceso", err.getvalue())
        finally:
            lock.path.unlink(missing_ok=True)

    def test_unknown_not_written_before_threshold(self):
        class Blind(FakeDetector):
            def __call__(self, img):
                return []
        code, db, calls = self.run_video(detector=Blind)
        statuses = [p.get("status") for ref, p in db.writes if str(ref).startswith("spaces/")]
        self.assertNotIn("unknown", statuses)


if __name__ == "__main__":
    unittest.main()
