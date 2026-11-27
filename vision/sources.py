"""
Fuentes de imagen: foto, video y cámara en vivo, con la misma interfaz.

    for frame in source.frames(): ...

Cada fuente valida lo que abre y NUNCA inventa fotogramas: si algo no se puede
leer, lo dice (`SourceError` o `Frame.ok=False` con el motivo).
"""

from __future__ import annotations

import os
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Callable, Iterator

import cv2
import numpy as np

IMAGE_EXT = {".jpg", ".jpeg", ".png", ".bmp", ".webp"}
VIDEO_EXT = {".mp4", ".avi", ".mov", ".mkv", ".webm", ".m4v"}
MAX_IMAGE_PIXELS = 80_000_000


class SourceError(Exception):
    """La fuente no se puede abrir o leer; el mensaje es apto para mostrarse al usuario."""


@dataclass
class Frame:
    image: np.ndarray | None
    index: int
    t: float              # segundos en la línea de tiempo de la fuente (video) o desde el inicio (cámara)
    wall: float           # reloj de pared al leerlo
    ok: bool = True
    problem: str = ""


def kind_of(source: str) -> str:
    """'image' | 'video' | 'live' según el argumento recibido."""
    s = str(source)
    ext = Path(s).suffix.lower()
    if s.isdigit():
        raise SourceError("La webcam del equipo no se admite como cámara: use la URL rtsp/http de una cámara IP o un video de prueba.")
    if s.lower().startswith(("rtsp://", "rtmp://", "http://", "https://", "udp://")):
        return "live"
    if ext in IMAGE_EXT:
        return "image"
    if ext in VIDEO_EXT:
        return "video"
    raise SourceError(f"Formato no reconocido: '{s}'. Use una imagen ({', '.join(sorted(IMAGE_EXT))}), un video ({', '.join(sorted(VIDEO_EXT))}), o una URL rtsp/http de una cámara IP.")


class ImageSource:
    def __init__(self, path: str):
        self.path = Path(path)
        if self.path.suffix.lower() not in IMAGE_EXT:
            raise SourceError(f"Formato de imagen no admitido: {self.path.suffix or '(sin extensión)'}")
        if not self.path.is_file():
            raise SourceError(f"No existe el archivo: {self.path}")
        if self.path.stat().st_size == 0:
            raise SourceError("La imagen está vacía (0 bytes).")
        data = np.fromfile(str(self.path), dtype=np.uint8)  # también lee rutas con tildes en Windows
        image = cv2.imdecode(data, cv2.IMREAD_COLOR)
        if image is None:
            raise SourceError("No se pudo decodificar la imagen: el archivo está dañado o no es una imagen válida.")
        h, w = image.shape[:2]
        if h * w > MAX_IMAGE_PIXELS:
            raise SourceError(f"La imagen es demasiado grande ({w}×{h}).")
        if min(h, w) < 64:
            raise SourceError(f"La imagen es demasiado pequeña ({w}×{h}) para detectar vehículos.")
        self.image = image
        self.width, self.height = w, h

    def info(self) -> dict:
        return {"kind": "image", "width": self.width, "height": self.height, "file": self.path.name}

    def frames(self) -> Iterator[Frame]:
        yield Frame(self.image, 0, 0.0, time.time())

    def close(self) -> None:  # interfaz común
        pass


class VideoSource:
    """Video grabado. `sample_fps` limita cuántos fotogramas por segundo de video se entregan."""

    def __init__(self, path: str, sample_fps: float = 2.0, max_frames: int | None = None):
        self.path = Path(path)
        if self.path.suffix.lower() not in VIDEO_EXT:
            raise SourceError(f"Formato de video no admitido: {self.path.suffix or '(sin extensión)'}")
        if not self.path.is_file():
            raise SourceError(f"No existe el archivo: {self.path}")
        self.cap = cv2.VideoCapture(str(self.path))
        if not self.cap.isOpened():
            raise SourceError("No se pudo abrir el video (códec no soportado o archivo dañado).")
        self.fps = float(self.cap.get(cv2.CAP_PROP_FPS) or 0.0)
        if self.fps <= 0 or self.fps > 240:
            self.fps = 25.0
        self.total = int(self.cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0)
        self.width = int(self.cap.get(cv2.CAP_PROP_FRAME_WIDTH) or 0)
        self.height = int(self.cap.get(cv2.CAP_PROP_FRAME_HEIGHT) or 0)
        if not self.width or not self.height:
            raise SourceError("El video no tiene dimensiones válidas.")
        self.duration = self.total / self.fps if self.total > 0 else 0.0
        self.step = max(1, int(round(self.fps / max(0.1, sample_fps))))
        self.max_frames = max_frames
        self.read_errors = 0

    def info(self) -> dict:
        return {"kind": "video", "width": self.width, "height": self.height, "fps": round(self.fps, 2),
                "frames": self.total, "durationS": round(self.duration, 1), "sampleEvery": self.step}

    def frames(self) -> Iterator[Frame]:
        index = delivered = 0
        while True:
            if not self.cap.grab():
                break
            if index % self.step == 0:
                ok, image = self.cap.retrieve()
                t = index / self.fps
                if ok and image is not None:
                    yield Frame(image, index, t, time.time())
                else:
                    self.read_errors += 1
                    yield Frame(None, index, t, time.time(), ok=False, problem="fotograma ilegible")
                delivered += 1
                if self.max_frames and delivered >= self.max_frames:
                    break
            index += 1

    def progress(self, frame: Frame) -> float:
        return min(1.0, frame.index / self.total) if self.total > 0 else 0.0

    def close(self) -> None:
        self.cap.release()


class LiveSource:
    """Webcam, cámara IP o RTSP. Un hilo lee y guarda solo el último fotograma
    (LatestFrameReader): sin atraso acumulado y con reconexión automática."""

    def __init__(self, source: str, connect_timeout: float = 15.0, reader_factory: Callable | None = None):
        from stability import LatestFrameReader  # noqa: PLC0415

        self.source = source
        self.connect_timeout = connect_timeout
        factory = reader_factory or LatestFrameReader
        self.reader = factory(source, is_file=False)
        self._started = False
        self._last_seq = -1
        self._last_new = 0.0
        self._t0 = time.time()
        self._index = 0

    def check(self) -> None:
        """Abre la fuente y confirma que entrega imagen; si no, SourceError con el motivo."""
        if not self._started:
            self.reader.start()
            self._started = True
        deadline = time.time() + self.connect_timeout
        while time.time() < deadline:
            ok, frame, seq = self.reader.read()
            if ok and frame is not None:
                self._last_new = time.time()
                self.height, self.width = frame.shape[:2]
                return
            time.sleep(0.2)
        raise SourceError(
            f"No llegó imagen de la cámara '{_mask_credentials(str(self.source))}' en {self.connect_timeout:.0f} s. "
            "Revise que esté encendida, en la misma red, que la dirección y las credenciales sean correctas "
            "y que ninguna otra aplicación la esté usando."
        )

    def info(self) -> dict:
        return {"kind": "live", "source": _mask_credentials(self.source), "width": getattr(self, "width", 0),
                "height": getattr(self, "height", 0)}

    def frames(self, poll_s: float = 0.01) -> Iterator[Frame]:
        if not self._started:
            self.check()
        while True:
            ok, image, seq = self.reader.read()
            if ok and image is not None and seq != self._last_seq:
                self._last_seq = seq
                self._last_new = time.time()
                self._index += 1
                yield Frame(image, self._index, time.time() - self._t0, time.time())
            else:
                time.sleep(poll_s)
                if self.reader.ended:
                    return
                # Sin imagen nueva: se avisa de vez en cuando para que el consumidor pueda marcar "desactualizado"
                if self._last_new and time.time() - self._last_new > 5.0:
                    self._last_new = time.time()
                    yield Frame(None, self._index, time.time() - self._t0, time.time(), ok=False, problem="sin imagen nueva")

    def health(self) -> dict:
        age = time.time() - self._last_new if self._last_new else None
        return {"connected": bool(getattr(self.reader, "connected", False)),
                "reconnects": getattr(self.reader, "reconnects", 0),
                "frameAgeS": None if age is None else round(age, 1)}

    def close(self) -> None:
        if self._started:
            self.reader.stop()
            self._started = False


def _mask_credentials(url: str) -> str:
    """rtsp://usuario:clave@host → rtsp://***@host (nunca se imprimen ni guardan las claves)."""
    if "@" in url and "://" in url:
        scheme, rest = url.split("://", 1)
        return f"{scheme}://***@{rest.split('@', 1)[1]}"
    return url


def open_source(source: str, **kw):
    kind = kind_of(source)
    if kind == "image":
        return ImageSource(source)
    if kind == "video":
        return VideoSource(source, **{k: v for k, v in kw.items() if k in ("sample_fps", "max_frames")})
    return LiveSource(source)


class SingleInstance:
    """Impide dos procesos sobre la misma cámara (se pelearían por ella y duplicarían escrituras)."""

    def __init__(self, name: str, directory: str | None = None):
        safe = "".join(c if c.isalnum() or c in "-_" else "_" for c in name)
        self.path = Path(directory or os.path.join(os.path.expanduser("~"), ".estacionamiento")) / f"{safe}.lock"
        self.held = False

    @staticmethod
    def _alive(pid: int) -> bool:
        if pid <= 0:
            return False
        if os.name == "nt":
            import ctypes  # noqa: PLC0415

            handle = ctypes.windll.kernel32.OpenProcess(0x1000, 0, pid)  # PROCESS_QUERY_LIMITED_INFORMATION
            if handle:
                ctypes.windll.kernel32.CloseHandle(handle)
                return True
            return False
        try:
            os.kill(pid, 0)
        except ProcessLookupError:
            return False
        except PermissionError:
            return True
        return True

    def acquire(self) -> bool:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        for _ in range(2):
            try:
                fd = os.open(str(self.path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(fd, str(os.getpid()).encode())
                os.close(fd)
                self.held = True
                return True
            except FileExistsError:
                try:
                    pid = int(self.path.read_text().strip() or 0)
                except (ValueError, OSError):
                    pid = 0
                if pid and pid != os.getpid() and self._alive(pid):
                    return False
                try:
                    self.path.unlink()
                except OSError:
                    return False
        return False

    def release(self) -> None:
        if self.held:
            try:
                self.path.unlink()
            except OSError:
                pass
            self.held = False
