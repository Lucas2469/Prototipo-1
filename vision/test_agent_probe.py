"""
Pruebas del asistente de cámaras: prueba de conexión (/probe), credenciales guardadas en la PC
(/credentials) y control de origen. Usan servidores locales simulados: no necesitan cámaras.

    cd vision
    python test_agent_probe.py
"""

import base64
import json
import socket
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import cv2
import numpy as np

import agent
import secret_store

JPEG = cv2.imencode(".jpg", np.full((720, 1280, 3), 90, np.uint8))[1].tobytes()


def serve(handler_cls):
    server = ThreadingHTTPServer(("127.0.0.1", 0), handler_cls)
    threading.Thread(target=server.serve_forever, daemon=True).start()
    return server


class SnapshotCamera(BaseHTTPRequestHandler):
    """Cámara HTTP falsa: /snapshot.jpg con usuario admin / clave 1234 (Basic)."""

    def log_message(self, *a):
        pass

    def do_GET(self):
        expected = "Basic " + base64.b64encode(b"admin:1234").decode()
        if self.path != "/snapshot.jpg":
            self.send_response(404)
            self.end_headers()
            return
        if self.headers.get("Authorization") != expected:
            self.send_response(401)
            self.send_header("WWW-Authenticate", 'Basic realm="cam"')
            self.end_headers()
            return
        self.send_response(200)
        self.send_header("Content-Type", "image/jpeg")
        self.send_header("Content-Length", str(len(JPEG)))
        self.end_headers()
        self.wfile.write(JPEG)


class FakeRtsp:
    """Servidor RTSP mínimo: responde DESCRIBE con 404 salvo en la ruta buena (401: pide clave)."""

    def __init__(self, good_path):
        self.good_path = good_path
        self.sock = socket.socket()
        self.sock.bind(("127.0.0.1", 0))
        self.sock.listen(8)
        self.port = self.sock.getsockname()[1]
        threading.Thread(target=self.loop, daemon=True).start()

    def loop(self):
        while True:
            try:
                conn, _ = self.sock.accept()
            except OSError:
                return
            with conn:
                head = conn.recv(1024).decode("latin-1")
                code = "401 Unauthorized" if self.good_path in head.split("\r\n")[0] else "404 Not Found"
                conn.sendall(f"RTSP/1.0 {code}\r\nCSeq: 2\r\n\r\n".encode())


class SecretStore(unittest.TestCase):
    def setUp(self):
        self.path = Path(tempfile.mkdtemp()) / "camaras.local.json"

    def test_save_load_delete(self):
        secret_store.save("cam-1", "admin", "clave secreta", self.path)
        self.assertEqual(secret_store.load("cam-1", self.path), ("admin", "clave secreta"))
        import os
        import sys
        if sys.platform != "win32":  # en Windows va cifrado con DPAPI; aquí, solo legible por el dueño
            self.assertEqual(os.stat(self.path).st_mode & 0o777, 0o600)
        self.assertTrue(secret_store.delete("cam-1", self.path))
        self.assertIsNone(secret_store.load("cam-1", self.path))

    def test_rejects_bad_ids(self):
        with self.assertRaises(ValueError):
            secret_store.save("../etc/passwd", "a", "b", self.path)

    def test_shared_location_and_legacy_fallback(self):
        folder = Path(tempfile.mkdtemp())
        original = (secret_store.DEFAULT_PATH, secret_store.LEGACY_PATH)
        try:
            secret_store.DEFAULT_PATH = folder / "nuevo" / "camaras.local.json"  # la carpeta aún no existe
            secret_store.LEGACY_PATH = folder / "viejo.json"
            secret_store.save("cam-vieja", "u", "p", secret_store.LEGACY_PATH)
            self.assertEqual(secret_store.load("cam-vieja"), ("u", "p"))  # se sigue leyendo el archivo antiguo
            secret_store.save("cam-nueva", "a", "b")  # crea la carpeta compartida
            self.assertEqual(secret_store.load("cam-nueva"), ("a", "b"))
            self.assertTrue(secret_store.DEFAULT_PATH.exists())
        finally:
            secret_store.DEFAULT_PATH, secret_store.LEGACY_PATH = original

    def test_inject_and_redact(self):
        url = secret_store.inject("rtsp://192.168.1.50:554/Streaming/Channels/101", ("admin", "p@ss:1"))
        self.assertEqual(url, "rtsp://admin:p%40ss%3A1@192.168.1.50:554/Streaming/Channels/101")
        self.assertEqual(secret_store.inject("rtsp://u:p@h/x", ("a", "b")), "rtsp://u:p@h/x")
        self.assertEqual(secret_store.redact(f"no abre {url}"), "no abre rtsp://***@192.168.1.50:554/Streaming/Channels/101")


class ProbeHttp(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = serve(SnapshotCamera)
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()

    def test_ok_with_right_credentials(self):
        result = agent.probe_stream(self.base + "/snapshot.jpg", "admin", "1234")
        self.assertTrue(result["ok"], result)
        self.assertEqual((result["width"], result["height"]), (1280, 720))
        self.assertEqual(result["hints"], [])

    def test_wrong_password(self):
        result = agent.probe_stream(self.base + "/snapshot.jpg", "admin", "mala")
        self.assertEqual(result["code"], "auth")

    def test_wrong_path(self):
        self.assertEqual(agent.probe_stream(self.base + "/otra.jpg", "admin", "1234")["code"], "not_found")

    def test_nothing_listening(self):
        free = socket.socket()
        free.bind(("127.0.0.1", 0))
        port = free.getsockname()[1]
        free.close()
        self.assertEqual(agent.probe_stream(f"http://127.0.0.1:{port}/x.jpg")["code"], "unreachable")


class ProbeRules(unittest.TestCase):
    def test_public_addresses_are_refused(self):
        self.assertEqual(agent.probe_stream("rtsp://8.8.8.8:554/live")["code"], "not_private")

    def test_credentials_inside_url_are_refused(self):
        result = agent.probe_stream("rtsp://admin:1234@192.168.1.50/live")
        self.assertEqual(result["code"], "bad_url")

    def test_bad_scheme(self):
        self.assertEqual(agent.probe_stream("ftp://192.168.1.50/x")["code"], "bad_url")

    def test_low_resolution_hint(self):
        self.assertTrue(agent.quality_hints(640, 360, 15))
        self.assertFalse(agent.quality_hints(1920, 1080, 15))


class ProbeRtsp(unittest.TestCase):
    def test_finds_the_brand_path_and_never_returns_the_password(self):
        fake = FakeRtsp("/cam/realmonitor")
        opened = []
        original = agent._open_frame

        def fake_open(url, timeout_s):
            opened.append(url)
            return ("admin:1234@" in url and "/cam/realmonitor" in url), 1920, 1080, 25.0, "h264"

        agent._open_frame = fake_open
        try:
            result = agent.probe_stream(
                f"rtsp://127.0.0.1:{fake.port}/Streaming/Channels/101", "admin", "1234",
                ["/cam/realmonitor?channel=1&subtype=0", "/stream1"],
            )
        finally:
            agent._open_frame = original
        self.assertTrue(result["ok"], result)
        self.assertIn("/cam/realmonitor", result["url"])
        self.assertNotIn("1234", json.dumps(result))
        self.assertTrue(all("/Streaming" not in u for u in opened))  # la ruta con 404 ni se intenta abrir

    def test_wrong_password_on_rtsp(self):
        fake = FakeRtsp("/live")
        original = agent._open_frame
        agent._open_frame = lambda url, timeout_s: (False, 0, 0, 0.0, "")
        try:
            result = agent.probe_stream(f"rtsp://127.0.0.1:{fake.port}/live", "admin", "mala")
        finally:
            agent._open_frame = original
        self.assertEqual(result["code"], "auth")

    def test_open_frame_reads_a_real_video(self):
        path = Path(tempfile.mkdtemp()) / "v.avi"
        writer = cv2.VideoWriter(str(path), cv2.VideoWriter_fourcc(*"MJPG"), 10, (320, 240))
        for _ in range(10):
            writer.write(np.full((240, 320, 3), 50, np.uint8))
        writer.release()
        ok, w, h, fps, _codec = agent._open_frame(str(path), 5.0)
        self.assertTrue(ok)
        self.assertEqual((w, h), (320, 240))


class Endpoints(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.store = Path(tempfile.mkdtemp()) / "camaras.local.json"
        cls.original_path = secret_store.DEFAULT_PATH
        secret_store.DEFAULT_PATH = cls.store
        cls.server = serve(agent.Handler)
        cls.url = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        secret_store.DEFAULT_PATH = cls.original_path

    def post(self, path, body, origin="http://localhost:5173"):
        data = json.dumps(body).encode()
        req = urllib.request.Request(self.url + path, data=data, method="POST",
                                     headers={"Content-Type": "application/json", "Origin": origin})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, json.loads(resp.read())
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read() or b"{}")

    def test_credentials_are_stored_on_this_pc(self):
        status, body = self.post("/credentials", {"cameraId": "cam-9", "user": "admin", "pass": "1234"})
        self.assertEqual((status, body.get("stored")), (200, "local"))
        self.assertEqual(secret_store.load("cam-9"), ("admin", "1234"))

    def test_foreign_origin_is_refused(self):
        status, _ = self.post("/credentials", {"cameraId": "cam-9", "user": "x", "pass": "y"}, origin="https://sitio-malo.com")
        self.assertEqual(status, 403)

    def test_probe_endpoint(self):
        status, body = self.post("/probe", {"url": "rtsp://8.8.8.8/live"})
        self.assertEqual((status, body["code"]), (200, "not_private"))

    def get(self, path, origin="http://localhost:5173"):
        req = urllib.request.Request(self.url + path, headers={"Origin": origin})
        try:
            with urllib.request.urlopen(req, timeout=10) as resp:
                return resp.status, {}
        except urllib.error.HTTPError as err:
            return err.code, json.loads(err.read() or b"{}")

    def test_stream_token_keeps_password_out_of_the_url(self):
        status, body = self.post("/stream", {"url": "rtsp://192.168.1.64/Streaming/Channels/101", "user": "admin", "pass": "clave"})
        self.assertEqual(status, 200)
        self.assertNotIn("clave", json.dumps(body))
        self.assertEqual(agent.STREAMS.get(body["token"]), ("rtsp://192.168.1.64/Streaming/Channels/101", "admin", "clave"))

    def test_stream_rejects_public_hosts_and_inline_credentials(self):
        self.assertEqual(self.post("/stream", {"url": "rtsp://8.8.8.8/live"})[0], 403)
        self.assertEqual(self.post("/stream", {"url": "rtsp://admin:clave@192.168.1.64/live"})[0], 400)

    def test_credentials_in_query_string_are_refused(self):
        status, body = self.get("/mjpeg?src=rtsp%3A%2F%2F192.168.1.64%2Flive&user=admin&pass=clave")
        self.assertEqual(status, 400)
        self.assertIn("POST /stream", body["error"])
        self.assertEqual(self.get("/fetch?url=http%3A%2F%2Fadmin%3Aclave%4010.0.0.5%2Fshot.jpg")[0], 400)
        self.assertEqual(self.get("/mjpeg?t=token-falso")[0], 400)


class StreamTokenTests(unittest.TestCase):
    def test_expires_and_is_bounded(self):
        tokens = agent.StreamTokens(ttl_s=10, max_items=2)
        a = tokens.create("rtsp://10.0.0.1/a", "u", "p", now=0)
        self.assertIsNotNone(tokens.get(a, now=5))
        self.assertIsNone(tokens.get(a, now=11))
        b = tokens.create("rtsp://10.0.0.1/b", "", "", now=20)
        tokens.create("rtsp://10.0.0.1/c", "", "", now=21)
        tokens.create("rtsp://10.0.0.1/d", "", "", now=22)
        self.assertIsNone(tokens.get(b, now=23))  # el más viejo sale al llegar al máximo



class IdleExit(unittest.TestCase):
    def test_closes_itself_when_unused(self):
        server = agent.AgentServer(("127.0.0.1", 0), agent.Handler, idle_exit_s=0.5)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        watcher = threading.Thread(target=server.watch_idle, kwargs={"check_every_s": 0.1}, daemon=True)
        watcher.start()
        watcher.join(timeout=5)
        self.assertFalse(watcher.is_alive(), "el asistente debía cerrarse solo")
        server.server_close()

    def test_open_video_counts_as_use(self):
        server = agent.AgentServer(("127.0.0.1", 0), agent.Handler, idle_exit_s=60)
        server.last_activity -= 3600  # hace una hora...
        server.active = 1             # ...pero hay una vista previa abierta
        self.assertEqual(server.idle_for(), 0.0)
        server.active = 0
        self.assertGreater(server.idle_for(), 3000)
        server.server_close()

    def test_never_closes_by_default(self):
        server = agent.AgentServer(("127.0.0.1", 0), agent.Handler)
        self.assertIsNone(server.watch_idle())  # vuelve enseguida: sin cierre automático
        server.server_close()


if __name__ == "__main__":
    unittest.main()
