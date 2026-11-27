"""
Pruebas de varias cámaras sobre los mismos cajones (space_views.py y detect_live.write_states).
No necesitan cámara, modelo ni Firebase.

    cd vision
    python test_multicamera.py
"""

import types
import unittest

import detect_live
from occupancy_engine import SpaceStatus
from space_views import fuse, lane_counts, view_for

ROI_A = {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}
ROI_B = {"x": 0.5, "y": 0.5, "w": 0.2, "h": 0.2}
NOW = 1_000_000.0  # segundos


class Views(unittest.TestCase):
    def test_each_camera_uses_its_own_region(self):
        space = {"cameraId": "camA", "roi": ROI_A, "views": {"camB": {"roi": ROI_B}}}
        self.assertEqual(view_for(space, "camA"), {"roi": ROI_A})
        self.assertEqual(view_for(space, "camB"), {"roi": ROI_B})
        self.assertIsNone(view_for(space, "camC"))

    def test_unowned_space_is_for_any_camera(self):
        self.assertEqual(view_for({"roi": ROI_A}, "camX"), {"roi": ROI_A})
        self.assertIsNone(view_for({}, "camX"))
        self.assertEqual(view_for({"cameraId": "camA", "roi": ROI_A}, None), {"roi": ROI_A})


class Fusion(unittest.TestCase):
    def obs(self, state, age_s=0.0, conf=0.8):
        return {"state": state, "confidence": conf, "reason": state, "atMs": (NOW - age_s) * 1000}

    def test_occupied_wins(self):
        self.assertEqual(fuse({"a": self.obs("free"), "b": self.obs("occupied")}, NOW * 1000)[0], "occupied")

    def test_one_clear_view_resolves_occlusion(self):
        self.assertEqual(fuse({"a": self.obs("unknown"), "b": self.obs("free")}, NOW * 1000)[0], "free")

    def test_nobody_can_verify(self):
        self.assertEqual(fuse({"a": self.obs("unknown")}, NOW * 1000)[0], "unknown")
        self.assertEqual(fuse({}, NOW * 1000)[0], "unknown")

    def test_old_readings_ignored(self):
        self.assertEqual(fuse({"a": self.obs("occupied", age_s=600), "b": self.obs("free")}, NOW * 1000)[0], "free")

    def test_lane_counts_use_all_spaces(self):
        all_spaces = [("s1", {"status": "occupied"}), ("s2", {"status": "available"}), ("s3", {"status": "unknown"})]
        counts = lane_counts(all_spaces, {"s2": "occupied"})
        self.assertEqual(counts, {"occupied": 2, "available": 0, "unknown": 1, "total": 3})


class FakeBatch:
    def __init__(self, log):
        self.log = log

    def update(self, ref, payload):
        self.log.append((ref, payload))

    def commit(self):
        pass


class FakeDb:
    def __init__(self):
        self.writes = []

    def batch(self):
        return FakeBatch(self.writes)

    def collection(self, name):
        return types.SimpleNamespace(document=lambda i: f"{name}/{i}")


class WriteStates(unittest.TestCase):
    def test_second_camera_resolves_the_space_the_first_sees_covered(self):
        # s1 lo ven dos cámaras; la A ya escribió que lo ve tapado (indeterminado); s2 solo lo ve A (ocupado)
        all_spaces = [
            ("s1", {"cameraId": "camA", "roi": ROI_A, "views": {"camB": {"roi": ROI_B}}, "status": "unknown",
                    "observations": {"camA": {"state": "unknown", "confidence": 0.3, "reason": "tapado", "atMs": NOW * 1000}}}),
            ("s2", {"cameraId": "camA", "roi": ROI_A, "status": "occupied"}),
        ]
        mine = [(sid, d) for sid, d in all_spaces if view_for(d, "camB")]
        self.assertEqual([sid for sid, _ in mine], ["s1"])  # la cámara B no juzga s2
        db = FakeDb()
        statuses = {"s1": SpaceStatus("s1", "free", 0.85, "cajón despejado")}
        detect_live.write_states(db, "lane", mine, statuses, {}, "active", "ahora", NOW, 60.0,
                                 camera_id="camB", all_spaces=all_spaces)
        space_write = dict(db.writes)["spaces/s1"]
        self.assertEqual(space_write["status"], "available")
        self.assertEqual(space_write["observations.camB"]["state"], "free")
        lane = dict(db.writes)["lanes/lane"]
        # contadores con TODO el carril: s1 libre (recién escrito) y s2 ocupado (de la cámara A)
        self.assertEqual((lane["occupiedSpaces"], lane["availableSpaces"], lane["unknownSpaces"], lane["totalSpaces"]), (1, 1, 0, 2))

    def test_occupied_by_other_camera_is_not_freed(self):
        all_spaces = [("s1", {"cameraId": "camA", "roi": ROI_A, "views": {"camB": {"roi": ROI_B}}, "status": "occupied",
                              "observations": {"camA": {"state": "occupied", "confidence": 0.9, "reason": "auto", "atMs": NOW * 1000}}})]
        db = FakeDb()
        statuses = {"s1": SpaceStatus("s1", "free", 0.85, "cajón despejado")}
        detect_live.write_states(db, "lane", all_spaces, statuses, {}, "active", "ahora", NOW, 60.0,
                                 camera_id="camB", all_spaces=all_spaces)
        self.assertEqual(dict(db.writes)["spaces/s1"]["status"], "occupied")


if __name__ == "__main__":
    unittest.main()
