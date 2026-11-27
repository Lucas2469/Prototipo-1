# Guía de cámaras

La guía paso a paso para conectar una cámara está en **`docs/GUIA-CONEXION-CAMARAS.md`** y los
requisitos de las cámaras en **`docs/REQUISITOS-CAMARAS.md`**.

## Fuentes admitidas
- Cámaras IP de seguridad y grabadores **DVR/NVR** de la red local, por **RTSP** u **HTTP/MJPEG**.
- **Video grabado**, solo para pruebas y demostraciones.

**No se admiten** la webcam del equipo ni el celular como cámara (se retiraron del sistema web, de la
app móvil y del asistente local).

## Asistente local (`vision/agent.py`)
- Busca cámaras con ONVIF y en los puertos habituales de la red local, **sin probar contraseñas**.
- Prueba de verdad la conexión (abre el video e informa resolución y cuadros por segundo).
- Guarda usuario y contraseña **solo en la PC**, cifrados con la cuenta de Windows.
- Convierte RTSP a video que entiende el navegador (vista previa).
- Escucha solo en `127.0.0.1`, solo atiende páginas permitidas (`AGENT_ALLOWED_ORIGINS`) y solo se
  conecta a direcciones de red local. **No abre ningún puerto a la red.**

## Desarrollo
- Las cámaras por URL externas pasan por un proxy solo en `npm run dev` (`/camera-proxy`). En producción se usa el asistente.
- Pruebas: `npx vitest run` y, en `vision`, `python -m unittest`.
