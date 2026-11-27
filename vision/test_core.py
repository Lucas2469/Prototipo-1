"""
Pruebas de la tubería compartida (fuentes, movimiento de cámara, pipeline y
analyze.py) con un detector simulado y fotos sintéticas. Sin modelo ni Firebase.

    cd vision
    python test_core.py
"""

import json
import os
import tempfile
import unittest
from pathlib import Path

import cv2
import numpy as np

import vision_core
from camera_motion import CameraMotion
from occupancy_engine import FREE, OCCUPIED, UNKNOWN
from pipeline import VisionPipeline, process_still
from sources import ImageSource, LiveSource, SingleInstance, SourceError, VideoSource, kind_of

W, H = 640, 360


def lot_image(shift=0, seed=3):
    rng = np.random.default_rng(seed)
    img = np.full((H, W, 3), 95, np.uint8)
    img = np.clip(img + rng.normal(0, 8, img.shape), 0, 255).astype(np.uint8)
    for x in range(40, 600, 80):  # rayas
        cv2.line(img, (x + shift, 80), (x + shift, 260), (240, 240, 240), 4)
    cv2.putText(img, "TEXTURA", (200 + shift, 320), cv2.FONT_HERSHEY_SIMPLEX, 1.2, (200, 200, 200), 3)
    return img


def spaces():
    return [{"id": f"s{i}", "roi": {"x": (40 + i * 80 + 6) / W, "y": 90 / H, "w": 68 / W, "h": 160 / H}} for i in range(4)]


def car(i, conf=0.9):
    return {"box": {"x": (40 + i * 80 + 10) / W, "y": 110 / H, "w": 60 / W, "h": 120 / H}, "confidence": conf}


class SourceTests(unittest.TestCase):
    def test_kind_detection(self):
        self.assertEqual(kind_of("a.JPG"), "image")
        self.assertEqual(kind_of("a.mp4"), "video")
        with self.assertRaises(SourceError):  # la webcam ya no se admite
            kind_of("0")
        self.assertEqual(kind_of("rtsp://u:p@10.0.0.1/s"), "live")
        with self.assertRaises(SourceError):
            kind_of("a.txt")

    def test_image_validation(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d) / "x.png"
            with self.assertRaises(SourceError):
                ImageSource(str(p))              # no existe
            p.write_bytes(b"")
            with self.assertRaises(SourceError):
                ImageSource(str(p))              # vacío
            p.write_bytes(b"no soy una imagen")
            with self.assertRaises(SourceError):
                ImageSource(str(p))              # corrupto
            cv2.imwrite(str(p), lot_image())
            src = ImageSource(str(p))
            self.assertEqual((src.width, src.height), (W, H))
            self.assertEqual(len(list(src.frames())), 1)

    def test_video_sampling_and_progress(self):
        with tempfile.TemporaryDirectory() as d:
            p = str(Path(d) / "v.avi")
            vw = cv2.VideoWriter(p, cv2.VideoWriter_fourcc(*"MJPG"), 10, (W, H))
            for _ in range(40):
                vw.write(lot_image())
            vw.release()
            src = VideoSource(p, sample_fps=2)
            frames = list(src.frames())
            src.close()
            self.assertEqual(len(frames), 8)  # 4 s a 2 fps
            self.assertAlmostEqual(frames[1].t, 0.5, places=1)
            self.assertGreater(src.progress(frames[-1]), 0.8)

    def test_live_source_reports_unreachable(self):
        class Dead:
            reconnects = 0
            connected = False
            ended = False

            def __init__(self, *a, **k): pass
            def start(self): return self
            def read(self): return False, None, 0
            def stop(self): pass

        live = LiveSource("rtsp://usuario:clave@10.9.9.9/s", connect_timeout=0.5, reader_factory=Dead)
        with self.assertRaises(SourceError) as ctx:
            live.check()
        self.assertNotIn("clave", str(ctx.exception))
        self.assertNotIn("clave", live.info()["source"])

    def test_single_instance(self):
        with tempfile.TemporaryDirectory() as d:
            a, b = SingleInstance("cam-1", d), SingleInstance("cam-1", d)
            self.assertTrue(a.acquire())
            self.assertTrue(b.acquire() is False or os.getpid() == int(Path(a.path).read_text()))  # mismo pid: se considera propio
            a.release()
            (Path(d) / "cam-1.lock").write_text("99999999")  # pid inexistente = bloqueo viejo
            self.assertTrue(b.acquire())
            b.release()


class MotionTests(unittest.TestCase):
    def test_static_camera_is_not_moved(self):
        m = CameraMotion()
        for _ in range(8):
            self.assertFalse(m.update(lot_image()))

    def test_shift_is_detected_after_confirmation(self):
        m = CameraMotion()
        m.update(lot_image())
        results = [m.update(lot_image(shift=0)) for _ in range(2)]
        big = np.roll(lot_image(), 60, axis=1)
        flags = [m.update(big) for _ in range(4)]
        self.assertFalse(any(results))
        self.assertTrue(flags[-1])


class PipelineTests(unittest.TestCase):
    def pipeline(self, dets):
        return VisionPipeline(lambda img: dets, spaces(), (W, H), check_quality=False, check_motion=False)

    def test_still_image_states_are_immediate(self):
        pl = self.pipeline([car(0), car(2)])
        res = process_still(pl, lot_image())
        states = {sid: st.state for sid, st in res.statuses.items()}
        self.assertEqual(states, {"s0": OCCUPIED, "s1": FREE, "s2": OCCUPIED, "s3": FREE})

    def test_video_needs_dwell_and_ignores_single_flicker(self):
        seq = [[car(0)]] * 6 + [[]] + [[car(0)]] * 6   # un solo fotograma sin detección
        current = {"d": seq[0]}
        pl = VisionPipeline(lambda img: current["d"], spaces(), (W, H), check_quality=False, check_motion=False)
        states = []
        for i, d in enumerate(seq):
            current["d"] = d
            res = pl.process(lot_image(), now=i * 0.5)
            states.append(res.statuses["s0"].state if "s0" in res.statuses else None)
        self.assertEqual(states[-1], OCCUPIED)
        self.assertNotIn(FREE, states[4:])  # el parpadeo de un fotograma no vuelve libre el cajón

    def test_bad_frame_keeps_last_state_then_unknown(self):
        pl = self.pipeline([car(0)])
        for i in range(10):
            pl.process(lot_image(), now=i * 0.5)
        res = pl.process(None, now=5.0)
        self.assertFalse(res.ok)
        self.assertEqual(res.statuses["s0"].state, OCCUPIED)
        res = pl.process(None, now=40.0)
        self.assertEqual(res.statuses["s0"].state, UNKNOWN)

    def test_camera_motion_invalidates_everything(self):
        pl = VisionPipeline(lambda img: [car(0)], spaces(), (W, H), check_quality=False, check_motion=True)
        for i in range(8):
            pl.process(lot_image(), now=i * 0.5)
        self.assertEqual(pl.engine.summary()[OCCUPIED], 1)
        moved = np.roll(lot_image(), 70, axis=1)
        res = None
        for i in range(8, 14):
            res = pl.process(moved, now=i * 0.5)
        self.assertTrue(res.camera_moved)
        self.assertEqual(res.summary[UNKNOWN], 4)

    def test_polygon_spaces_are_supported(self):
        sp = [{"id": "p", "polygon": [{"x": 0.1, "y": 0.2}, {"x": 0.3, "y": 0.2}, {"x": 0.3, "y": 0.8}, {"x": 0.1, "y": 0.8}]}]
        pl = VisionPipeline(lambda img: [{"box": {"x": 0.11, "y": 0.3, "w": 0.18, "h": 0.4}, "confidence": 0.9}], sp, (W, H),
                            check_quality=False, check_motion=False)
        res = process_still(pl, lot_image())
        self.assertEqual(res.statuses["p"].state, OCCUPIED)


class DetectorHelpers(unittest.TestCase):
    def test_tiles_cover_image(self):
        tiles = vision_core.build_tiles(1000, 600, 2, 0.25)
        self.assertEqual(len(tiles), 4)
        self.assertEqual(max(x + w for x, y, w, h in tiles), 1000)
        self.assertEqual(max(y + h for x, y, w, h in tiles), 600)

    def test_merge_removes_duplicates_and_cut_boxes(self):
        a = {"box": {"x": 0.1, "y": 0.1, "w": 0.2, "h": 0.2}, "confidence": 0.9}
        dup = {"box": {"x": 0.11, "y": 0.1, "w": 0.2, "h": 0.2}, "confidence": 0.6}
        cut = {"box": {"x": 0.1, "y": 0.1, "w": 0.1, "h": 0.2}, "confidence": 0.5}  # recorte dentro de a
        far = {"box": {"x": 0.7, "y": 0.7, "w": 0.1, "h": 0.1}, "confidence": 0.5}
        self.assertEqual(len(vision_core.merge_detections([a, dup, cut, far])), 2)


class EvaluateHelpers(unittest.TestCase):
    def test_polygon_rois_and_engine_prediction(self):
        import json as _json
        import tempfile as _tmp

        try:
            import evaluate
        except ModuleNotFoundError:  # la copia de pruebas de la nube no trae evaluate.py
            self.skipTest("evaluate.py no está en esta carpeta")
        with _tmp.TemporaryDirectory() as d:
            path = Path(d) / "r.json"
            path.write_text(_json.dumps({
                "a": {"polygon": [{"x": 0.1, "y": 0.2}, {"x": 0.3, "y": 0.2}, {"x": 0.3, "y": 0.8}, {"x": 0.1, "y": 0.8}]},
                "b": {"x": 0.5, "y": 0.2, "w": 0.2, "h": 0.6},
            }))
            rois = evaluate.load_rois(str(path))
        self.assertAlmostEqual(evaluate.bounding_rect(rois[0][1])["w"], 0.2)
        dets = {1: [{"box": {"x": 0.11, "y": 0.3, "w": 0.18, "h": 0.4}, "confidence": 0.9}]}
        pred, unknown = evaluate.predict_engine(dets, rois, 0.3, (W, H))
        self.assertTrue(pred[(1, "a")])
        self.assertFalse(pred[(1, "b")])
        self.assertEqual(unknown, set())
        self.assertEqual(evaluate.metrics({"tp": 3, "fp": 1, "fn": 0, "tn": 2})["tp"], 3)


class PushMapping(unittest.TestCase):
    def mapping(self, n=3):
        sq = lambda i: [{"x": 0.1 * i, "y": 0.2}, {"x": 0.1 * i + 0.08, "y": 0.2}, {"x": 0.1 * i + 0.08, "y": 0.6}, {"x": 0.1 * i, "y": 0.6}]
        return {"spaces": [{"polygon": sq(i + 1), "needsReview": i == 0} for i in range(n)]}

    def test_pairs_by_order_and_marks_proposed(self):
        import push_mapping
        spaces = [(f"s{i}", {"number": i}) for i in range(3)]
        updates, notes = push_mapping.build_updates(self.mapping(), spaces, False, "cam-1", False, "2026-01-01T00:00:00Z")
        self.assertEqual([u[0] for u in updates], ["s0", "s1", "s2"])
        self.assertEqual(updates[0][1]["mappingStatus"], "proposed")
        self.assertEqual(updates[0][1]["cameraId"], "cam-1")
        self.assertAlmostEqual(updates[0][1]["roi"]["w"], 0.08, places=3)

    def test_count_mismatch_needs_explicit_permission(self):
        import push_mapping
        spaces = [(f"s{i}", {}) for i in range(2)]
        with self.assertRaises(ValueError):
            push_mapping.build_updates(self.mapping(3), spaces, False, None, False, "t")
        updates, notes = push_mapping.build_updates(self.mapping(3), spaces, False, None, True, "t")
        self.assertEqual(len(updates), 2)
        self.assertTrue(notes)

    def test_rejects_invalid_file(self):
        import json as _json, tempfile as _tmp, push_mapping
        with _tmp.TemporaryDirectory() as d:
            p = Path(d) / "m.json"
            p.write_text(_json.dumps({"coordinateSystem": "image-pixels-normalized", "spaces": [{"polygon": [{"x": 2, "y": 0}] * 3}]}))
            with self.assertRaises(ValueError):
                push_mapping.load_mapping(str(p))


class AerialMode(unittest.TestCase):
    def test_cell_phone_label_accepted_only_with_car_shape_and_confidence(self):
        car_like = {"cls": 67, "confidence": 0.93, "box": {"x": 0.1, "y": 0.1, "w": 0.19, "h": 0.12}}   # ~2:1 en píxeles (16:9)
        weak = {**car_like, "confidence": 0.3}
        tiny = {**car_like, "box": {"x": 0.1, "y": 0.1, "w": 0.02, "h": 0.01}}
        thin = {**car_like, "box": {"x": 0.1, "y": 0.1, "w": 0.6, "h": 0.05}}   # tira larga: no es un auto
        real_car = {"cls": 2, "confidence": 0.4, "box": {"x": 0.5, "y": 0.5, "w": 0.1, "h": 0.1}}
        kept = vision_core.filter_aerial([car_like, weak, tiny, thin, real_car], 1920, 1080)
        self.assertEqual(kept, [car_like, real_car])


class MosaicHelpers(unittest.TestCase):
    def test_chain_and_mosaic_on_shifted_views(self):
        import mosaic_map
        rng = np.random.default_rng(5)
        base = np.clip(rng.normal(120, 40, (900, 1800, 3)), 0, 255).astype(np.uint8)
        base = cv2.GaussianBlur(base, (0, 0), 3)
        for x in range(50, 1750, 90):
            cv2.circle(base, (x, 450), 14, (250, 250, 250), -1)
        views = [base[100:820, s:s + 1280].copy() for s in (0, 140, 280, 420)]
        M, inl = mosaic_map.chain_transforms(views)
        self.assertEqual(len(M), 4)
        self.assertAlmostEqual(abs(M[3][0, 2]), 420, delta=8)
        mos, _ = mosaic_map.build_mosaic(views, M)
        self.assertGreater(mos.shape[1], 1600)


class AnalyzeCli(unittest.TestCase):
    def test_image_end_to_end_with_fake_detector(self):
        import analyze

        class Fake:
            uses_model_tracking = False
            def __init__(self, *a, **k): pass
            def __call__(self, frame): return [car(0), car(2)]

        vision_core.YoloDetector = Fake
        with tempfile.TemporaryDirectory() as d:
            img = Path(d) / "lot.png"
            cv2.imwrite(str(img), lot_image())
            sp = Path(d) / "sp.json"
            sp.write_text(json.dumps(spaces()))
            out = Path(d) / "out"
            code = analyze.main(["--source", str(img), "--spaces", str(sp), "--out", str(out)])
            self.assertEqual(code, 0)
            rep = json.loads((out / "result.json").read_text())
            self.assertEqual(rep["summary"][OCCUPIED], 2)
            self.assertEqual(rep["summary"][FREE], 2)
            self.assertTrue((out / "annotated.jpg").exists())

    def test_auto_map_then_measure(self):
        import analyze

        class Fake:
            uses_model_tracking = False
            def __init__(self, *a, **k): pass
            def __call__(self, frame): return [car(1)]

        vision_core.YoloDetector = Fake
        with tempfile.TemporaryDirectory() as d:
            img = Path(d) / "lot.png"
            cv2.imwrite(str(img), lot_image())
            out = Path(d) / "out"
            code = analyze.main(["--source", str(img), "--auto-map", "--out", str(out)])
            self.assertEqual(code, 0)
            mp = json.loads((out / "mapping.json").read_text())
            self.assertEqual(mp["status"], "proposed")
            self.assertGreaterEqual(len(mp["spaces"]), 3)

    def test_rejects_bad_inputs(self):
        import analyze
        self.assertEqual(analyze.main(["--source", "no-existe.png", "--auto-map"]), 2)
        self.assertEqual(analyze.main(["--source", "archivo.txt", "--auto-map"]), 2)


if __name__ == "__main__":
    unittest.main()
