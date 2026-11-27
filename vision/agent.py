#!/usr/bin/env python3
"""
Asistente local de cámaras (backend ligero) — Estacionamiento inteligente.

Qué hace, para que el cliente no tenga que saber de IPs ni de RTSP:
  GET /health                      -> responde si el asistente está activo
  GET /discover                    -> busca cámaras en la red local (ONVIF + puertos habituales)
  POST /stream                     -> registra en memoria {url, user, pass} y devuelve un token de vista previa
  GET /fetch?t=<token>             -> trae una foto/stream HTTP de una cámara (Basic y Digest)
  GET /mjpeg?t=<token>             -> convierte RTSP (o cualquier fuente de OpenCV) a MJPEG para el navegador
  (sin contraseña, /fetch?url= y /mjpeg?src= siguen funcionando; usuario y clave NUNCA van en la URL)
  POST /probe                      -> prueba de verdad una cámara (abre el video e informa resolución/FPS)
  POST /credentials                -> guarda usuario y contraseña de una cámara SOLO en esta PC (cifrados)

La webcam del equipo y el celular como cámara se retiraron: solo cámaras IP / DVR / NVR.

Solo usa la biblioteca estándar; /mjpeg necesita opencv-python (ya está en requirements.txt).

Seguridad:
  - el asistente escucha SOLO en 127.0.0.1 (esta computadora): no abre ningún puerto a la red local;
  - solo atiende páginas permitidas (localhost y las de AGENT_ALLOWED_ORIGINS);
  - solo se conecta a direcciones de red local (192.168.x.x, 10.x.x.x, 172.16-31.x.x, 127.x.x.x),
    así no puede usarse como proxy hacia Internet;
  - no prueba contraseñas ni credenciales por defecto: solo detecta qué hay.

Uso:
  python vision/agent.py                 (puerto 8765)
  AGENT_ALLOWED_ORIGINS=https://mi-app.web.app python vision/agent.py
"""
from __future__ import annotations

import argparse
import base64
import ipaddress
import json
import os
import re
import secrets
import socket
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

import secret_store

VERSION = "1.3.0"
DEFAULT_PORT = 8765

# Puertos donde suelen vivir las cámaras IP
HTTP_PORTS = (80, 8080, 8000, 8081, 8899)
RTSP_PORTS = (554, 8554)
# Rutas de foto/stream habituales (nada de contraseñas: solo mira si la ruta responde)
HTTP_PROBES = (
    ("/axis-cgi/mjpg/video.cgi", "Axis / MJPEG"),
    ("/ISAPI/Streaming/channels/101/picture", "Hikvision"),
    ("/cgi-bin/snapshot.cgi", "Dahua"),
    ("/snapshot.jpg", "Cámara genérica"),
    ("/video.mjpg", "Cámara genérica"),
    ("/mjpeg", "Cámara genérica"),
)
RTSP_PATHS = (
    # Flujo PRINCIPAL primero: los secundarios suelen ser de 640×360, poco para autos lejanos
    ("/Streaming/Channels/101", "Hikvision / HiLook"),
    ("/cam/realmonitor?channel=1&subtype=0", "Dahua / Imou / Amcrest"),
    ("/h264Preview_01_main", "Reolink"),
    ("/stream1", "TP-Link Tapo / genérica"),
    ("/h264/ch1/main/av_stream", "EZVIZ"),
    ("/media/video1", "Uniview"),
    ("/axis-media/media.amp", "Axis"),
    ("/live", "Genérica"),
)
MAX_BODY = 8192
STREAM_TTL_S = 30 * 60   # vida de un token de vista previa
MAX_STREAMS = 32


class StreamTokens:
    """Tokens de vista previa: guardan en MEMORIA la URL y las credenciales de una cámara para que el
    navegador pida el video con /mjpeg?t=… sin poner usuario ni contraseña en la URL."""

    def __init__(self, ttl_s: float = STREAM_TTL_S, max_items: int = MAX_STREAMS) -> None:
        self.ttl_s = ttl_s
        self.max_items = max_items
        self._items: dict[str, tuple[str, str, str, float]] = {}
        self._lock = threading.Lock()

    def create(self, url: str, user: str, password: str, now: float | None = None) -> str:
        now = time.time() if now is None else now
        token = secrets.token_urlsafe(18)
        with self._lock:
            self._items = {k: v for k, v in self._items.items() if v[3] > now}
            while len(self._items) >= self.max_items:
                self._items.pop(min(self._items, key=lambda k: self._items[k][3]))
            self._items[token] = (url, user, password, now + self.ttl_s)
        return token

    def get(self, token: str, now: float | None = None) -> tuple[str, str, str] | None:
        now = time.time() if now is None else now
        with self._lock:
            item = self._items.get(token)
            if not item or item[3] <= now:
                self._items.pop(token, None)
                return None
            return item[0], item[1], item[2]


STREAMS = StreamTokens()


def stream_params(q: dict, key: str) -> tuple[str, str, str] | dict:
    """(url, usuario, clave) de una vista previa, o un error. Rechaza credenciales en la URL."""
    if "user" in q or "pass" in q:
        return {"error": "Usuario y contraseña no se aceptan en la URL: use POST /stream"}
    token = q.get("t")
    if token:
        found = STREAMS.get(token)
        if not found:
            return {"error": "La vista previa expiró. Vuelva a conectar la cámara."}
        return found
    url = q.get(key, "")
    if "@" in urllib.parse.urlsplit(url).netloc:
        return {"error": "Usuario y contraseña no se aceptan en la URL: use POST /stream"}
    return url, "", ""


# ------------------------------------------------------------------ utilidades de red

def is_private_host(host: str) -> bool:
    """Solo direcciones de red local o esta misma computadora."""
    try:
        ip = ipaddress.ip_address(socket.gethostbyname(host))
    except (OSError, ValueError):
        return False
    return ip.is_private or ip.is_loopback or ip.is_link_local


def local_subnets(extra: list[str] | None = None) -> list[ipaddress.IPv4Network]:
    """Subredes /24 de esta computadora (Wi‑Fi y cable), más las indicadas a mano."""
    ips: set[str] = set()
    try:
        for info in socket.getaddrinfo(socket.gethostname(), None, socket.AF_INET):
            ips.add(info[4][0])
    except OSError:
        pass
    # Truco para conocer la IP de salida sin enviar nada
    try:
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.connect(("10.255.255.255", 1))
        ips.add(s.getsockname()[0])
        s.close()
    except OSError:
        pass
    for extra_ip in extra or []:
        ips.add(extra_ip)
    nets = []
    for ip in sorted(ips):
        try:
            addr = ipaddress.ip_address(ip)
        except ValueError:
            continue
        if addr.is_loopback and not extra:
            continue
        if addr.is_private or addr.is_loopback:
            net = ipaddress.ip_network(f"{ip}/24", strict=False)
            if net not in nets:
                nets.append(net)
    return nets


def port_open(host: str, port: int, timeout: float = 0.3) -> bool:
    try:
        with socket.create_connection((host, port), timeout=timeout):
            return True
    except OSError:
        return False


def onvif_probe(timeout: float = 2.0) -> set[str]:
    """WS-Discovery (ONVIF): las cámaras profesionales responden a este aviso multicast."""
    message = (
        '<?xml version="1.0" encoding="UTF-8"?>'
        '<e:Envelope xmlns:e="http://www.w3.org/2003/05/soap-envelope" '
        'xmlns:w="http://schemas.xmlsoap.org/ws/2004/08/addressing" '
        'xmlns:d="http://schemas.xmlsoap.org/ws/2005/04/discovery" '
        'xmlns:dn="http://www.onvif.org/ver10/network/wsdl">'
        "<e:Header><w:MessageID>uuid:84ede3de-7dec-11d0-c360-f01234567890</w:MessageID>"
        "<w:To>urn:schemas-xmlsoap-org:ws:2005:04:discovery</w:To>"
        "<w:Action>http://schemas.xmlsoap.org/ws/2005/04/discovery/Probe</w:Action></e:Header>"
        "<e:Body><d:Probe><d:Types>dn:NetworkVideoTransmitter</d:Types></d:Probe></e:Body></e:Envelope>"
    )
    found: set[str] = set()
    sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM, socket.IPPROTO_UDP)
    sock.settimeout(0.4)
    try:
        sock.sendto(message.encode(), ("239.255.255.250", 3702))
        end = time.time() + timeout
        while time.time() < end:
            try:
                data, addr = sock.recvfrom(65535)
            except socket.timeout:
                continue
            except OSError:
                break
            if b"NetworkVideoTransmitter" in data or b"XAddrs" in data:
                found.add(addr[0])
    except OSError:
        pass
    finally:
        sock.close()
    return found


# ------------------------------------------------------------------ sondeo de una IP

def http_probe(host: str, port: int, path: str, timeout: float = 1.6) -> dict | None:
    """Pide una ruta con GET y mira qué responde; no envía credenciales."""
    url = f"http://{host}:{port}{path}"
    req = urllib.request.Request(url, headers={"User-Agent": "EstacionamientoAgente/1"})
    try:
        resp = urllib.request.urlopen(req, timeout=timeout)
    except urllib.error.HTTPError as err:
        if err.code == 401:
            return {"url": url, "auth": True, "realm": err.headers.get("WWW-Authenticate", ""), "kind": "unknown"}
        return None
    except (OSError, ValueError):
        return None
    try:
        ctype = (resp.headers.get("Content-Type") or "").lower()
        if "multipart/x-mixed-replace" in ctype:
            return {"url": url, "auth": False, "kind": "mjpeg"}
        if ctype.startswith("image/"):
            return {"url": url, "auth": False, "kind": "snapshot"}
        return None
    finally:
        resp.close()


def rtsp_probe(host: str, port: int, timeout: float = 1.5) -> bool:
    """¿Hay un servidor RTSP? Se le envía OPTIONS (no abre ningún video)."""
    try:
        with socket.create_connection((host, port), timeout=timeout) as s:
            s.settimeout(timeout)
            s.sendall(f"OPTIONS rtsp://{host}:{port}/ RTSP/1.0\r\nCSeq: 1\r\n\r\n".encode())
            return s.recv(64).startswith(b"RTSP/1.0")
    except OSError:
        return False


def brand_from_realm(realm: str) -> str:
    low = realm.lower()
    for key, name in (("hikvision", "Hikvision"), ("dahua", "Dahua"), ("axis", "Axis"), ("reolink", "Reolink"), ("foscam", "Foscam")):
        if key in low:
            return name
    return ""


def probe_host(host: str) -> list[dict]:
    results: list[dict] = []
    for port in HTTP_PORTS:
        if not port_open(host, port):
            continue
        for path, label in HTTP_PROBES:
            hit = http_probe(host, port, path)
            if hit:
                brand = brand_from_realm(hit.get("realm", "")) or label
                results.append(
                    {
                        "id": f"{host}:{port}{path}",
                        "ip": host,
                        "port": port,
                        "name": f"{brand} ({host})",
                        "protocol": "http",
                        "kind": hit["kind"],
                        "url": hit["url"],
                        "requiresAuth": hit["auth"],
                    }
                )
                break  # con una ruta que responda por puerto basta
    for port in RTSP_PORTS:
        if port_open(host, port) and rtsp_probe(host, port):
            results.append(
                {
                    "id": f"{host}:{port}/rtsp",
                    "ip": host,
                    "port": port,
                    "name": f"Cámara de seguridad ({host})",
                    "protocol": "rtsp",
                    "kind": "rtsp",
                    # La ruta exacta depende de la marca; el usuario solo escribe usuario y clave
                    "url": f"rtsp://{host}:{port}{RTSP_PATHS[0][0]}",
                    "paths": [p for p, _ in RTSP_PATHS],
                    "requiresAuth": True,
                }
            )
    return results


def discover(extra_ips: list[str] | None = None, budget_s: float = 25.0) -> dict:
    started = time.time()
    nets = local_subnets(extra_ips)
    onvif_hosts = onvif_probe()
    hosts: list[str] = []
    for net in nets:
        hosts.extend(str(h) for h in net.hosts())
    for h in onvif_hosts:
        if h not in hosts:
            hosts.insert(0, h)
    cameras: list[dict] = []
    lock = threading.Lock()

    def work(h: str) -> None:
        if time.time() - started > budget_s:
            return
        found = probe_host(h)
        if found:
            with lock:
                for item in found:
                    item["onvif"] = h in onvif_hosts
                    cameras.append(item)

    with ThreadPoolExecutor(max_workers=128) as pool:
        list(pool.map(work, hosts))
    cameras.sort(key=lambda c: (c["ip"], c["port"]))
    return {
        "cameras": cameras,
        "scanned": len(hosts),
        "networks": [str(n) for n in nets],
        "tookMs": int((time.time() - started) * 1000),
    }


# ------------------------------------------------------------------ servidor

def allowed_origin(origin: str | None) -> bool:
    if not origin:
        return False
    if re.match(r"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$", origin):
        return True
    extra = [o.strip().rstrip("/") for o in os.environ.get("AGENT_ALLOWED_ORIGINS", "").split(",") if o.strip()]
    return origin.rstrip("/") in extra


def open_with_auth(url: str, user: str, password: str, timeout: float = 8.0):
    """Abre una URL probando sin clave, luego Digest y Basic (las cámaras usan ambos)."""
    if not is_private_host(urllib.parse.urlparse(url).hostname or ""):
        raise PermissionError("Solo se permiten direcciones de la red local")
    if user:
        mgr = urllib.request.HTTPPasswordMgrWithDefaultRealm()
        mgr.add_password(None, url, user, password)
        opener = urllib.request.build_opener(
            urllib.request.HTTPDigestAuthHandler(mgr), urllib.request.HTTPBasicAuthHandler(mgr)
        )
    else:
        opener = urllib.request.build_opener()
    return opener.open(urllib.request.Request(url, headers={"User-Agent": "EstacionamientoAgente/1"}), timeout=timeout)


# ------------------------------------------------------------------ prueba de conexión

PROBE_MESSAGES = {
    "auth": "La cámara rechazó el usuario o la contraseña. Use la cuenta de la cámara (no la del Wi‑Fi); "
            "en EZVIZ la clave es el código de verificación de la etiqueta; en Tapo, la cuenta de cámara creada en la app.",
    "not_found": "La cámara responde, pero no en esa ruta de video. Elija la marca correcta o copie la ruta RTSP del manual.",
    "unreachable": "No hay respuesta en esa dirección. Revise que la cámara esté encendida, que la IP sea correcta "
                   "y que esta PC esté en la misma red (mismo router o switch).",
    "timeout": "La cámara tardó demasiado en enviar video. Puede ser una red lenta o saturada; pruebe con cable de red.",
    "not_private": "Por seguridad solo se permiten direcciones de la red local (192.168.x.x, 10.x.x.x, 172.16–31.x.x).",
    "no_opencv": "Falta OpenCV en esta PC: abra una terminal en la carpeta vision y ejecute  pip install opencv-python",
    "bad_url": "La dirección no es válida. Debe empezar con rtsp:// o http://",
    "no_frame": "Se conectó, pero no llegó ninguna imagen. Revise el códec (H.264 recomendado; H.265 puede fallar) y la ruta.",
}


def rtsp_status(url: str, timeout: float = 2.0) -> int | None:
    """Código RTSP de un DESCRIBE sin credenciales (200, 401, 404…) o None si no responde."""
    parts = urllib.parse.urlsplit(url)
    host, port = parts.hostname, parts.port or 554
    try:
        with socket.create_connection((host, port), timeout=timeout) as s:
            s.settimeout(timeout)
            clean = urllib.parse.urlunsplit(parts._replace(netloc=f"{host}:{port}"))
            s.sendall(f"DESCRIBE {clean} RTSP/1.0\r\nCSeq: 2\r\nAccept: application/sdp\r\n\r\n".encode())
            head = s.recv(128).decode("latin-1", "replace")
        m = re.match(r"^RTSP/1\.\d (\d{3})", head)
        return int(m.group(1)) if m else None
    except OSError:
        return None


def _open_frame(url: str, timeout_s: float):
    """Abre el flujo con OpenCV y lee un fotograma. (ok, ancho, alto, fps, códec)."""
    import cv2  # noqa: PLC0415

    if url.startswith("rtsp://"):
        os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
    params = []
    if hasattr(cv2, "CAP_PROP_OPEN_TIMEOUT_MSEC"):
        params = [cv2.CAP_PROP_OPEN_TIMEOUT_MSEC, int(timeout_s * 1000), cv2.CAP_PROP_READ_TIMEOUT_MSEC, int(timeout_s * 1000)]
    cap = cv2.VideoCapture(url, cv2.CAP_FFMPEG, params) if params else cv2.VideoCapture(url)
    try:
        if not cap.isOpened():
            return False, 0, 0, 0.0, ""
        ok, frame = cap.read()
        if not ok or frame is None:
            return False, 0, 0, 0.0, ""
        fourcc = int(cap.get(cv2.CAP_PROP_FOURCC) or 0)
        codec = "".join(chr((fourcc >> 8 * i) & 0xFF) for i in range(4)).strip("\x00 ") if fourcc else ""
        return True, frame.shape[1], frame.shape[0], float(cap.get(cv2.CAP_PROP_FPS) or 0.0), codec
    finally:
        cap.release()


def quality_hints(width: int, height: int, fps: float) -> list[str]:
    """Avisos según los requisitos recomendados (docs/REQUISITOS-CAMARAS.md). Son recomendaciones, no garantías."""
    hints = []
    if width and height and min(width, height) < 720:
        hints.append(f"Resolución {width}×{height}: por debajo de 1280×720 los autos lejanos se detectan peor. "
                     "Si la cámara tiene flujo principal y secundario, use el principal.")
    if fps and fps < 5:
        hints.append(f"Solo {fps:.0f} cuadros por segundo: alcanza para ocupación, pero el seguimiento de autos en movimiento empeora.")
    return hints


def probe_stream(url: str, user: str = "", password: str = "", paths: list[str] | None = None, timeout_s: float = 8.0) -> dict:
    """Prueba de verdad un flujo de cámara (RTSP o HTTP). Nunca devuelve ni registra la contraseña."""
    url = (url or "").strip()
    if not re.match(r"^(rtsp|https?)://", url):
        return {"ok": False, "code": "bad_url", "message": PROBE_MESSAGES["bad_url"]}
    parts = urllib.parse.urlsplit(url)
    if "@" in parts.netloc:
        return {"ok": False, "code": "bad_url", "message": "Escriba usuario y contraseña en sus casillas, no dentro de la dirección."}
    if not is_private_host(parts.hostname or ""):
        return {"ok": False, "code": "not_private", "message": PROBE_MESSAGES["not_private"]}

    if url.startswith("rtsp://"):
        base = urllib.parse.urlunsplit(parts._replace(path="", query=""))
        candidates = [url] + [base + p for p in (paths or []) if base + p != url]
        statuses = []
        for candidate in candidates:
            status = rtsp_status(candidate)
            statuses.append(status)
            if status is None:
                break  # el puerto no responde: no tiene sentido probar otras rutas
            if status == 404:
                continue
            try:
                ok, w, h, fps, codec = _open_frame(secret_store.inject(candidate, (user, password)), timeout_s)
            except ImportError:
                return {"ok": False, "code": "no_opencv", "message": PROBE_MESSAGES["no_opencv"]}
            if ok:
                return {"ok": True, "protocol": "rtsp", "url": candidate, "width": w, "height": h, "fps": round(fps, 1),
                        "codec": codec, "hints": quality_hints(w, h, fps)}
            if status == 401 and len(candidates) == 1:
                return {"ok": False, "code": "auth", "message": PROBE_MESSAGES["auth"]}
        if statuses and statuses[0] is None:
            return {"ok": False, "code": "unreachable", "message": PROBE_MESSAGES["unreachable"]}
        if statuses and all(st == 404 for st in statuses):
            return {"ok": False, "code": "not_found", "message": PROBE_MESSAGES["not_found"]}
        if 401 in statuses:
            return {"ok": False, "code": "auth", "message": PROBE_MESSAGES["auth"]}
        return {"ok": False, "code": "no_frame", "message": PROBE_MESSAGES["no_frame"]}

    # HTTP: MJPEG o foto
    try:
        upstream = open_with_auth(url, user, password, timeout=timeout_s)
    except PermissionError:
        return {"ok": False, "code": "not_private", "message": PROBE_MESSAGES["not_private"]}
    except urllib.error.HTTPError as err:
        code = "auth" if err.code in (401, 403) else "not_found" if err.code == 404 else "no_frame"
        return {"ok": False, "code": code, "message": PROBE_MESSAGES[code]}
    except (socket.timeout, TimeoutError):
        return {"ok": False, "code": "timeout", "message": PROBE_MESSAGES["timeout"]}
    except (OSError, ValueError):
        return {"ok": False, "code": "unreachable", "message": PROBE_MESSAGES["unreachable"]}
    try:
        kind = upstream.headers.get("Content-Type", "")
        data = upstream.read(2_000_000 if "image/" in kind else 300_000)
    finally:
        upstream.close()
    w = h = 0
    start = data.find(b"\xff\xd8")
    end = data.find(b"\xff\xd9", start + 2)
    if start >= 0 and end > start:
        try:
            import cv2  # noqa: PLC0415
            import numpy as np  # noqa: PLC0415

            image = cv2.imdecode(np.frombuffer(data[start:end + 2], np.uint8), cv2.IMREAD_COLOR)
            if image is not None:
                h, w = image.shape[:2]
        except ImportError:
            pass
    if start < 0:
        return {"ok": False, "code": "no_frame", "message": "La dirección responde, pero no entrega imágenes JPEG/MJPEG."}
    return {"ok": True, "protocol": "http", "url": url, "width": w, "height": h, "fps": 0.0,
            "codec": "MJPEG" if "multipart" in kind else "JPEG", "hints": quality_hints(w, h, 0.0)}


class Handler(BaseHTTPRequestHandler):
    server_version = f"EstacionamientoAgente/{VERSION}"
    extra_scan: list[str] = []

    def log_message(self, fmt, *args):  # silencioso
        pass

    # -- cabeceras CORS: solo páginas permitidas
    def _origin(self) -> str | None:
        origin = self.headers.get("Origin")
        if not origin:
            ref = self.headers.get("Referer", "")
            m = re.match(r"^(https?://[^/]+)", ref)
            origin = m.group(1) if m else None
        return origin

    def _cors(self) -> bool:
        origin = self._origin()
        if not allowed_origin(origin):
            return False
        self.send_header("Access-Control-Allow-Origin", origin)
        self.send_header("Vary", "Origin")
        self.send_header("Access-Control-Allow-Private-Network", "true")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "*")
        return True

    def _json(self, status: int, body: dict):
        data = json.dumps(body).encode()
        self.send_response(status)
        self._cors()
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Cache-Control", "no-store")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_OPTIONS(self):
        self.send_response(204 if allowed_origin(self._origin()) else 403)
        self._cors()
        self.end_headers()

    def do_GET(self):
        parsed = urllib.parse.urlparse(self.path)
        q = {k: v[0] for k, v in urllib.parse.parse_qs(parsed.query).items()}
        if not allowed_origin(self._origin()):
            return self._json(403, {"error": "Página no autorizada para usar el asistente"})
        try:
            if parsed.path == "/health":
                try:
                    import cv2  # noqa: F401

                    has_cv = True
                except ImportError:
                    has_cv = False
                return self._json(200, {"ok": True, "version": VERSION, "rtsp": has_cv})
            if parsed.path == "/discover":
                return self._json(200, discover(self.extra_scan))
            if parsed.path == "/fetch":
                return self._fetch(q)
            if parsed.path == "/mjpeg":
                return self._mjpeg(q)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as err:  # noqa: BLE001
            try:
                return self._json(500, {"error": str(err)})
            except OSError:
                return
        self._json(404, {"error": "Ruta desconocida"})

    def do_POST(self):
        """Rutas con datos sensibles (usuario y contraseña de cámaras): van en el cuerpo, nunca en la URL."""
        parsed = urllib.parse.urlparse(self.path)
        if not allowed_origin(self._origin()):
            return self._json(403, {"error": "Página no autorizada para usar el asistente"})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._json(413, {"error": "Solicitud demasiado grande"})
        try:
            body = json.loads(self.rfile.read(length).decode("utf-8"))
            if not isinstance(body, dict):
                raise ValueError
        except ValueError:
            return self._json(400, {"error": "Datos no válidos"})
        user, password = str(body.get("user") or ""), str(body.get("pass") or "")
        try:
            if parsed.path == "/probe":
                paths = [p for p in body.get("paths") or [] if isinstance(p, str) and p.startswith("/")][:12]
                result = probe_stream(str(body.get("url") or ""), user, password, paths)
                return self._json(200, result)
            if parsed.path == "/stream":
                url = str(body.get("url") or "").strip()
                parts = urllib.parse.urlsplit(url)
                if not re.match(r"^(rtsp|https?)://", url) or "@" in parts.netloc:
                    return self._json(400, {"error": "URL no válida (sin usuario ni contraseña dentro)"})
                if not is_private_host(parts.hostname or ""):
                    return self._json(403, {"error": "Solo se permiten direcciones de la red local"})
                return self._json(200, {"token": STREAMS.create(url, user, password), "expiresInS": STREAM_TTL_S})
            if parsed.path == "/credentials":
                camera_id = str(body.get("cameraId") or "")
                if not secret_store.valid_camera_id(camera_id):
                    return self._json(400, {"error": "Identificador de cámara no válido"})
                if body.get("delete"):
                    secret_store.delete(camera_id)
                    return self._json(200, {"ok": True})
                secret_store.save(camera_id, user, password)
                return self._json(200, {"ok": True, "stored": "local"})
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as err:  # noqa: BLE001
            return self._json(500, {"error": secret_store.redact(str(err))})
        self._json(404, {"error": "Ruta desconocida"})

    def _fetch(self, q: dict):
        params = stream_params(q, "url")
        if isinstance(params, dict):
            return self._json(400, params)
        url, user, password = params
        if not re.match(r"^https?://", url):
            return self._json(400, {"error": "URL no válida"})
        try:
            upstream = open_with_auth(url, user, password)
        except PermissionError as err:
            return self._json(403, {"error": str(err)})
        except urllib.error.HTTPError as err:
            return self._json(err.code, {"error": f"La cámara respondió {err.code}"})
        except (OSError, ValueError) as err:
            return self._json(502, {"error": secret_store.redact(f"No se pudo conectar: {err}")})
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", upstream.headers.get("Content-Type", "application/octet-stream"))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        try:
            while True:
                chunk = upstream.read(16384)
                if not chunk:
                    break
                self.wfile.write(chunk)
        finally:
            upstream.close()

    def _mjpeg(self, q: dict):
        params = stream_params(q, "src")
        if isinstance(params, dict):
            return self._json(400, params)
        src, user, password = params
        if not re.match(r"^(rtsp|http|https)://", src) and not os.path.isfile(src):
            return self._json(400, {"error": "Fuente no válida"})
        if src.startswith(("rtsp://", "http://", "https://")):
            host = urllib.parse.urlparse(src).hostname or ""
            if not is_private_host(host):
                return self._json(403, {"error": "Solo se permiten direcciones de la red local"})
            if user and "@" not in src:
                p = urllib.parse.urlparse(src)
                src = p._replace(netloc=f"{urllib.parse.quote(user)}:{urllib.parse.quote(password)}@{p.netloc}").geturl()
        elif os.path.isfile(src) and not os.environ.get("AGENT_ALLOW_FILES"):
            return self._json(403, {"error": "Archivos locales desactivados"})
        try:
            import cv2
        except ImportError:
            return self._json(501, {"error": "Falta opencv-python: pip install opencv-python"})
        if src.startswith("rtsp://"):
            os.environ.setdefault("OPENCV_FFMPEG_CAPTURE_OPTIONS", "rtsp_transport;tcp")
        cap = cv2.VideoCapture(src)
        if not cap.isOpened():
            return self._json(502, {"error": "No se pudo abrir la cámara (revisa usuario, clave y ruta)"})
        boundary = "frame"
        self.send_response(200)
        self._cors()
        self.send_header("Content-Type", f"multipart/x-mixed-replace; boundary={boundary}")
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        interval = 1 / 8  # ~8 cuadros por segundo bastan para contar vehículos
        last = 0.0
        failures = 0
        try:
            while True:
                ok, frame = cap.read()
                if not ok:
                    failures += 1
                    if failures > 30:
                        break
                    time.sleep(0.1)
                    continue
                failures = 0
                now = time.time()
                if now - last < interval:
                    continue
                last = now
                h, w = frame.shape[:2]
                if w > 960:  # reducir: menos ancho de banda y detección más rápida
                    frame = cv2.resize(frame, (960, int(h * 960 / w)))
                ok, buf = cv2.imencode(".jpg", frame, [cv2.IMWRITE_JPEG_QUALITY, 75])
                if not ok:
                    continue
                self.wfile.write(f"--{boundary}\r\nContent-Type: image/jpeg\r\nContent-Length: {len(buf)}\r\n\r\n".encode())
                self.wfile.write(buf.tobytes())
                self.wfile.write(b"\r\n")
        except (BrokenPipeError, ConnectionResetError, OSError):
            pass
        finally:
            cap.release()


class AgentServer(ThreadingHTTPServer):
    """Servidor del asistente.

    - En Windows, SO_REUSEADDR deja que DOS procesos usen el mismo puerto; se pide uso exclusivo para que
      un segundo asistente se dé cuenta y se cierre.
    - Cuenta las peticiones en curso (una vista previa de video es una petición larga) y la hora de la
      última, para que el asistente se cierre solo cuando nadie lo usa (`idle_exit_s`).
    """

    allow_reuse_address = os.name != "nt"
    daemon_threads = True

    def __init__(self, *args, idle_exit_s: float = 0.0, **kwargs):
        super().__init__(*args, **kwargs)
        self.idle_exit_s = idle_exit_s
        self.active = 0
        self.last_activity = time.time()
        self._activity_lock = threading.Lock()

    def server_bind(self):
        if os.name == "nt" and hasattr(socket, "SO_EXCLUSIVEADDRUSE"):
            self.socket.setsockopt(socket.SOL_SOCKET, socket.SO_EXCLUSIVEADDRUSE, 1)
        super().server_bind()

    def finish_request(self, request, client_address):
        with self._activity_lock:
            self.active += 1
            self.last_activity = time.time()
        try:
            super().finish_request(request, client_address)
        finally:
            with self._activity_lock:
                self.active -= 1
                self.last_activity = time.time()

    def idle_for(self, now: float | None = None) -> float:
        """Segundos sin ninguna petición (0 si hay alguna en curso, por ejemplo un video abierto)."""
        with self._activity_lock:
            if self.active:
                return 0.0
            return (time.time() if now is None else now) - self.last_activity

    def watch_idle(self, check_every_s: float | None = None) -> None:
        """Cierra el servidor tras `idle_exit_s` sin uso. Corre en un hilo aparte."""
        if self.idle_exit_s <= 0:
            return
        step = check_every_s or max(0.2, min(30.0, self.idle_exit_s / 4))
        while True:
            time.sleep(step)
            if self.idle_for() >= self.idle_exit_s:
                print("Sin uso desde hace un rato: el asistente se cierra para liberar memoria. La web lo vuelve a abrir.")
                self.shutdown()
                return


def main() -> None:
    parser = argparse.ArgumentParser(description="Asistente local de cámaras")
    parser.add_argument("--port", type=int, default=int(os.environ.get("AGENT_PORT", DEFAULT_PORT)))
    parser.add_argument("--scan-ip", action="append", default=[], help="IP extra de la que sacar la subred a escanear")
    parser.add_argument("--allowed-origins", default="",
                        help="Páginas permitidas, separadas por comas (igual que AGENT_ALLOWED_ORIGINS). "
                             "Lo usa el arranque desde la web, que no puede fijar variables de entorno.")
    parser.add_argument("--idle-exit", type=float, default=0.0,
                        help="Cerrarse solo tras estos MINUTOS sin uso (0 = nunca). Lo usa el arranque desde la web.")
    args = parser.parse_args()
    if args.allowed_origins:
        current = os.environ.get("AGENT_ALLOWED_ORIGINS", "")
        os.environ["AGENT_ALLOWED_ORIGINS"] = ",".join(x for x in (current, args.allowed_origins) if x)
    Handler.extra_scan = args.scan_ip
    try:
        server = AgentServer(("127.0.0.1", args.port), Handler, idle_exit_s=args.idle_exit * 60)
    except OSError:
        # Típico: ya estaba abierto (por la web o a mano). No es un error.
        print(f"El asistente ya está abierto en esta PC (puerto {args.port} en uso). No hace falta abrirlo otra vez.")
        return
    threading.Thread(target=server.watch_idle, daemon=True).start()
    print(f"Asistente de cámaras activo en http://127.0.0.1:{args.port}  (Ctrl+C para cerrar)")
    if args.idle_exit > 0:
        print(f"Se cerrará solo tras {args.idle_exit:g} min sin uso.")
    else:
        print("Déjalo abierto mientras agregues o uses cámaras en el sistema.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nAsistente cerrado.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
