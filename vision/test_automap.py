import math, unittest
import cv2, numpy as np
from automap import auto_map, MapConfig


def synth(angle_deg=0, rows=2, stalls=8, pitch=60, depth=120, cars=(), size=(900, 800), noise=True, seed=1):
    """Estacionamiento sintético: asfalto gris, rayas blancas, autos rectangulares oscuros."""
    rng = np.random.default_rng(seed)
    w, h = size
    img = np.full((h, w, 3), 90, np.uint8)
    if noise:
        img = np.clip(img + rng.normal(0, 6, img.shape), 0, 255).astype(np.uint8)
    big = np.zeros((h * 2, w * 2, 3), np.uint8)
    canvas = np.full_like(big, 90)
    ox, oy = w * 0.5 + 120, h * 0.5 + 20
    truth = []
    for r in range(rows):
        y0 = oy + r * (depth + 60)
        for s in range(stalls + 1):
            x = ox + s * pitch
            cv2.line(canvas, (int(x), int(y0)), (int(x), int(y0 + depth)), (240, 240, 240), 4)
        for s in range(stalls):
            truth.append((r, s))
    M = cv2.getRotationMatrix2D((w, h), angle_deg, 1.0)
    rot = cv2.warpAffine(canvas, M, (w * 2, h * 2), borderValue=(90, 90, 90))
    img = rot[h // 2: h // 2 + h, w // 2: w // 2 + w].copy()
    return img, truth


class TestAutoMap(unittest.TestCase):
    def test_horizontal_lines(self):
        img, truth = synth(0, rows=1, stalls=8)
        res = auto_map(img)
        self.assertEqual(res.method, "lines")
        self.assertGreaterEqual(len(res.proposals), 6)
        self.assertLessEqual(len(res.proposals), 10)
        self.assertTrue(all(p.source in ("lines", "extrapolated") for p in res.proposals))

    def test_slanted_lines_angle(self):
        img, _ = synth(25, rows=1, stalls=8)
        res = auto_map(img)
        self.assertIsNotNone(res.angle_deg)
        self.assertGreaterEqual(len(res.proposals), 5)

    def test_two_rows(self):
        img, _ = synth(0, rows=2, stalls=8)
        res = auto_map(img)
        self.assertEqual(res.stats["rows"], 2)

    def test_status_is_proposed_and_normalized(self):
        img, _ = synth(0, rows=1, stalls=6)
        d = auto_map(img).to_dict(img.shape[1], img.shape[0])
        self.assertEqual(d["status"], "proposed")
        for s in d["spaces"]:
            self.assertEqual(len(s["polygon"]), 4)
            self.assertTrue(all(-0.1 <= p["x"] <= 1.1 and -0.1 <= p["y"] <= 1.1 for p in s["polygon"]))

    def test_count_trims(self):
        img, _ = synth(0, rows=2, stalls=8)
        res = auto_map(img, count=10)
        self.assertEqual(len(res.proposals), 10)

    def test_vehicle_fallback_fills_gaps(self):
        img = np.full((400, 900, 3), 90, np.uint8)
        cars = [(100 + i * 100, 150, 80, 140) for i in (0, 1, 3, 4)]  # falta la 2
        res = auto_map(img, vehicles_px=cars)
        self.assertEqual(res.method, "vehicles")
        self.assertGreaterEqual(len(res.proposals), 5)
        self.assertTrue(any(p.source == "extrapolated" for p in res.proposals))

    def test_empty_image(self):
        img = np.full((300, 300, 3), 90, np.uint8)
        res = auto_map(img)
        self.assertEqual(res.method, "none")
        self.assertTrue(res.warnings)


if __name__ == "__main__":
    unittest.main()
