"""
Pruebas del núcleo: geometría, seguimiento y ocupación por cajón.
No necesitan cámara, modelo ni Firebase.

    cd vision
    python test_engine.py
"""

import unittest

from geometry import (
    box_polygon,
    convex_intersection_area,
    footprint_polygon,
    point_in_polygon,
    polygon_area,
    rect_to_polygon,
    space_polygon,
)
from occupancy_engine import FREE, OCCUPIED, UNKNOWN, EngineConfig, OccupancyEngine
from tracking import IoUTracker

W, H = 1000, 500


def space(x, y=0.4, w=0.18, h=0.3):
    return rect_to_polygon({"x": x, "y": y, "w": w, "h": h}, W, H)


def det(x, y=0.4, w=0.18, h=0.3, conf=0.9):
    return {"box": {"x": x, "y": y, "w": w, "h": h}, "confidence": conf}


class GeometryTests(unittest.TestCase):
    def test_intersection_of_overlapping_squares(self):
        a = [(0, 0), (10, 0), (10, 10), (0, 10)]
        b = [(5, 5), (15, 5), (15, 15), (5, 15)]
        self.assertAlmostEqual(convex_intersection_area(a, b), 25.0)

    def test_disjoint_and_contained(self):
        a = [(0, 0), (10, 0), (10, 10), (0, 10)]
        self.assertEqual(convex_intersection_area(a, [(20, 20), (30, 20), (30, 30), (20, 30)]), 0.0)
        self.assertAlmostEqual(convex_intersection_area(a, [(2, 2), (4, 2), (4, 4), (2, 4)]), 4.0)

    def test_works_with_clockwise_input(self):
        a = [(0, 0), (0, 10), (10, 10), (10, 0)]  # horario
        b = [(5, 5), (5, 15), (15, 15), (15, 5)]
        self.assertAlmostEqual(convex_intersection_area(a, b), 25.0)

    def test_rotated_rect_keeps_area(self):
        poly = rect_to_polygon({"x": 0.4, "y": 0.4, "w": 0.2, "h": 0.1, "angle": 30}, 1000, 1000)
        self.assertAlmostEqual(polygon_area(poly), 200 * 100, delta=1)

    def test_space_polygon_prefers_polygon_over_roi(self):
        s = {"polygon": [{"x": 0, "y": 0}, {"x": 0.5, "y": 0}, {"x": 0.5, "y": 0.5}], "roi": {"x": 0, "y": 0, "w": 1, "h": 1}}
        self.assertEqual(len(space_polygon(s, 100, 100)), 3)
        self.assertEqual(len(space_polygon({"roi": {"x": 0, "y": 0, "w": 1, "h": 1}}, 100, 100)), 4)
        self.assertIsNone(space_polygon({}, 100, 100))

    def test_footprint_is_lower_part_of_box(self):
        foot = footprint_polygon({"x": 0.1, "y": 0.2, "w": 0.2, "h": 0.5}, 100, 100, 0.6)
        ys = [p[1] for p in foot]
        self.assertAlmostEqual(min(ys), 20 + 50 * 0.4)
        self.assertAlmostEqual(max(ys), 70)

    def test_point_in_polygon(self):
        sq = [(0, 0), (10, 0), (10, 10), (0, 10)]
        self.assertTrue(point_in_polygon((5, 5), sq))
        self.assertFalse(point_in_polygon((15, 5), sq))
        self.assertGreater(len(box_polygon({"x": 0, "y": 0, "w": 1, "h": 1}, 10, 10)), 3)


class TrackerTests(unittest.TestCase):
    def test_stable_ids_and_stationary_vs_moving(self):
        tracker = IoUTracker()
        for i in range(12):
            tracker.update([det(0.1), det(0.1 + 0.04 * i, y=0.1)], now=i * 0.5)
        parked, moving = sorted(tracker.confirmed(), key=lambda t: t.box["y"], reverse=True)
        self.assertEqual(parked.id, 1)
        self.assertGreater(parked.stationary_for(), 4.0)
        self.assertLess(moving.stationary_for(), 1.0)  # menos que min_stationary_s
        self.assertGreater(moving.speed(), parked.speed())

    def test_same_car_is_not_counted_twice(self):
        tracker = IoUTracker()
        for i in range(30):
            tracker.update([det(0.3)], now=i * 0.2)
        self.assertEqual(len(tracker.confirmed()), 1)

    def test_flash_of_one_frame_is_not_confirmed(self):
        tracker = IoUTracker(min_hits=2)
        tracker.update([det(0.3)], now=0)
        self.assertEqual(tracker.confirmed(), [])

    def test_track_survives_short_gap_but_not_long(self):
        tracker = IoUTracker(max_gap_s=2.0)
        tracker.update([det(0.3)], now=0)
        tracker.update([det(0.3)], now=0.5)
        tracker.update([], now=1.5)
        self.assertEqual(len(tracker.tracks), 1)
        tracker.update([], now=5.0)
        self.assertEqual(len(tracker.tracks), 0)


def run(engine, tracker, frames, dt=0.5, start=0.0, ok=True):
    now = start
    status = {}
    for dets in frames:
        tracks = tracker.update(dets, now)
        status = engine.step(tracks, now, frame_ok=ok)
        now += dt
    return status, now


class OccupancyTests(unittest.TestCase):
    def setUp(self):
        self.spaces = {"A": space(0.05), "B": space(0.30), "C": space(0.55)}
        self.cfg = EngineConfig(dwell_occupied_s=1.0, dwell_free_s=2.0, dwell_unknown_s=1.0, min_stationary_s=1.5)

    def engine(self, **kw):
        cfg = EngineConfig(**{**self.cfg.__dict__, **kw})
        return OccupancyEngine(self.spaces, (W, H), cfg), IoUTracker()

    def test_parked_car_marks_only_its_space(self):
        engine, tracker = self.engine()
        status, _ = run(engine, tracker, [[det(0.06)]] * 12)
        self.assertEqual(status["A"].state, OCCUPIED)
        self.assertEqual(status["B"].state, FREE)
        self.assertEqual(status["C"].state, FREE)
        self.assertEqual(engine.summary(), {FREE: 2, OCCUPIED: 1, UNKNOWN: 0, "total": 3})

    def test_car_driving_over_a_space_does_not_occupy_it(self):
        engine, tracker = self.engine()
        # el espacio B parte libre; un auto cruza de izquierda a derecha
        frames = [[] for _ in range(6)] + [[det(0.0 + 0.08 * i)] for i in range(10)]
        status, _ = run(engine, tracker, frames, dt=0.3)
        self.assertNotEqual(status["B"].state, OCCUPIED)

    def test_overlapping_two_spaces_goes_to_the_better_one(self):
        engine, tracker = self.engine()
        # auto mal estacionado: 75 % sobre A y algo sobre B
        status, _ = run(engine, tracker, [[det(0.10, w=0.24)]] * 12)
        self.assertEqual(status["A"].state, OCCUPIED)
        self.assertIn(status["B"].state, (FREE, UNKNOWN))

    def test_partial_overlap_is_unknown_not_invented(self):
        engine, tracker = self.engine()
        # el auto apenas roza el cajón C (≈ 20 % de su área)
        status, _ = run(engine, tracker, [[det(0.45, w=0.18)]] * 12)
        self.assertEqual(status["C"].state, UNKNOWN)

    def test_bad_frames_keep_state_then_turn_unknown(self):
        engine, tracker = self.engine(stale_after_s=5.0)
        status, now = run(engine, tracker, [[det(0.06)]] * 10)
        self.assertEqual(status["A"].state, OCCUPIED)
        status, now = run(engine, tracker, [[]] * 4, start=now, ok=False)  # 2 s malos
        self.assertEqual(status["A"].state, OCCUPIED)
        status, _ = run(engine, tracker, [[]] * 20, start=now, ok=False)  # mucho tiempo
        self.assertEqual(status["A"].state, UNKNOWN)

    def test_single_frame_flash_does_not_flip_free_to_occupied(self):
        engine, tracker = self.engine()
        frames = [[] for _ in range(8)] + [[det(0.06)]] + [[] for _ in range(6)]
        status, _ = run(engine, tracker, frames)
        self.assertEqual(status["A"].state, FREE)

    def test_leaving_car_frees_space_after_dwell(self):
        engine, tracker = self.engine()
        status, now = run(engine, tracker, [[det(0.06)]] * 10)
        self.assertEqual(status["A"].state, OCCUPIED)
        status, _ = run(engine, tracker, [[]] * 3, start=now)  # 1.5 s < dwell_free
        self.assertEqual(status["A"].state, OCCUPIED)
        status, _ = run(engine, tracker, [[]] * 20, start=now + 1.5)
        self.assertEqual(status["A"].state, FREE)

    def test_still_image_mode_accepts_first_reading(self):
        engine, tracker = self.engine(assume_stationary=True)
        tracks = tracker.update([det(0.06)], 0.0)
        # una sola imagen: la pista no está "confirmada"; se evalúa con las detecciones directas
        from tracking import Track

        track = Track(id=1, box=det(0.06)["box"], confidence=0.9, first_seen=0, last_seen=0)
        status = engine.step([track], 0.0)
        self.assertEqual(status["A"].state, OCCUPIED)
        self.assertEqual(status["B"].state, FREE)
        self.assertEqual(tracks, [])

    def test_geometry_reset_forgets_previous_states(self):
        engine, tracker = self.engine()
        run(engine, tracker, [[det(0.06)]] * 10)
        engine.reset()
        self.assertEqual(engine.statuses(), {})


if __name__ == "__main__":
    unittest.main(verbosity=2)
