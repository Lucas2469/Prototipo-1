"""
Pruebas de la geometría del detector, sin cámara ni base de datos.

Verifican que `detect.py` decide lo mismo que `src/core/vision.ts` (probado
con Vitest en el frontend): si las dos implementaciones se separan, la app y
el detector mostrarían cosas distintas sobre el mismo fotograma.

Correr desde la carpeta vision/:

    python test_geometry.py

No necesita instalar nada: reemplaza con módulos vacíos las dependencias
pesadas (OpenCV, Ultralytics, Firebase) porque estas funciones son
matemáticas puras y no las usan.
"""

import sys
import types
import unittest

# --------------------------------------------------------------------------- #
# Sustitutos de las dependencias pesadas, solo para poder importar detect.py
# --------------------------------------------------------------------------- #

try:  # OpenCV real si está instalado: otras pruebas (test_pipeline) necesitan leer video
    import cv2  # noqa: F401
except ImportError:
    sys.modules.setdefault("cv2", types.ModuleType("cv2"))
for name in ("ultralytics", "firebase_admin"):
    sys.modules.setdefault(name, types.ModuleType(name))

sys.modules["ultralytics"].YOLO = object
sys.modules["firebase_admin"].credentials = types.SimpleNamespace(Certificate=None)
sys.modules["firebase_admin"].firestore = types.SimpleNamespace(client=None)
sys.modules["firebase_admin"].initialize_app = lambda *a, **k: None

google = sys.modules.setdefault("google", types.ModuleType("google"))
cloud = sys.modules.setdefault("google.cloud", types.ModuleType("google.cloud"))
firestore_v1 = sys.modules.setdefault(
    "google.cloud.firestore_v1", types.ModuleType("google.cloud.firestore_v1")
)
base_query = sys.modules.setdefault(
    "google.cloud.firestore_v1.base_query",
    types.ModuleType("google.cloud.firestore_v1.base_query"),
)
base_query.FieldFilter = object
google.cloud = cloud
cloud.firestore_v1 = firestore_v1
firestore_v1.base_query = base_query

import detect  # noqa: E402  (va después de los sustitutos a propósito)


def box(x, y, w, h):
    return {"x": x, "y": y, "w": w, "h": h}


def vehicle(x, y, w, h, confidence=0.9, angle=None, state=None):
    detection = {"confidence": confidence, "box": box(x, y, w, h)}
    if angle is not None:
        detection["angle"] = angle
    if state is not None:
        detection["state"] = state
    return detection


# Cuatro cajones en fila, iguales a los que genera el mapeo automático
ROIS = [
    ("sp-1", box(0.05, 0.5, 0.2, 0.3)),
    ("sp-2", box(0.30, 0.5, 0.2, 0.3)),
    ("sp-3", box(0.55, 0.5, 0.2, 0.3)),
    ("sp-4", box(0.80, 0.5, 0.15, 0.3)),
]


class OccupancyTests(unittest.TestCase):
    def test_vehiculo_encima_del_cajon_lo_marca_ocupado(self):
        detections = [vehicle(0.31, 0.51, 0.18, 0.28)]
        result = detect.compute_occupancy(ROIS, detections, 0.35)
        self.assertTrue(result["sp-2"][0])
        self.assertFalse(result["sp-1"][0])
        self.assertFalse(result["sp-3"][0])

    def test_sin_detecciones_todos_quedan_libres(self):
        result = detect.compute_occupancy(ROIS, [], 0.35)
        self.assertFalse(any(occupied for occupied, _ in result.values()))

    def test_un_roce_no_alcanza_para_ocupar(self):
        # Apenas toca la esquina del cajón 3
        detections = [vehicle(0.72, 0.75, 0.05, 0.05)]
        result = detect.compute_occupancy(ROIS, detections, 0.35)
        self.assertFalse(result["sp-3"][0])


class MisplacedTests(unittest.TestCase):
    def test_vehiculo_sobre_dos_cajones(self):
        # Mitad en el cajón 1 y mitad en el 2
        detections = [vehicle(0.15, 0.5, 0.25, 0.3)]
        findings = detect.detect_misplaced(ROIS, detections)
        self.assertEqual(findings[0][1], "double_occupancy")

    def test_vehiculo_en_la_calzada_es_doble_fila(self):
        detections = [vehicle(0.30, 0.05, 0.2, 0.2)]
        findings = detect.detect_misplaced(ROIS, detections)
        self.assertEqual(findings[0][1], "double_parking")

    def test_vehiculo_bien_estacionado_no_genera_reporte(self):
        detections = [vehicle(0.31, 0.51, 0.18, 0.28)]
        self.assertEqual(detect.detect_misplaced(ROIS, detections), [])

    def test_vehiculo_torcido_dentro_del_cajon(self):
        # Bien encajado pero girado 40°: solo se detecta con modelo orientado
        detections = [vehicle(0.31, 0.51, 0.18, 0.28, angle=40)]
        findings = detect.detect_misplaced(ROIS, detections, angle_tolerance=25)
        self.assertEqual(findings[0][1], "misaligned")
        self.assertEqual(findings[0][3], 40.0)

    def test_desviacion_menor_a_la_tolerancia_se_acepta(self):
        detections = [vehicle(0.31, 0.51, 0.18, 0.28, angle=10)]
        self.assertEqual(detect.detect_misplaced(ROIS, detections, 25), [])

    def test_sin_angulo_no_se_evalua_la_alineacion(self):
        detections = [vehicle(0.31, 0.51, 0.18, 0.28)]
        self.assertEqual(detect.detect_misplaced(ROIS, detections, 5), [])


class AngleTests(unittest.TestCase):
    def test_un_rectangulo_girado_180_es_el_mismo(self):
        self.assertEqual(detect.angle_difference(175, 0), 5.0)
        self.assertEqual(detect.angle_difference(90, 0), 90.0)
        self.assertEqual(detect.angle_difference(45, 40), 5.0)


class OccupancyModelTests(unittest.TestCase):
    """Modelos entrenados sobre estacionamientos (PKLot): las clases mandan."""

    def test_usa_la_clase_del_modelo(self):
        detections = [
            vehicle(0.05, 0.5, 0.2, 0.3, state="occupied"),
            vehicle(0.30, 0.5, 0.2, 0.3, state="empty"),
        ]
        result = detect.compute_occupancy_from_classes(ROIS, detections, 0.45)
        self.assertTrue(result["sp-1"][0])
        self.assertFalse(result["sp-2"][0])

    def test_cajon_que_el_modelo_no_vio_queda_con_confianza_baja(self):
        result = detect.compute_occupancy_from_classes(ROIS, [], 0.45)
        self.assertEqual(result["sp-3"], (False, 0.5))


class ModelRegistryTests(unittest.TestCase):
    def test_las_claves_del_catalogo_resuelven_a_sus_pesos(self):
        self.assertEqual(detect.resolve_model("yolov8n"), ("yolov8n.pt", "vehicle"))
        self.assertEqual(detect.resolve_model("yolov8n-obb"), ("yolov8n-obb.pt", "oriented"))

    def test_una_ruta_cualquiera_se_acepta_y_se_deduce_despues(self):
        self.assertEqual(detect.resolve_model("mis_pesos.pt"), ("mis_pesos.pt", None))

    def test_cada_familia_filtra_las_clases_que_le_sirven(self):
        self.assertEqual(detect.classes_for("vehicle"), detect.VEHICLE_CLASS_IDS)
        self.assertEqual(detect.classes_for("oriented"), detect.DOTA_VEHICLE_CLASS_IDS)
        self.assertIsNone(detect.classes_for("occupancy"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
