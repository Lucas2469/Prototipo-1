"""
Prueba de humo del detector completo con un video real y piezas falsas
(modelo y Firestore simulados). Verifica que el bucle principal lee, filtra,
estabiliza y escribe sin errores, y que no escribe de más.

    cd vision
    python test_pipeline.py

Requiere OpenCV y el video parking_test.mp4 (los dos ya vienen con el
proyecto). NO requiere Ultralytics ni credenciales de Firebase.
"""

import sys
import types
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
VIDEO = HERE / "parking_test.mp4"

# --- Sustitutos de dependencias pesadas -------------------------------------
for name in (
    "ultralytics",
    "firebase_admin",
    "google",
    "google.cloud",
    "google.cloud.firestore_v1",
    "google.cloud.firestore_v1.base_query",
):
    sys.modules.setdefault(name, types.ModuleType(name))


class _FakeYOLO:
    task = "detect"
    names = {2: "car"}
    calls = 0

    def __init__(self, *_a, **_k):
        pass

    def __call__(self, frame, **_k):
        type(self).calls += 1
        return [_FakeResult(frame.shape[1], frame.shape[0])]


class _Tensor(list):
    def tolist(self):
        return list(self)


class _FakeBox:
    def __init__(self, x1, y1, x2, y2, conf):
        self.xyxy = [_Tensor([x1, y1, x2, y2])]
        self.conf = [conf]
        self.cls = [2]


class _FakeResult:
    obb = None

    def __init__(self, w, h):
        # Un auto sobre el cajón "a" y un fantasma diminuto que el filtro debe quitar.
        self.boxes = [
            _FakeBox(0.10 * w, 0.10 * h, 0.30 * w, 0.40 * h, 0.9),
            _FakeBox(0.70 * w, 0.70 * h, 0.701 * w, 0.701 * h, 0.8),
        ]

    def plot(self):
        raise AssertionError("no debería llamarse sin --display")


sys.modules["ultralytics"].YOLO = _FakeYOLO
sys.modules["firebase_admin"].credentials = types.SimpleNamespace(Certificate=None)
sys.modules["firebase_admin"].firestore = types.SimpleNamespace(client=None)
sys.modules["google.cloud.firestore_v1.base_query"].FieldFilter = lambda *a, **k: None

sys.path.insert(0, str(HERE))
import detect  # noqa: E402


class _Doc:
    exists = True

    def __init__(self, log, path):
        self.log, self.path = log, path

    def get(self):
        return self

    def to_dict(self):
        return {"name": "Carril de prueba"}

    def set(self, data, merge=False):
        self.log.append(("set", self.path, data))

    def update(self, data):
        self.log.append(("update", self.path, data))


class _Batch:
    def __init__(self, log):
        self.log = log

    def update(self, ref, data):
        self.log.append(("batch.update", ref.path, data))

    def commit(self):
        self.log.append(("commit", "", {}))


class _Collection:
    def __init__(self, log, name):
        self.log, self.name = log, name

    def document(self, doc_id):
        return _Doc(self.log, f"{self.name}/{doc_id}")

    def add(self, data):
        self.log.append(("add", self.name, data))


class _FakeDb:
    def __init__(self):
        self.log = []

    def collection(self, name):
        return _Collection(self.log, name)

    def batch(self):
        return _Batch(self.log)


class PipelineTest(unittest.TestCase):
    @unittest.skipUnless(VIDEO.exists(), "falta parking_test.mp4")
    def test_runs_end_to_end_and_writes_only_changes(self):
        db = _FakeDb()
        spaces = [
            ("a", {"number": 1, "label": "A1", "roi": {"x": 0.10, "y": 0.10, "w": 0.20, "h": 0.30}}),
            ("b", {"number": 2, "label": "A2", "roi": {"x": 0.50, "y": 0.10, "w": 0.20, "h": 0.30}}),
        ]
        # Otras pruebas (test_geometry, test_parking_tracker) importan detect.py antes con YOLO=object:
        # detect ya guardó ese YOLO al importarse, así que el sustituto se fija aquí, en el propio módulo.
        detect.YOLO = _FakeYOLO
        detect.init_firestore = lambda _path: db
        detect.get_ordered_spaces = lambda _db, _lane: spaces
        detect.get_lane_status = lambda _db, _lane: "active"

        sys.argv = [
            "detect.py", "--source", str(VIDEO), "--lane-id", "lane-x", "--camera-id", "cam-x",
            "--interval", "0.3", "--max-fps", "30", "--heartbeat", "600", "--heartbeat-camera", "0.2",
            "--no-quality-check", "--engine", "legacy",
        ]
        detect.main()

        writes = [e for e in db.log if e[0] == "batch.update" and e[1] == "spaces/a"]
        self.assertGreaterEqual(_FakeYOLO.calls, 1, "el modelo nunca se ejecutó")
        # El estado nunca cambia durante el video falso: una sola escritura de estado
        # (la inicial); sin la compuerta serían decenas.
        self.assertEqual(len(writes), 1, f"se esperaba 1 escritura, hubo {len(writes)}")
        self.assertEqual(writes[0][2]["status"], "occupied")
        b_write = [e for e in db.log if e[0] == "batch.update" and e[1] == "spaces/b"][0]
        self.assertEqual(b_write[2]["status"], "available")

        heartbeats = [e for e in db.log if e[0] == "set" and e[1] == "cameras/cam-x" and "diagnostics" in e[2]]
        self.assertTrue(heartbeats, "no hubo latido de cámara")
        self.assertNotIn("precision", heartbeats[0][2]["diagnostics"], "no se debe inventar la precisión")
        self.assertEqual(db.log[-1][2].get("status"), "offline", "al terminar debe marcar la cámara desconectada")


if __name__ == "__main__":
    unittest.main(verbosity=2)
