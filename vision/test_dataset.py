"""
Pruebas de dataset.py (extraer/etiquetar/revisar) y del modo --dataset de evaluate.py,
con videos sintéticos y un detector simulado. No necesitan YOLO ni Firebase.

    cd vision
    python test_dataset.py
"""

import csv
import json
import sys
import tempfile
import types
import unittest
from pathlib import Path

import cv2
import numpy as np

import dataset as ds


def _stub_heavy_modules():
    """evaluate.predict importa detect.py, que importa ultralytics y firebase."""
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


_stub_heavy_modules()
import evaluate  # noqa: E402

W, H = 640, 360
SPACES = {f"s{i}": {"x": (40 + i * 80 + 6) / W, "y": 90 / H, "w": 68 / W, "h": 160 / H, "label": f"A{i}"} for i in range(4)}


def occupied_at(second, offset=0):
    """Patrón conocido: cambia cada 2 s (la «verdad»)."""
    phase = int(second // 2) + offset
    return {f"s{i}": ((phase + i) % 3 == 0) for i in range(4)}


def draw(second, offset=0):
    img = np.full((H, W, 3), 95, np.uint8)
    for x in range(40, 600, 80):
        cv2.line(img, (x, 80), (x, 260), (240, 240, 240), 4)
    for sid, occ in occupied_at(second, offset).items():
        if occ:
            r = SPACES[sid]
            x, y = int(r["x"] * W) + 8, int(r["y"] * H) + 20
            cv2.rectangle(img, (x, y), (x + 50, y + 110), (30, 30, 220), -1)
    return img


def make_video(path, seconds=20, offset=0, fps=10):
    writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), fps, (W, H))
    for k in range(seconds * fps):
        writer.write(draw(k / fps, offset))
    writer.release()


class RedCarDetector:
    """Detector simulado: encuentra los rectángulos rojos («autos») de la imagen."""
    kind = "vehicle"

    def __init__(self):
        self.last_ms = 0.0
        self.calls = 0

    def __call__(self, image):
        self.calls += 1
        self.last_ms = 10.0 + self.calls % 3
        mask = cv2.inRange(image, (0, 0, 150), (90, 90, 255))
        contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        out = []
        for c in contours:
            x, y, w, h = cv2.boundingRect(c)
            if w * h > 400:
                out.append({"box": {"x": x / W, "y": y / H, "w": w / W, "h": h / H}, "confidence": 0.9})
        return out


def build_dataset(root: Path, videos=(("dia_1", "dia", 0), ("noche_1", "noche", 1)), seconds=20):
    (root / "cajones").mkdir(parents=True)
    (root / "cajones" / "lane.json").write_text(json.dumps(SPACES), encoding="utf-8")
    lines = ["video,cajones,condicion,carril"]
    for stem, cond, offset in videos:
        make_video(root / f"{stem}.avi", seconds, offset)
        lines.append(f"{stem}.avi,cajones/lane.json,{cond},lane-1")
    (root / "videos.csv").write_text("\n".join(lines) + "\n", encoding="utf-8")


def label_truthfully(root: Path, offsets):
    """Simula el etiquetado manual con la verdad conocida."""
    rows = ds.read_labels(root / "etiquetas.csv")
    for row in rows:
        row["occupied"] = "1" if occupied_at(float(row["second"]), offsets[row["video"]])[row["space_id"]] else "0"
    ds.write_labels(root / "etiquetas.csv", rows)
    return rows


class PureHelpers(unittest.TestCase):
    def test_sample_seconds_spacing(self):
        seconds = ds.sample_seconds(60, 10, min_gap_s=2.0)
        self.assertEqual(len(seconds), 10)
        self.assertGreaterEqual(min(b - a for a, b in zip(seconds, seconds[1:])), 2.0)
        self.assertGreaterEqual(seconds[0], 0.5)
        self.assertLessEqual(seconds[-1], 59.5)

    def test_sample_seconds_capped_by_gap(self):
        self.assertEqual(len(ds.sample_seconds(10, 100, min_gap_s=2.0)), 5)
        self.assertEqual(ds.sample_seconds(0.5, 10), [])

    def test_split_total_proportional_and_capped(self):
        shares = ds.split_total(300, [600.0, 300.0, 10.0])
        self.assertEqual(sum(shares), 300)
        self.assertLessEqual(shares[2], 5)
        self.assertGreater(shares[0], shares[1])

    def test_split_total_when_videos_too_short(self):
        shares = ds.split_total(300, [20.0, 20.0])
        self.assertEqual(shares, [10, 10])

    def test_template_no_duplicates(self):
        rois = list(SPACES.items())
        first = ds.template_rows("v", [1.0, 3.0], ["a.jpg", "b.jpg"], rois, "dia", [])
        self.assertEqual(len(first), 8)
        again = ds.template_rows("v", [1.0, 3.0, 5.0], ["a.jpg", "b.jpg", "c.jpg"], rois, "dia", first)
        self.assertEqual(len(again), 4)

    def test_next_label_cycle(self):
        self.assertEqual(ds.next_label(""), "1")
        self.assertEqual(ds.next_label("1"), "0")
        self.assertEqual(ds.next_label("0"), "1")
        self.assertEqual(ds.next_label("?"), "1")

    def test_point_in_polygon_and_rect(self):
        poly = {"polygon": [{"x": 0.1, "y": 0.1}, {"x": 0.3, "y": 0.1}, {"x": 0.2, "y": 0.4}]}
        self.assertTrue(ds._point_in_roi(0.2, 0.2, poly))
        self.assertFalse(ds._point_in_roi(0.29, 0.38, poly))
        self.assertTrue(ds._point_in_roi(0.1, 0.4, SPACES["s0"]))
        self.assertFalse(ds._point_in_roi(0.5, 0.05, SPACES["s0"]))

    def test_summary_warnings(self):
        rows = [{"video": "v", "second": f"{s}", "space_id": "a", "occupied": "1", "condicion": "dia"} for s in range(10)]
        report = ds.summarize(rows)
        self.assertEqual(report["frames_completos"], 10)
        self.assertTrue(any("objetivo" in w for w in report["avisos"]))
        self.assertTrue(any("desbalanceadas" in w for w in report["avisos"]))
        self.assertTrue(any("Una sola condición" in w for w in report["avisos"]))

    def test_summary_pending_and_invalid(self):
        rows = [
            {"video": "v", "second": "1", "space_id": "a", "occupied": "", "condicion": "dia"},
            {"video": "v", "second": "1", "space_id": "b", "occupied": "1", "condicion": "dia"},
            {"video": "v", "second": "2", "space_id": "a", "occupied": "x", "condicion": "dia"},
        ]
        report = ds.summarize(rows)
        self.assertEqual(report["frames_completos"], 1)
        self.assertTrue(any("inválidos" in w for w in report["avisos"]))

    def test_rois_validation(self):
        with tempfile.TemporaryDirectory() as tmp:
            bad = Path(tmp) / "c.json"
            bad.write_text(json.dumps({"s1": {"x": 0.1}}), encoding="utf-8")
            with self.assertRaises(ValueError):
                ds.load_rois(bad)


class EndToEnd(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.root = Path(self.tmp.name) / "dataset"
        self.root.mkdir()
        build_dataset(self.root)

    def tearDown(self):
        self.tmp.cleanup()

    def extract(self, total=16):
        code = ds.main(["extraer", "--dataset", str(self.root), "--total", str(total)])
        self.assertEqual(code, 0)
        return ds.read_labels(self.root / "etiquetas.csv")

    def test_extract_creates_frames_and_template(self):
        rows = self.extract()
        frames = {(r["video"], r["second"]) for r in rows}
        self.assertEqual(len(frames), 16)
        self.assertEqual(len(rows), 16 * 4)
        self.assertTrue(all(r["occupied"] == "" for r in rows))
        for r in rows:
            self.assertTrue((self.root / r["frame"]).exists(), r["frame"])
        # repetir no duplica filas ni pisa etiquetas
        rows[0]["occupied"] = "1"
        ds.write_labels(self.root / "etiquetas.csv", rows)
        again = self.extract()
        self.assertEqual(len(again), len(rows))
        self.assertEqual(again[0]["occupied"], "1")

    def test_evaluate_dataset_perfect_detector(self):
        self.extract()
        label_truthfully(self.root, {"dia_1": 0, "noche_1": 1})
        videos = evaluate.load_dataset(self.root)
        self.assertEqual(sorted(v["stem"] for v in videos), ["dia_1", "noche_1"])
        report = evaluate.evaluate_dataset(videos, "simulado", detector=RedCarDetector())
        self.assertEqual(report["validation"]["f1"], 1.0)
        self.assertEqual(report["calibration"]["f1"], 1.0)
        self.assertIn("condicion:noche", report["by_group"])
        self.assertIn("video:dia_1", report["by_group"])
        self.assertEqual(report["frames"], {"calibration": 12, "validation": 4})
        self.assertGreater(report["latency_median_ms"], 0)
        self.assertIsNotNone(report["engine_polygons"])
        self.assertEqual(report["duplicates"]["pairs"], 0)  # el detector simulado no duplica
        # El motor de tres estados también acierta con autos que no llenan el cajón (regla «dentro del cajón»)
        self.assertEqual(report["engine_polygons"]["validation"]["f1"], 1.0)
        self.assertEqual(report["engine_polygons"]["unknown_rate"], 0.0)

    def test_duplicate_stats_counts_overlapping_and_nested_boxes(self):
        car = {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}
        same = {"x": 0.11, "y": 0.1, "w": 0.2, "h": 0.2}
        inside = {"x": 0.12, "y": 0.12, "w": 0.1, "h": 0.1}
        other = {"x": 0.6, "y": 0.6, "w": 0.2, "h": 0.2}
        stats = evaluate.duplicate_stats({
            1: [{"box": car}, {"box": same}],
            2: [{"box": car}, {"box": inside}, {"box": other}],
            3: [{"box": car}, {"box": other}],
        })
        self.assertEqual((stats["pairs"], stats["frames_with_duplicates"], stats["frames"]), (2, 2, 3))

    def test_wrong_labels_lower_the_score_exactly(self):
        self.extract()
        rows = label_truthfully(self.root, {"dia_1": 0, "noche_1": 1})
        videos = evaluate.load_dataset(self.root)
        _cal, val = evaluate.split_dataset(videos, 0.7, "tiempo")
        # invierte 2 celdas de validación ocupadas: el detector «acierta» pero la verdad dice libre → 2 FP
        flipped = 0
        for row in rows:
            if (row["video"], float(row["second"])) in val and row["occupied"] == "1" and flipped < 2:
                row["occupied"] = "0"
                flipped += 1
        ds.write_labels(self.root / "etiquetas.csv", rows)
        report = evaluate.evaluate_dataset(evaluate.load_dataset(self.root), "simulado", detector=RedCarDetector())
        self.assertEqual(report["validation"]["fp"], 2)
        self.assertEqual(report["validation"]["fn"], 0)

    def test_unlabeled_and_not_visible_are_excluded(self):
        rows = self.extract()
        label_truthfully(self.root, {"dia_1": 0, "noche_1": 1})
        rows = ds.read_labels(self.root / "etiquetas.csv")
        rows[0]["occupied"] = "?"
        rows[1]["occupied"] = ""
        ds.write_labels(self.root / "etiquetas.csv", rows)
        videos = evaluate.load_dataset(self.root)
        self.assertEqual(sum(len(v["truth"]) for v in videos), 16 * 4 - 2)

    def test_split_by_video(self):
        self.extract()
        label_truthfully(self.root, {"dia_1": 0, "noche_1": 1})
        videos = evaluate.load_dataset(self.root)
        cal, val = evaluate.split_dataset(videos, 0.7, "video")
        self.assertEqual({k[0] for k in cal}, {"dia_1"})
        self.assertEqual({k[0] for k in val}, {"noche_1"})
        report = evaluate.evaluate_dataset(videos, "simulado", detector=RedCarDetector(), split="video")
        self.assertEqual(report["split"], "video")

    def test_csv_sheet(self):
        self.extract()
        label_truthfully(self.root, {"dia_1": 0, "noche_1": 1})
        report = evaluate.evaluate_dataset(evaluate.load_dataset(self.root), "simulado", detector=RedCarDetector())
        sheet = self.root / "resultados.csv"
        evaluate.append_csv(sheet, [report])
        evaluate.append_csv(sheet, [report])  # segunda corrida: se agrega, no se borra
        with open(sheet, newline="", encoding="utf-8-sig") as handle:
            rows = list(csv.DictReader(handle))
        self.assertEqual(list(rows[0].keys()), evaluate.CSV_COLUMNS)
        per_run = 2 + len(report["by_group"])
        self.assertEqual(len(rows), 2 * per_run)
        val = [r for r in rows if r["grupo"] == "global" and r["conjunto"] == "validacion"][0]
        self.assertEqual(float(val["f1"]), 1.0)
        self.assertEqual(val["modelo"], "simulado")
        self.assertNotEqual(val["lat_mediana_ms"], "")

    def test_revisar_runs(self):
        self.extract()
        self.assertEqual(ds.main(["revisar", "--dataset", str(self.root)]), 0)

class LabelingWindow(unittest.TestCase):
    """La ventana de etiquetado con clics y teclas simulados (sin pantalla)."""

    def test_clicks_and_keys(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp) / "dataset"
            root.mkdir()
            build_dataset(root, videos=(("v1", "dia", 0),), seconds=10)
            self.assertEqual(ds.main(["extraer", "--dataset", str(root), "--total", "3"]), 0)

            def center(sid):
                r = SPACES[sid]
                return int((r["x"] + r["w"] / 2) * W), int((r["y"] + r["h"] / 2) * H)

            L, R = cv2.EVENT_LBUTTONDOWN, cv2.EVENT_RBUTTONDOWN
            # fotograma 1: clic izq en A0 (ocupado), 2 clics en A1 (libre), clic der en A2 (?), L = resto libre, N
            # fotograma 2: C = copiar el anterior, N ; fotograma 3: O = resto ocupado, Q
            script = [("m", L, "s0"), ("m", L, "s1"), ("m", L, "s1"), ("m", R, "s2"), ("k", "l"), ("k", "n"),
                      ("k", "c"), ("k", "n"), ("k", "o"), ("k", "q")]
            state = {"cb": None}
            originals = {name: getattr(cv2, name) for name in ("namedWindow", "setMouseCallback", "imshow", "waitKey", "destroyAllWindows", "getWindowProperty")}
            cv2.namedWindow = lambda *a, **k: None
            cv2.setMouseCallback = lambda _w, cb: state.__setitem__("cb", cb)
            cv2.imshow = lambda *a: None
            cv2.destroyAllWindows = lambda: None
            cv2.getWindowProperty = lambda *a: 1

            def wait_key(_ms):
                if not script:
                    return ord("q")
                kind, *rest = script.pop(0)
                if kind == "m":
                    x, y = center(rest[1])
                    state["cb"](rest[0], x, y, 0, None)
                    return 255
                return ord(rest[0])

            cv2.waitKey = wait_key
            try:
                self.assertEqual(ds.main(["etiquetar", "--dataset", str(root)]), 0)
            finally:
                for name, fn in originals.items():
                    setattr(cv2, name, fn)
            rows = ds.read_labels(root / "etiquetas.csv")
            by_frame = {}
            for r in rows:
                by_frame.setdefault(r["second"], {})[r["space_id"]] = r["occupied"]
            frames = [by_frame[k] for k in sorted(by_frame, key=float)]
            self.assertEqual(frames[0], {"s0": "1", "s1": "0", "s2": "?", "s3": "0"})
            self.assertEqual(frames[1], frames[0])
            self.assertEqual(frames[2], {"s0": "1", "s1": "1", "s2": "1", "s3": "1"})


if __name__ == "__main__":
    unittest.main()
