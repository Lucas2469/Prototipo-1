"""
Credenciales de las cámaras guardadas EN ESTA COMPUTADORA (nunca en Firestore ni en la web).

El asistente (agent.py) las guarda cuando el administrador prueba la conexión de una cámara y
el detector (detect.py) las lee con --camera-id, así la contraseña no se escribe en la terminal
ni queda en el historial de comandos.

Archivo: en Windows, %LOCALAPPDATA%\EstacionamientoInteligente\camaras.local.json; en otros sistemas,
~/.estacionamiento/camaras.local.json (o la ruta de la variable ESTACIONAMIENTO_CREDENCIALES). Es un lugar
fijo para que lo compartan el asistente instalado desde la web y el detector de la carpeta del proyecto.
Si existe el archivo antiguo vision/camaras.local.json, se sigue leyendo. En Windows el contenido se cifra con
DPAPI, ligado al usuario de Windows: otra cuenta del equipo o una copia del archivo a otra PC
no lo puede leer. En otros sistemas queda en texto plano con permisos solo para el dueño.
"""

from __future__ import annotations

import base64
import json
import os
import sys
import threading
from pathlib import Path

def _default_path() -> Path:
    custom = os.environ.get("ESTACIONAMIENTO_CREDENCIALES")
    if custom:
        return Path(custom)
    if sys.platform == "win32" and os.environ.get("LOCALAPPDATA"):
        return Path(os.environ["LOCALAPPDATA"]) / "EstacionamientoInteligente" / "camaras.local.json"
    return Path.home() / ".estacionamiento" / "camaras.local.json"


DEFAULT_PATH = _default_path()
# Ubicación anterior (junto al código): se sigue leyendo para no perder credenciales ya guardadas
LEGACY_PATH = Path(__file__).resolve().parent / "camaras.local.json"
_lock = threading.Lock()


# ------------------------------------------------------------------ cifrado (Windows DPAPI)

def _dpapi(data: bytes, encrypt: bool) -> bytes:
    import ctypes  # noqa: PLC0415
    from ctypes import wintypes  # noqa: PLC0415

    class Blob(ctypes.Structure):
        _fields_ = [("cbData", wintypes.DWORD), ("pbData", ctypes.POINTER(ctypes.c_char))]

    buffer = ctypes.create_string_buffer(data, len(data))
    blob_in = Blob(len(data), ctypes.cast(buffer, ctypes.POINTER(ctypes.c_char)))
    blob_out = Blob()
    crypt32 = ctypes.windll.crypt32
    fn = crypt32.CryptProtectData if encrypt else crypt32.CryptUnprotectData
    ok = fn(ctypes.byref(blob_in), None, None, None, None, 0x01, ctypes.byref(blob_out))  # 0x01 = sin interfaz
    if not ok:
        raise OSError("No se pudo cifrar/descifrar con DPAPI")
    try:
        return ctypes.string_at(blob_out.pbData, blob_out.cbData)
    finally:
        ctypes.windll.kernel32.LocalFree(blob_out.pbData)


def _protect(text: str) -> str:
    if sys.platform == "win32":
        return "dpapi:" + base64.b64encode(_dpapi(text.encode("utf-8"), True)).decode("ascii")
    return "plain:" + text


def _unprotect(value: str) -> str:
    if value.startswith("dpapi:"):
        return _dpapi(base64.b64decode(value[6:]), False).decode("utf-8")
    if value.startswith("plain:"):
        return value[6:]
    raise ValueError("Formato de credencial desconocido")


# ------------------------------------------------------------------ almacén

def _read(path: Path) -> dict:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def _write(path: Path, data: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(data, indent=2), encoding="utf-8")
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(path)


def valid_camera_id(camera_id: str) -> bool:
    return isinstance(camera_id, str) and 0 < len(camera_id) <= 128 and all(c.isalnum() or c in "-_" for c in camera_id)


def save(camera_id: str, user: str, password: str, path: Path | None = None) -> None:
    path = path or DEFAULT_PATH
    if not valid_camera_id(camera_id):
        raise ValueError("Identificador de cámara no válido")
    with _lock:
        data = _read(path)
        data[camera_id] = {"user": user, "secret": _protect(password)}
        _write(path, data)


def load(camera_id: str, path: Path | None = None) -> tuple[str, str] | None:
    """(usuario, contraseña) o None si no hay nada guardado para esa cámara."""
    explicit = path is not None
    path = path or DEFAULT_PATH
    entry = _read(path).get(camera_id)
    if entry is None and not explicit and LEGACY_PATH != path:
        entry = _read(LEGACY_PATH).get(camera_id)
    if not isinstance(entry, dict):
        return None
    try:
        return str(entry.get("user", "")), _unprotect(str(entry.get("secret", "")))
    except (OSError, ValueError):
        return None


def delete(camera_id: str, path: Path | None = None) -> bool:
    path = path or DEFAULT_PATH
    with _lock:
        data = _read(path)
        if camera_id not in data:
            return False
        del data[camera_id]
        _write(path, data)
        return True


def inject(url: str, credentials: tuple[str, str] | None) -> str:
    """Agrega usuario:clave a una URL rtsp/http que no los tenga (solo en memoria, para abrirla)."""
    import urllib.parse  # noqa: PLC0415

    if not credentials or not credentials[0]:
        return url
    parts = urllib.parse.urlsplit(url)
    if parts.scheme not in ("rtsp", "http", "https") or "@" in parts.netloc:
        return url
    user, password = credentials
    auth = urllib.parse.quote(user, safe="") + (":" + urllib.parse.quote(password, safe="") if password else "")
    return urllib.parse.urlunsplit(parts._replace(netloc=f"{auth}@{parts.netloc}"))


def redact(text: str) -> str:
    """Oculta usuario:clave@ en cualquier URL de un texto (para registros y mensajes de error)."""
    import re  # noqa: PLC0415

    return re.sub(r"(\w+://)[^/@\s]+@", r"\1***@", str(text))
