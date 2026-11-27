"""
Estabilidad, rendimiento y control de calidad de datos del detector.

Un modelo de visión por computador, por bueno que sea, se equivoca fotograma
a fotograma: un reflejo se confunde con un auto, un peatón tapa a un vehículo
durante un segundo, la cámara se satura con el sol. Si cada lectura se escribe
tal cual en Firestore, el usuario ve cajones que parpadean entre libre y
ocupado, y eso es peor que no tener sistema.

Este módulo pone cuatro defensas entre el modelo y la base de datos. No usa
ningún modelo extra ni agente de IA: son reglas deterministas y verificables.

  1. FILTRO DE CAJAS   descarta detecciones físicamente imposibles (diminutas,
                       gigantes, deformes) y duplicados de la misma cosa.
  2. CALIDAD DE IMAGEN no se interpreta un fotograma oscuro, quemado, borroso
                       o congelado: se conserva el último estado confiable.
  3. HISTÉRESIS        un cajón solo cambia de estado tras varias lecturas
                       seguidas que lo confirman (más exigente para "libre"
                       que para "ocupado", porque soltar un cajón por error
                       cobra de menos y retenerlo por error molesta menos).
  4. COMPUERTA DE      solo se escribe si algo cambió o toca el latido, así
     ESCRITURA         se gasta menos cuota de Firestore (plan Spark).

Además, LatestFrameReader lee la cámara en un hilo aparte y entrega siempre el
fotograma MÁS RECIENTE. Sin él, un flujo RTSP acumula fotogramas en el búfer y
el sistema acaba mostrando lo que pasó hace 20 segundos (el "lag" típico).

Todo es Python estándar salvo OpenCV/NumPy, que se importan solo donde hacen
falta. Las pruebas están en test_stability.py y no necesitan cámara.
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass, field


# --------------------------------------------------------------------------- #
# 1. Filtro de cajas
# --------------------------------------------------------------------------- #

def _area(box):
    return max(0.0, box["w"]) * max(0.0, box["h"])


def _iou(a, b):
    x1 = max(a["x"], b["x"])
    y1 = max(a["y"], b["y"])
    x2 = min(a["x"] + a["w"], b["x"] + b["w"])
    y2 = min(a["y"] + a["h"], b["y"] + b["h"])
    inter = max(0.0, x2 - x1) * max(0.0, y2 - y1)
    union = _area(a) + _area(b) - inter
    return inter / union if union > 0 else 0.0


def filter_detections(
    detections,
    min_area=0.0006,
    max_area=0.65,
    max_aspect=7.0,
    dedupe_iou=0.7,
):
    """Quita detecciones imposibles y duplicadas.

    Las áreas están en fracción del fotograma (0–1). Los valores por defecto
    descartan manchas de menos de ~0,06 % del cuadro y cajas que ocupan más de
    dos tercios de la imagen (casi siempre un error de la cámara, no un auto).
    Devuelve (conservadas, descartadas).
    """
    kept = []
    dropped = 0

    for det in sorted(detections, key=lambda d: d["confidence"], reverse=True):
        box = det["box"]
        area = _area(box)
        w, h = box["w"], box["h"]
        if w <= 0 or h <= 0 or area < min_area or area > max_area:
            dropped += 1
            continue
        aspect = max(w / h, h / w)
        if aspect > max_aspect:
            dropped += 1
            continue
        if any(_iou(box, other["box"]) >= dedupe_iou for other in kept):
            dropped += 1
            continue
        kept.append(det)

    return kept, dropped


def is_implausible_count(vehicle_count, mapped_spaces, factor=3, floor=12):
    """¿Hay muchos más vehículos que cajones posibles? Casi seguro es un error
    (cámara movida, reflejos, imagen ruidosa) y no se debe escribir."""
    limit = max(floor, mapped_spaces * factor)
    return vehicle_count > limit


# --------------------------------------------------------------------------- #
# 2. Calidad de imagen
# --------------------------------------------------------------------------- #

@dataclass
class FrameQuality:
    """Revisa que el fotograma sea interpretable antes de gastar el modelo.

    Reglas (sobre la imagen en gris, 0–255):
      - muy oscuro:  brillo medio < dark_below
      - quemado:     brillo medio > bright_above
      - borroso:     varianza del laplaciano < blur_below
      - congelado:   casi idéntico al anterior durante freeze_frames lecturas
    """

    dark_below: float = 22.0
    bright_above: float = 238.0
    blur_below: float = 12.0
    freeze_diff: float = 0.25
    freeze_frames: int = 45
    _previous: object = field(default=None, repr=False)
    _same_count: int = field(default=0, repr=False)

    def check(self, frame):
        """Devuelve (ok, motivo). `motivo` es '' si todo está bien."""
        import cv2  # noqa: PLC0415 - dependencia pesada, solo si se usa
        import numpy as np  # noqa: PLC0415

        if frame is None or getattr(frame, "size", 0) == 0:
            return False, "fotograma vacío"

        small = cv2.resize(frame, (160, 90))
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY)
        brightness = float(gray.mean())

        if self._previous is not None:
            diff = float(np.abs(gray.astype("int16") - self._previous.astype("int16")).mean())
            self._same_count = self._same_count + 1 if diff < self.freeze_diff else 0
        self._previous = gray

        if self._same_count >= self.freeze_frames:
            return False, "imagen congelada (la cámara dejó de enviar video nuevo)"
        if brightness < self.dark_below:
            return False, "imagen demasiado oscura"
        if brightness > self.bright_above:
            return False, "imagen sobreexpuesta"
        sharpness = float(cv2.Laplacian(gray, cv2.CV_64F).var())
        if sharpness < self.blur_below:
            return False, "imagen borrosa o tapada"
        return True, ""


# --------------------------------------------------------------------------- #
# 3. Histéresis por cajón
# --------------------------------------------------------------------------- #

class OccupancySmoother:
    """Convierte lecturas ruidosas en estados estables.

    Cada cajón recuerda su estado confirmado. Una lectura contraria suma un
    voto; al llegar al umbral cambia de estado. Una lectura que coincide con
    el estado actual borra los votos en contra (un parpadeo aislado nunca
    acumula).

    `confirm_occupied` y `confirm_free` son números de LECTURAS consecutivas.
    Con un ciclo de 3 s, 2 y 4 lecturas equivalen a 6 s y 12 s.
    """

    def __init__(self, confirm_occupied=2, confirm_free=4):
        self.confirm_occupied = max(1, int(confirm_occupied))
        self.confirm_free = max(1, int(confirm_free))
        self._state = {}
        self._votes = {}

    def reset(self):
        self._state.clear()
        self._votes.clear()

    def update(self, readings):
        """readings: {space_id: (ocupado, confianza)} → misma forma, estabilizado.

        El primer dato de un cajón se acepta tal cual (no hay historia con la
        que contrastarlo); desde ahí manda la histéresis.
        """
        stable = {}
        for space_id, (occupied, confidence) in readings.items():
            current = self._state.get(space_id)
            if current is None:
                self._state[space_id] = occupied
                self._votes[space_id] = 0
                stable[space_id] = (occupied, confidence)
                continue

            if occupied == current:
                self._votes[space_id] = 0
                stable[space_id] = (current, confidence)
                continue

            self._votes[space_id] = self._votes.get(space_id, 0) + 1
            needed = self.confirm_occupied if occupied else self.confirm_free
            if self._votes[space_id] >= needed:
                self._state[space_id] = occupied
                self._votes[space_id] = 0
                stable[space_id] = (occupied, confidence)
            else:
                # Aún no confirmado: se mantiene el estado anterior, con la
                # confianza rebajada para que la app lo refleje.
                stable[space_id] = (current, round(min(confidence, 0.6), 2))

        # Cajones que ya no existen (se borraron del mapeo)
        for gone in set(self._state) - set(readings):
            self._state.pop(gone, None)
            self._votes.pop(gone, None)
        return stable


# --------------------------------------------------------------------------- #
# 4. Compuerta de escritura
# --------------------------------------------------------------------------- #

class ChangeGate:
    """Decide si vale la pena escribir en Firestore.

    Escribe cuando la firma del estado cambió, o cuando pasó `max_silence_s`
    sin escribir (para que la app sepa que el detector sigue vivo y los datos
    no se vean viejos).
    """

    def __init__(self, max_silence_s=60.0):
        self.max_silence_s = max_silence_s
        self._last_signature = None
        self._last_write = 0.0

    @staticmethod
    def signature(stable):
        return tuple(sorted((sid, bool(state[0])) for sid, state in stable.items()))

    def should_write(self, stable, now=None):
        now = time.time() if now is None else now
        signature = self.signature(stable)
        if signature != self._last_signature or now - self._last_write >= self.max_silence_s:
            self._last_signature = signature
            self._last_write = now
            return True
        return False


# --------------------------------------------------------------------------- #
# Lectura de cámara sin lag y con reconexión
# --------------------------------------------------------------------------- #

class LatestFrameReader:
    """Lee la fuente en un hilo y guarda solo el fotograma más reciente.

    - Evita el atraso de los flujos de red (el búfer de OpenCV crece si el
      modelo es más lento que la cámara).
    - Si el flujo se cae, reintenta con espera creciente (1, 2, 4… hasta
      `max_backoff_s`) en lugar de cerrar el programa.
    - En un archivo de video, `is_file=True`: respeta el ritmo original y
      termina al acabar el video, sin reconectar.
    """

    def __init__(self, source, is_file=False, max_backoff_s=30.0, open_fn=None):
        self.source = int(source) if str(source).isdigit() else source
        self.is_file = is_file
        self.max_backoff_s = max_backoff_s
        self._open_fn = open_fn or self._default_open
        self._lock = threading.Lock()
        self._frame = None
        self._seq = 0
        self._connected = False
        self._ended = False
        self._stop = threading.Event()
        self._thread = threading.Thread(target=self._run, daemon=True)
        self.reconnects = 0

    @staticmethod
    def _default_open(source):
        import cv2  # noqa: PLC0415

        cap = cv2.VideoCapture(source)
        try:
            cap.set(cv2.CAP_PROP_BUFFERSIZE, 1)
        except Exception:  # noqa: BLE001 - no todos los backends lo admiten
            pass
        return cap

    @property
    def connected(self):
        return self._connected

    @property
    def ended(self):
        return self._ended

    def start(self):
        self._thread.start()
        return self

    def stop(self):
        self._stop.set()
        if self._thread.is_alive():
            self._thread.join(timeout=3)

    def read(self):
        """(hay_fotograma_nuevo, fotograma, número). No bloquea."""
        with self._lock:
            return self._frame is not None, self._frame, self._seq

    def _run(self):
        backoff = 1.0
        while not self._stop.is_set():
            cap = self._open_fn(self.source)
            if not cap.isOpened():
                self._connected = False
                cap.release()
                if self.is_file:
                    self._ended = True
                    return
                if self._stop.wait(backoff):
                    return
                backoff = min(self.max_backoff_s, backoff * 2)
                self.reconnects += 1
                continue

            self._connected = True
            backoff = 1.0
            fps = cap.get(5) if self.is_file else 0
            frame_delay = 1.0 / fps if fps and fps > 1 else 0.0

            while not self._stop.is_set():
                ok, frame = cap.read()
                if not ok:
                    break
                with self._lock:
                    self._frame = frame
                    self._seq += 1
                if frame_delay and self._stop.wait(frame_delay):
                    break

            cap.release()
            self._connected = False
            if self.is_file:
                self._ended = True
                return
            self.reconnects += 1
            if self._stop.wait(backoff):
                return
            backoff = min(self.max_backoff_s, backoff * 2)


# --------------------------------------------------------------------------- #
# Ritmo de inferencia
# --------------------------------------------------------------------------- #

class RateLimiter:
    """Limita cuántas veces por segundo se corre el modelo.

    Un auto estacionado no cambia 30 veces por segundo: con 4–5 inferencias
    por segundo sobra, y la CPU del equipo queda libre. Si la inferencia ya
    es más lenta que el límite, no agrega espera.
    """

    def __init__(self, max_fps=4.0):
        self.min_period = 1.0 / max_fps if max_fps and max_fps > 0 else 0.0
        self._last = 0.0

    def ready(self, now=None):
        now = time.perf_counter() if now is None else now
        if now - self._last >= self.min_period:
            self._last = now
            return True
        return False

    def wait_time(self, now=None):
        now = time.perf_counter() if now is None else now
        return max(0.0, self.min_period - (now - self._last))
