"""La cámara simulada entrega foto y video MJPEG que el detector (OpenCV) puede abrir."""
import tempfile
import threading
import unittest
import urllib.request
from http.server import ThreadingHTTPServer
from pathlib import Path

import cv2
import numpy as np

import camara_simulada as sim


class SimulatedCamera(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.video = Path(tempfile.mkdtemp()) / "v.avi"
        writer = cv2.VideoWriter(str(cls.video), cv2.VideoWriter_fourcc(*"MJPG"), 10, (320, 240))
        for i in range(20):
            frame = np.full((240, 320, 3), 90, np.uint8)
            cv2.rectangle(frame, (20 + i * 5, 80), (120 + i * 5, 160), (30, 30, 220), -1)
            writer.write(frame)
        writer.release()
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), sim.make_handler(sim.VideoLoop(cls.video)))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def test_snapshot_is_a_jpeg(self):
        with urllib.request.urlopen(self.base + "/snapshot.jpg", timeout=10) as resp:
            data = resp.read()
        self.assertTrue(data.startswith(b"\xff\xd8"))

    def test_mjpeg_opens_with_opencv(self):
        cap = cv2.VideoCapture(self.base + "/video.mjpg")
        ok, frame = cap.read()
        cap.release()
        self.assertTrue(ok)
        self.assertEqual(frame.shape[:2], (240, 320))


if __name__ == "__main__":
    unittest.main()
