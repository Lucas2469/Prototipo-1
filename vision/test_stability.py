"""
Pruebas de stability.py y de las métricas de evaluate.py. No necesitan cámara,
modelo ni Firebase.

    cd vision
    python test_stability.py
"""

import time
import unittest

from stability import (
    ChangeGate,
    LatestFrameReader,
    OccupancySmoother,
    RateLimiter,
    filter_detections,
    is_implausible_count,
)
from evaluate import confusion, metrics, split_calibration_validation, diagnose


def det(x, y, w, h, conf=0.8):
    return {"confidence": conf, "box": {"x": x, "y": y, "w": w, "h": h}}


class FilterTests(unittest.TestCase):
    def test_keeps_normal_vehicle(self):
        kept, dropped = filter_detections([det(0.1, 0.1, 0.1, 0.08)])
        self.assertEqual(len(kept), 1)
        self.assertEqual(dropped, 0)

    def test_drops_tiny_huge_and_deformed(self):
        kept, dropped = filter_detections(
            [det(0.1, 0.1, 0.005, 0.005), det(0, 0, 0.95, 0.95), det(0.2, 0.2, 0.6, 0.05)]
        )
        self.assertEqual(kept, [])
        self.assertEqual(dropped, 3)

    def test_dedupes_overlapping_keeps_most_confident(self):
        kept, dropped = filter_detections(
            [det(0.1, 0.1, 0.1, 0.08, 0.6), det(0.101, 0.1, 0.1, 0.08, 0.9)]
        )
        self.assertEqual(len(kept), 1)
        self.assertEqual(kept[0]["confidence"], 0.9)
        self.assertEqual(dropped, 1)

    def test_implausible_count(self):
        self.assertFalse(is_implausible_count(10, 5))
        self.assertTrue(is_implausible_count(40, 5))
        self.assertFalse(is_implausible_count(8, 2))  # el piso protege carriles chicos


class SmootherTests(unittest.TestCase):
    def test_first_reading_is_accepted(self):
        s = OccupancySmoother()
        self.assertEqual(s.update({"a": (True, 0.9)})["a"][0], True)

    def test_single_flicker_is_ignored(self):
        s = OccupancySmoother(confirm_occupied=2, confirm_free=4)
        s.update({"a": (True, 0.9)})
        for _ in range(3):  # menos que confirm_free
            self.assertTrue(s.update({"a": (False, 0.9)})["a"][0])
        s.update({"a": (True, 0.9)})  # vuelve: borra los votos
        for _ in range(3):
            self.assertTrue(s.update({"a": (False, 0.9)})["a"][0])

    def test_confirmed_change_applies(self):
        s = OccupancySmoother(confirm_occupied=2, confirm_free=3)
        s.update({"a": (False, 0.9)})
        self.assertFalse(s.update({"a": (True, 0.9)})["a"][0])
        self.assertTrue(s.update({"a": (True, 0.9)})["a"][0])
        outcomes = [s.update({"a": (False, 0.9)})["a"][0] for _ in range(3)]
        self.assertEqual(outcomes, [True, True, False])

    def test_pending_change_lowers_confidence(self):
        s = OccupancySmoother(confirm_occupied=3)
        s.update({"a": (False, 0.95)})
        self.assertLessEqual(s.update({"a": (True, 0.95)})["a"][1], 0.6)

    def test_removed_space_is_forgotten(self):
        s = OccupancySmoother()
        s.update({"a": (True, 0.9), "b": (False, 0.9)})
        s.update({"a": (True, 0.9)})
        self.assertEqual(s.update({"b": (True, 0.9)})["b"][0], True)


class GateTests(unittest.TestCase):
    def test_writes_on_change_and_heartbeat_only(self):
        g = ChangeGate(max_silence_s=60)
        a = {"a": (True, 0.9)}
        self.assertTrue(g.should_write(a, now=0))
        self.assertFalse(g.should_write(a, now=10))
        self.assertTrue(g.should_write({"a": (False, 0.9)}, now=11))
        self.assertTrue(g.should_write({"a": (False, 0.9)}, now=80))

    def test_confidence_change_alone_does_not_write(self):
        g = ChangeGate()
        g.should_write({"a": (True, 0.9)}, now=0)
        self.assertFalse(g.should_write({"a": (True, 0.7)}, now=5))


class RateLimiterTests(unittest.TestCase):
    def test_limits_rate(self):
        r = RateLimiter(max_fps=2)
        self.assertTrue(r.ready(now=10.0))
        self.assertFalse(r.ready(now=10.2))
        self.assertTrue(r.ready(now=10.6))


class FakeCap:
    def __init__(self, frames, opened=True):
        self.frames = list(frames)
        self.opened = opened

    def isOpened(self):
        return self.opened

    def read(self):
        if self.frames:
            return True, self.frames.pop(0)
        return False, None

    def get(self, _):
        return 0

    def release(self):
        pass


class ReaderTests(unittest.TestCase):
    def test_file_reader_ends_and_keeps_last_frame(self):
        reader = LatestFrameReader("x.mp4", is_file=True, open_fn=lambda _: FakeCap(["f1", "f2", "f3"])).start()
        deadline = time.time() + 2
        while not reader.ended and time.time() < deadline:
            time.sleep(0.01)
        ok, frame, seq = reader.read()
        reader.stop()
        self.assertTrue(reader.ended)
        self.assertTrue(ok)
        self.assertEqual(frame, "f3")
        self.assertEqual(seq, 3)

    def test_stream_reader_reconnects(self):
        opens = {"n": 0}

        def open_fn(_):
            opens["n"] += 1
            return FakeCap(["a"]) if opens["n"] >= 2 else FakeCap([], opened=False)

        reader = LatestFrameReader("rtsp://x", is_file=False, max_backoff_s=0.05, open_fn=open_fn)
        reader.start()
        deadline = time.time() + 5
        while reader.read()[0] is False and time.time() < deadline:
            time.sleep(0.02)
        reader.stop()
        self.assertTrue(reader.read()[0])
        self.assertGreaterEqual(reader.reconnects, 1)


class MetricsTests(unittest.TestCase):
    def test_confusion_and_metrics(self):
        truth = {("t1", "a"): True, ("t1", "b"): False, ("t2", "a"): True, ("t2", "b"): False}
        pred = {("t1", "a"): True, ("t1", "b"): True, ("t2", "a"): False, ("t2", "b"): False}
        c = confusion(truth, pred)
        self.assertEqual((c["tp"], c["fp"], c["fn"], c["tn"]), (1, 1, 1, 1))
        m = metrics(c)
        self.assertAlmostEqual(m["precision"], 0.5)
        self.assertAlmostEqual(m["recall"], 0.5)
        self.assertAlmostEqual(m["f1"], 0.5)
        self.assertAlmostEqual(m["accuracy"], 0.5)

    def test_metrics_empty_is_safe(self):
        m = metrics({"tp": 0, "fp": 0, "fn": 0, "tn": 0})
        self.assertEqual(m["f1"], 0.0)

    def test_split_is_contiguous_not_shuffled(self):
        times = list(range(10))
        cal, val = split_calibration_validation(times, 0.7)
        self.assertEqual(cal, [0, 1, 2, 3, 4, 5, 6])
        self.assertEqual(val, [7, 8, 9])

    def test_diagnosis(self):
        self.assertIn("sobreajuste", diagnose(0.95, 0.70).lower())
        self.assertIn("subajuste", diagnose(0.5, 0.5).lower())
        self.assertIn("equilibrado", diagnose(0.9, 0.88).lower())


if __name__ == "__main__":
    unittest.main(verbosity=2)
