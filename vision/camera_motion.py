"""
Detección de movimiento de la CÁMARA (no de los vehículos).

Si la cámara se mueve (dron, soporte flojo, alguien la gira), los polígonos de
los cajones dejan de coincidir con el piso. Se compara cada fotograma con uno de
referencia usando correlación de fase sobre una versión reducida en gris; el
desplazamiento global es una medida robusta porque los autos son una parte
pequeña de la imagen.
"""

from __future__ import annotations

import math

import cv2
import numpy as np


class CameraMotion:
    def __init__(self, shift_frac: float = 0.02, confirm_frames: int = 3, work_width: int = 320, min_response: float = 0.05):
        self.shift_frac = shift_frac          # desplazamiento (fracción del ancho) que cuenta como "se movió"
        self.confirm_frames = confirm_frames  # cuántos fotogramas seguidos para creerlo
        self.work_width = work_width
        self.min_response = min_response
        self._ref: np.ndarray | None = None
        self._window: np.ndarray | None = None
        self._bad = 0
        self.last_shift = (0.0, 0.0)
        self.last_response = 0.0

    def reset(self) -> None:
        """Toma el siguiente fotograma como nueva referencia (tras reubicar los cajones)."""
        self._ref = None
        self._bad = 0

    def _prepare(self, frame: np.ndarray) -> np.ndarray:
        h, w = frame.shape[:2]
        scale = self.work_width / float(w)
        small = cv2.resize(frame, (self.work_width, max(8, int(h * scale))), interpolation=cv2.INTER_AREA)
        gray = cv2.cvtColor(small, cv2.COLOR_BGR2GRAY) if small.ndim == 3 else small
        gray = np.float32(gray)
        if self._window is None or self._window.shape != gray.shape:
            self._window = cv2.createHanningWindow((gray.shape[1], gray.shape[0]), cv2.CV_32F)
        return gray

    def update(self, frame: np.ndarray) -> bool:
        """True cuando el movimiento de cámara está confirmado."""
        gray = self._prepare(frame)
        if self._ref is None:
            self._ref = gray
            return False
        (dx, dy), response = cv2.phaseCorrelate(self._ref, gray, self._window)
        self.last_shift, self.last_response = (float(dx), float(dy)), float(response)
        moved = math.hypot(dx, dy) / gray.shape[1] > self.shift_frac and response >= self.min_response
        # Respuesta muy baja = la imagen cambió por completo (corte, giro grande): también cuenta
        if response < self.min_response * 0.2:
            moved = True
        self._bad = self._bad + 1 if moved else 0
        return self._bad >= self.confirm_frames
