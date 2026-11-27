"""
Pruebas de oclusión (cámara lateral) del motor de ocupación: un cajón tapado por
un auto de adelante nunca se declara libre. Equivalente a src/core/occupancyEngine.test.ts.

    cd vision
    python test_occlusion.py
"""

import unittest

from geometry import rect_to_polygon
from occupancy_engine import FREE, OCCUPIED, UNKNOWN, EngineConfig, OccupancyEngine
from tracking import Track

W, H = 1000, 500
FRONT = {"x": 0.2, "y": 0.6, "w": 0.3, "h": 0.3}   # cajón de adelante (abajo en la imagen)
BACK = {"x": 0.2, "y": 0.35, "w": 0.3, "h": 0.25}  # cajón de atrás (arriba)
SIDE = {"x": 0.6, "y": 0.6, "w": 0.3, "h": 0.3}

CAR_FRONT = {"x": 0.21, "y": 0.45, "w": 0.28, "h": 0.43}  # auto alto adelante: tapa el cajón de atrás
CAR_BACK = {"x": 0.21, "y": 0.2, "w": 0.28, "h": 0.38}


def engine(**cfg):
    spaces = {"adelante": rect_to_polygon(FRONT, W, H), "atras": rect_to_polygon(BACK, W, H), "costado": rect_to_polygon(SIDE, W, H)}
    base = dict(assume_stationary=True, dwell_occupied_s=0.0, dwell_free_s=0.0, dwell_unknown_s=0.0)
    base.update(cfg)
    return OccupancyEngine(spaces, (W, H), EngineConfig(**base))


def tracks(*boxes):
    out = []
    for i, box in enumerate(boxes):
        cx, cy = box["x"] + box["w"] / 2, box["y"] + box["h"] / 2
        out.append(Track(id=i + 1, box=box, confidence=0.9, first_seen=0.0, last_seen=0.0, hits=5, history=[(0.0, cx, cy)]))
    return out


class Occlusion(unittest.TestCase):
    def test_empty_visible_spaces_are_free(self):
        st = engine().step([], 0.0)
        self.assertEqual({k: v.state for k, v in st.items()}, {"adelante": FREE, "atras": FREE, "costado": FREE})

    def test_space_hidden_behind_front_car_is_unknown_not_free(self):
        st = engine().step(tracks(CAR_FRONT), 0.0)
        self.assertEqual(st["adelante"].state, OCCUPIED)
        self.assertEqual(st["atras"].state, UNKNOWN)
        self.assertIn("tapado", st["atras"].reason)
        self.assertEqual(st["costado"].state, FREE)

    def test_visible_back_car_counts(self):
        st = engine().step(tracks(CAR_FRONT, CAR_BACK), 0.0)
        self.assertEqual(st["atras"].state, OCCUPIED)

    def test_back_car_does_not_hide_front_space(self):
        st = engine().step(tracks(CAR_BACK), 0.0)
        self.assertEqual(st["atras"].state, OCCUPIED)
        self.assertEqual(st["adelante"].state, FREE)

    def test_occupied_space_stays_occupied_while_covered_within_hold(self):
        eng = engine(occluded_hold_s=60.0)
        eng.step(tracks(CAR_BACK), 0.0)
        st = eng.step(tracks(CAR_FRONT), 10.0)
        self.assertEqual(st["atras"].state, OCCUPIED)
        self.assertIn("tapado", st["atras"].reason)

    def test_after_hold_covered_space_becomes_unknown(self):
        eng = engine(occluded_hold_s=60.0)
        eng.step(tracks(CAR_BACK), 0.0)
        st = eng.step(tracks(CAR_FRONT), 120.0)
        self.assertEqual(st["atras"].state, UNKNOWN)

    def test_free_space_covered_becomes_unknown(self):
        eng = engine()
        eng.step([], 0.0)
        st = eng.step(tracks(CAR_FRONT), 1.0)
        self.assertEqual(st["atras"].state, UNKNOWN)

    def test_top_down_has_no_occlusion(self):
        st = engine(top_down=True).step(tracks(CAR_FRONT), 0.0)
        self.assertNotIn("tapado", st["atras"].reason)



class SmallCarInsideBigSpace(unittest.TestCase):
    """Igual que en occupancyEngine.test.ts: un auto que cae entero dentro de un cajón grande lo ocupa."""

    BIG = {"x": 0.1, "y": 0.25, "w": 0.106, "h": 0.444}

    def classify(self, box):
        eng = OccupancyEngine({"grande": rect_to_polygon(self.BIG, W, H)}, (W, H),
                              EngineConfig(assume_stationary=True, dwell_occupied_s=0.0, dwell_free_s=0.0, dwell_unknown_s=0.0))
        return eng.step(tracks(box), 0.0)["grande"]

    def test_small_car_fully_inside_is_occupied(self):
        st = self.classify({"x": 0.11, "y": 0.31, "w": 0.078, "h": 0.305})
        self.assertEqual((st.state, st.reason), (OCCUPIED, "vehículo dentro del cajón"))

    def test_car_only_poking_in_stays_unknown(self):
        self.assertEqual(self.classify({"x": 0.16, "y": 0.45, "w": 0.2, "h": 0.3}).state, UNKNOWN)


if __name__ == "__main__":
    unittest.main()
