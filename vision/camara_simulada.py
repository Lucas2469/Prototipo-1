#!/usr/bin/env python3
"""
Cámara IP SIMULADA para probar el sistema sin tener una cámara de verdad.

Publica un video (por defecto parking_test.mp4) en bucle, igual que una cámara IP por HTTP:
  http://127.0.0.1:8081/video.mjpg    -> video MJPEG (lo que abre el asistente y el detector)
  http://127.0.0.1:8081/snapshot.jpg  -> una foto

Uso (desde la carpeta vision):
  .\\venv\\Scripts\\python.exe camara_simulada.py
  .\\venv\\Scripts\\python.exe camara_simulada.py --video otro.mp4 --puerto 8082
  .\\venv\\Scripts\\python.exe camara_simulada.py --red      (visible para «Buscar cámaras en mi red»)

Por defecto solo responde en ESTA PC (127.0.0.1). Con --red escucha en la red local para que la
búsqueda automática la encuentre; Windows puede preguntar por el firewall: permita solo «Redes privadas».
No pide usuario ni contraseña (es solo para pruebas). No reemplaza la prueba con una cámara real.
"""
from __future__ import annotations

import argparse
import socket
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

HERE = Path(__file__).resolve().parent


class VideoLoop:
    """Lee el video en bucle a su velocidad original y guarda el último cuadro como JPEG."""

    def __init__(self, path: Path, max_width: int = 1280, quality: int = 80) -> None:
        import cv2  # noqa: PLC0415

        self.cv2 = cv2
        self.cap = cv2.VideoCapture(str(path))
        if not self.cap.isOpened():
            raise SystemExit(f"No se pudo abrir el video: {path}")
        fps = self.cap.get(cv2.CAP_PROP_FPS)
        self.delay = 1.0 / fps if fps and 1 <= fps <= 60 else 1 / 15
        self.max_width = max_width
        self.quality = quality
        self.frame: bytes | None = None
        self.seq = 0
        self.cond = threading.Condition()
        threading.Thread(target=self._run, daemon=True).start()

    def _run(self) -> None:
        cv2 = self.cv2
        while True:
            started = time.time()
            ok, img = self.cap.read()
            if not ok:
                self.cap.set(cv2.CAP_PROP_POS_FRAMES, 0)  # vuelve al inicio: bucle
                continue
            if img.shape[1] > self.max_width:
                scale = self.max_width / img.shape[1]
                img = cv2.resize(img, (self.max_width, int(img.shape[0] * scale)))
            ok, buf = cv2.imencode(".jpg", img, [cv2.IMWRITE_JPEG_QUALITY, self.quality])
            if ok:
                with self.cond:
                    self.frame = buf.tobytes()
                    self.seq += 1
                    self.cond.notify_all()
            time.sleep(max(0.0, self.delay - (time.time() - started)))

    def wait(self, last_seq: int, timeout: float = 5.0) -> tuple[int, bytes | None]:
        with self.cond:
            self.cond.wait_for(lambda: self.seq != last_seq and self.frame is not None, timeout)
            return self.seq, self.frame


def make_handler(loop: VideoLoop):
    class Handler(BaseHTTPRequestHandler):
        server_version = "CamaraSimulada/1.0"

        def log_message(self, fmt, *args):  # silencioso
            pass

        def do_GET(self):
            path = self.path.split("?", 1)[0]
            if path in ("/snapshot.jpg", "/shot.jpg"):
                _, frame = loop.wait(-1)
                if not frame:
                    self.send_error(503, "Sin imagen todavía")
                    return
                self.send_response(200)
                self.send_header("Content-Type", "image/jpeg")
                self.send_header("Content-Length", str(len(frame)))
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                self.wfile.write(frame)
                return
            if path in ("/video.mjpg", "/video", "/mjpeg"):
                self.send_response(200)
                self.send_header("Content-Type", "multipart/x-mixed-replace; boundary=frame")
                self.send_header("Cache-Control", "no-store")
                self.end_headers()
                seq = 0
                try:
                    while True:
                        seq, frame = loop.wait(seq)
                        if not frame:
                            continue
                        self.wfile.write(b"--frame\r\nContent-Type: image/jpeg\r\n")
                        self.wfile.write(f"Content-Length: {len(frame)}\r\n\r\n".encode())
                        self.wfile.write(frame)
                        self.wfile.write(b"\r\n")
                except (BrokenPipeError, ConnectionResetError, OSError):
                    return
            self.send_error(404, "Rutas: /video.mjpg y /snapshot.jpg")

    return Handler


def lan_ip() -> str:
    try:
        probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        probe.connect(("192.168.1.1", 1))
        ip = probe.getsockname()[0]
        probe.close()
        return ip
    except OSError:
        return "IP-DE-ESTA-PC"


def main() -> None:
    parser = argparse.ArgumentParser(description="Cámara IP simulada a partir de un video (solo para pruebas)")
    parser.add_argument("--video", default=str(HERE / "parking_test.mp4"))
    parser.add_argument("--puerto", type=int, default=8081)
    parser.add_argument("--red", action="store_true", help="Escuchar en la red local (para la búsqueda automática)")
    args = parser.parse_args()

    video = Path(args.video)
    if not video.is_file():
        raise SystemExit(f"No existe el video: {video}. Use --video con la ruta de un .mp4")
    loop = VideoLoop(video)
    host = "0.0.0.0" if args.red else "127.0.0.1"
    server = ThreadingHTTPServer((host, args.puerto), make_handler(loop))
    shown = lan_ip() if args.red else "127.0.0.1"
    print(f"Cámara simulada con «{video.name}» en bucle.")
    print(f"  Video: http://{shown}:{args.puerto}/video.mjpg")
    print(f"  Foto:  http://{shown}:{args.puerto}/snapshot.jpg")
    print("En la web: Cámaras → Agregar cámara → Escribir los datos → marca «Otra», IP "
          f"{shown}, y en Opciones avanzadas: HTTP / MJPEG, puerto {args.puerto}, ruta /video.mjpg")
    print("Ctrl+C para cerrar.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nCámara simulada cerrada.")


if __name__ == "__main__":
    main()
