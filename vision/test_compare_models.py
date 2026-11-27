"""
Pruebas de compare_models.py con detectores simulados (sin YOLO).

    cd vision
    python test_compare_models.py
"""

import csv
import tempfile
import unittest
from pathlib import Path

import test_dataset as td  # crea los videos sintéticos y deja importable evaluate/detect
import compare_models as cm
import dataset as ds


class Blind(td.RedCarDetector):
    """Peor modelo: nunca ve el auto del cajón s0."""

    def __call__(self, image):
        dets = super().__call__(image)
        s0 = td.SPACES["s0"]
        return [d for d in dets if not (d["box"]["x"] < s0["x"] + s0["w"] and d["box"]["x"] + d["box"]["w"] > s0["x"])]


class Slow(td.RedCarDetector):
    def __call__(self, image):
        dets = super().__call__(image)
        self.last_ms = 40.0
        return dets


def factory(name):
    detector = {"perfecto": td.RedCarDetector, "ciego": Blind, "lento": Slow}[name]()
    detector.weights = f"{name}.pt"
    return detector


class Statistics(unittest.TestCase):
    def test_mcnemar_known_value(self):
        truth = {i: True for i in range(12)}
        a = {i: True for i in range(12)}             # A acierta todo
        b = {i: i >= 10 for i in range(12)}          # B falla 10
        bb, cc, p = cm.mcnemar(truth, a, b)
        self.assertEqual((bb, cc), (10, 0))
        self.assertAlmostEqual(p, 0.002, places=3)   # 2 · 0.5^10
        self.assertEqual(cm.mcnemar(truth, a, a)[2], 1.0)

    def test_mcnemar_symmetric(self):
        truth = {i: i % 2 == 0 for i in range(40)}
        a = {i: (i % 2 == 0) if i < 30 else not (i % 2 == 0) for i in range(40)}
        b = {i: (i % 2 == 0) if i >= 5 else not (i % 2 == 0) for i in range(40)}
        self.assertEqual(cm.mcnemar(truth, a, b)[2], cm.mcnemar(truth, b, a)[2])

    def test_bootstrap_contains_point_and_is_reproducible(self):
        truth, pred = {}, {}
        for f in range(50):
            for s in range(4):
                key = (("v", float(f)), f"s{s}")
                truth[key] = (f + s) % 3 == 0
                pred[key] = truth[key] if (f * 7 + s) % 10 else not truth[key]
        tp = sum(1 for k in truth if truth[k] and pred[k])
        fp = sum(1 for k in truth if pred[k] and not truth[k])
        fn = sum(1 for k in truth if truth[k] and not pred[k])
        point = cm._f1(tp, fp, fn)
        low, high = cm.bootstrap_f1(truth, pred)
        self.assertLessEqual(low, point)
        self.assertGreaterEqual(high, point)
        self.assertLess(low, high)
        self.assertEqual((low, high), cm.bootstrap_f1(truth, pred))

    def test_family(self):
        self.assertEqual(cm.family("yolo26m"), "YOLO26")
        self.assertEqual(cm.family("yolov8n"), "YOLOv8")
        self.assertEqual(cm.family("yolo11n.pt"), "YOLO11")
        self.assertEqual(cm.family("pklot"), "otro")

    def test_speed_stats(self):
        stats = cm.speed_stats([10, 10, 10, 10, 50])
        self.assertEqual(stats["median"], 10)
        self.assertEqual(stats["p95"], 50)
        self.assertEqual(stats["fps"], 100.0)


class EndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "dataset"
        self.root.mkdir()
        td.build_dataset(self.root)
        self.assertEqual(ds.main(["extraer", "--dataset", str(self.root), "--total", "16"]), 0)
        td.label_truthfully(self.root, {"dia_1": 0, "noche_1": 1})

    def tearDown(self):
        self.tmp.cleanup()

    def read(self, path):
        with open(path, newline="", encoding="utf-8-sig") as handle:
            return list(csv.DictReader(handle))

    def test_full_comparison(self):
        detail = self.root / "detalle.csv"
        code = cm.main(["--dataset", str(self.root), "--modelos", "ciego", "perfecto", "lento", "--base", "perfecto",
                        "--muestras", "8", "--calentamiento", "2", "--detalle", str(detail)], detector_factory=factory)
        self.assertEqual(code, 0)
        rows = self.read(self.root / "comparacion_modelos.csv")
        self.assertEqual(list(rows[0].keys()), cm.CSV_COLUMNS)
        self.assertEqual([r["modelo"] for r in rows], ["perfecto", "ciego", "lento"])  # la base va primero
        by = {r["modelo"]: r for r in rows}
        self.assertEqual(float(by["perfecto"]["f1_val"]), 1.0)
        self.assertLess(float(by["ciego"]["f1_val"]), 1.0)
        self.assertLess(float(by["ciego"]["dif_f1_vs_base"]), 0)
        self.assertEqual(int(by["ciego"]["mcnemar_b"]), 0)
        self.assertGreater(int(by["ciego"]["mcnemar_c"]), 0)
        self.assertEqual(float(by["perfecto"]["mcnemar_p"]), 1.0)
        self.assertEqual(float(by["lento"]["ms_mediana"]), 40.0)
        self.assertLess(float(by["lento"]["veces_mas_rapido_que_base"]), 1.0)
        self.assertEqual(by["perfecto"]["base"], "perfecto")
        self.assertLessEqual(float(by["ciego"]["f1_val_ic95_inf"]), float(by["ciego"]["f1_val"]))
        self.assertTrue(detail.exists())

    def test_speed_only_with_video(self):
        out = self.root / "solo_velocidad.csv"
        code = cm.main(["--video", str(self.root / "dia_1.avi"), "--modelos", "perfecto", "lento", "--base", "perfecto",
                        "--muestras", "5", "--csv", str(out)], detector_factory=factory)
        self.assertEqual(code, 0)
        rows = self.read(out)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["f1_val"], "")
        self.assertEqual(int(rows[1]["muestras_velocidad"]), 5)
        self.assertEqual(float(rows[1]["veces_mas_rapido_que_base"]), round(float(rows[0]["ms_mediana"]) / 40.0, 2))


if __name__ == "__main__":
    unittest.main()
