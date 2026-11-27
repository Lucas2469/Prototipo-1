# Guía para conectar cámaras (para personas sin conocimientos de redes)

## Antes de empezar

1. La **PC del estacionamiento** y las **cámaras** deben estar conectadas al **mismo router o switch**, por cable o Wi‑Fi.
2. **Una sola vez**, en esa PC, instale el asistente:
   - **con la carpeta del proyecto:** `vision` → doble clic en **`instalar-asistente.bat`**;
   - **sin la carpeta:** en la web, **Descargar asistente (Windows)** → descomprimir → **`instalar.bat`**.

   **No queda encendido siempre** (no gasta memoria): se cierra solo tras **15 minutos sin uso**. Cuando la web lo
   necesita muestra **Abrir asistente**. El navegador pregunta si abrir «estacionamiento-asistente»; acepte (puede
   marcar que lo permita siempre).
   - Para quitarlo: `desinstalar-asistente.bat`.
   - Para abrirlo a mano, con ventana: `iniciar-asistente.bat`.

   Si Windows pregunta por el firewall, permita el acceso **solo en redes privadas**.

   ¿Por qué la web no lo abre sin preguntar? Una página web no puede abrir programas en su PC por su cuenta
   (los navegadores lo impiden por seguridad). Con el asistente instalado, la web pide permiso con ese botón.
3. En la web, vaya a **Cámaras → Agregar cámara**.

## Los 4 pasos del asistente

| Paso | Qué hace usted | Qué hace el sistema |
|---|---|---|
| 1. Método | Elige **Buscar cámaras en mi red** (recomendado), **Escribir los datos** o **Video de prueba** | — |
| 2. Datos | Si buscó: pulsa **Usar esta** en la cámara encontrada. Si no: elige la **marca** y escribe la **IP**. En ambos casos escribe **usuario y contraseña de la cámara** | Completa el puerto y la ruta del video según la marca |
| 3. Prueba | Espera (hasta 1 minuto) | **Abre el video de verdad**, prueba las rutas conocidas de la marca hasta encontrar la buena e informa resolución, cuadros por segundo y formato. **Sin una prueba exitosa no se puede continuar** |
| 4. Guardar | Elige carril, zona y nombre | Registra la cámara **sin la contraseña** y guarda usuario y contraseña **solo en esta PC** |

Después: **Mapeo de espacios** para dibujar los cajones que ve la cámara.

## Sin la carpeta del proyecto: descargar el asistente desde la web

En **Agregar cámara** (o **Buscar cámaras en mi red**), si falta el asistente aparece el botón
**Descargar asistente (Windows)**. Se descomprime y se hace doble clic en `instalar.bat`:
- si falta Python, ofrece instalarlo;
- instala OpenCV;
- lo deja funcionando y registra el botón «Abrir asistente» de la web. Se cierra solo tras 15 min sin uso.

El paquete lo arma `vision\empaquetar_asistente.py` en `public\descargas\asistente-camaras.zip`. Hay que volver a
correrlo si cambia el asistente; la prueba `test_paquete_asistente.py` avisa si quedó desactualizado.

## Probar sin tener una cámara (cámara simulada)

Sirve para practicar todo el flujo antes de comprar o instalar una cámara. **No reemplaza** la prueba con una cámara real.

1. Doble clic en `vision\iniciar-asistente.bat` y déjelo abierto.
2. Doble clic en `vision\iniciar-camara-simulada.bat` y déjelo abierto: publica `parking_test.mp4` en bucle como si
   fuera una cámara IP, en `http://127.0.0.1:8081/video.mjpg`.
3. En la web: **Cámaras → Agregar cámara → Escribir los datos**.
   - Marca: **Otra marca / no sé**.
   - IP: `127.0.0.1`.
   - Usuario y contraseña: vacíos.
   - En **Opciones avanzadas**: protocolo **HTTP / MJPEG**, puerto `8081`, ruta `/video.mjpg`.
4. **Probar conexión** debe decir que funciona (1280×720 si el video es así). Después guarde y mapee los cajones.
5. Para el detector, use el comando que muestra la cámara guardada (lleva `--source "http://127.0.0.1:8081/video.mjpg"`).

Con `iniciar-camara-simulada.bat --red` la cámara se ve desde la red local y aparece en **Buscar cámaras en mi red**.
Si Windows pregunta por el firewall, permita solo «Redes privadas».

## Dónde queda la contraseña

- **No** se guarda en la base de datos (Firestore) ni en la web.
- Se guarda en `%LOCALAPPDATA%\EstacionamientoInteligente\camaras.local.json` **de esta PC** (antes `vision\camaras.local.json`, que se sigue leyendo), cifrada con la cuenta de Windows (DPAPI): otra cuenta o una copia del archivo en otra PC no puede leerla.
- El detector (`detect.py --camera-id …`) la toma de ahí: **no hay que escribirla en ningún comando**.
- Para borrarla: elimine la cámara del sistema y borre su entrada de ese archivo, o el archivo completo.

## Qué cámaras sirven

- Cámaras IP y grabadores (DVR/NVR) con **RTSP** (casi todas las de seguridad) u **ONVIF**, o con video **HTTP/MJPEG**.
- Marcas con datos precargados: Hikvision/HiLook, Dahua/Imou/Amcrest, Reolink, TP-Link Tapo/Vigi, EZVIZ, Uniview y Axis.
  Con otra marca se prueban las rutas comunes. Si ninguna funciona, hay que buscar «RTSP» en su manual.
- **No sirven:** cámaras que solo funcionan con la nube del fabricante y no ofrecen RTSP (algunas cámaras Wi‑Fi baratas),
  ni webcams o celulares (fuera del alcance del producto).
- Requisitos de resolución, ubicación e iluminación: `docs/REQUISITOS-CAMARAS.md`.

## Límites de la búsqueda automática

- Solo encuentra cámaras de la **misma red (subred)** que la PC donde corre el asistente.
- **No las ve** si están en otra subred (por ejemplo 192.168.**0**.x y la PC en 192.168.**1**.x), en una **red de invitados**
  o en un Wi‑Fi con **aislamiento de clientes** activado.
- Algunos routers bloquean la búsqueda ONVIF (multidifusión).
- **Nunca prueba contraseñas**: solo mira qué equipos responden como cámara.

**Alternativa más simple si no aparece:** busque la IP de la cámara en su app (Hik-Connect, DMSS, Tapo, Reolink…) o en la
lista de equipos conectados del router y use **Escribir los datos**.

## Lo que el sistema NO hace (por seguridad)

- No se conecta a cámaras fuera de la red local, ni expone su video a internet.
- No intenta adivinar contraseñas ni saltarse la autenticación.
- El asistente solo atiende a la web del sistema (lista `AGENT_ALLOWED_ORIGINS` en `iniciar-asistente.bat`).

## Problemas frecuentes

| Mensaje | Qué hacer |
|---|---|
| «Abra el asistente de cámaras en esta PC» | Doble clic en `vision\iniciar-asistente.bat` y pulse **Ya lo abrí, reintentar** |
| «La cámara rechazó el usuario o la contraseña» | Use la cuenta de la cámara (no la del Wi‑Fi). EZVIZ/Imou: código de la etiqueta. Tapo: «cuenta de cámara» de la app. Tras varios intentos fallidos, espere unos minutos |
| «No en esa ruta de video» | Elija la marca correcta, o escriba la ruta del manual en **Opciones avanzadas**. Active RTSP en la app de la cámara |
| «No hay respuesta en esa dirección» | Cámara apagada, IP equivocada o en otra red. Revise el router |
| «No llegó ninguna imagen» | Configure la cámara en **H.264** (H.265 puede fallar) |
| «Falta OpenCV» | En la carpeta `vision`: `pip install opencv-python` |
| Resolución baja (aviso amarillo) | Use el flujo principal de la cámara. Por debajo de 1280×720 los autos lejanos se detectan peor |
