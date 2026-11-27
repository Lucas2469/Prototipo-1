# Requisitos de las cámaras

> **Importante.** Los valores de este documento son **recomendaciones de partida y objetivos de
> prueba**, no requisitos medidos. Salen del funcionamiento del sistema (modelo YOLO26, reglas de
> ocupación de `occupancy_engine.py` / `occupancyEngine.ts`) y de la práctica habitual en
> videovigilancia. Todavía **no se validaron con cámaras reales en el estacionamiento**: deben
> confirmarse con el plan de pruebas (`docs/PLAN-PRUEBAS.md`, fase 7). Ningún valor garantiza una
> detección perfecta.

## Fuentes admitidas

| Fuente | Uso |
|---|---|
| Cámara IP con **RTSP** (H.264) | Producción. La procesa `vision/detect.py` |
| Cámara IP con **HTTP/MJPEG** | Producción o pruebas; también se ve en el navegador |
| Grabador **DVR/NVR** con RTSP por canal | Producción: cada canal se registra como una cámara |
| Video grabado (.mp4, .avi, .mov, .mkv, .webm) | Solo pruebas y demostraciones |

**No se admiten:** la webcam del equipo, el celular como cámara y las cámaras que solo funcionan con
la nube del fabricante (sin RTSP ni HTTP local).

## 1. Requisitos mínimos (por debajo, el sistema avisa o no funciona)

| Aspecto | Mínimo | Qué pasa si no se cumple |
|---|---|---|
| Protocolo | RTSP u HTTP/MJPEG accesible **en la red local** | El asistente no puede probarla ni guardarla |
| Códec | H.264 | H.265/HEVC puede no abrirse en OpenCV o en el navegador («No llegó ninguna imagen») |
| Resolución | 1280×720 (flujo principal) | El asistente muestra un aviso amarillo; los autos lejanos se detectan peor |
| Cuadros por segundo | 5 FPS | Alcanza para ocupación; el seguimiento de autos en movimiento empeora (aviso) |
| Iluminación | La imagen no debe quedar casi negra ni quemada | Esos cuadros se descartan: se conserva el último estado confiable, nunca se toman como «libre» |
| Fijación | Montaje fijo (sin movimiento por viento) | Los cajones dibujados dejan de coincidir; hay que volver a mapear |
| Red | Misma red o subred que la PC del detector | La búsqueda automática no la encuentra; hay que escribir la IP |

## 2. Requisitos recomendados (objetivo de prueba)

| Aspecto | Recomendado | Por qué |
|---|---|---|
| Resolución | 1920×1080 o más | Más píxeles por auto en las filas del fondo |
| Tamaño del auto en la imagen | Al menos ~60 píxeles de ancho el auto más lejano (objetivo a medir) | Con menos, el modelo pierde autos |
| FPS | 10–15 | Más no mejora la ocupación y carga la red |
| Altura de montaje | 4–6 m o más | Menos autos tapan a otros (oclusión) |
| Ángulo | Lo más cenital posible (mirando hacia abajo, ≥ 30–45° bajo la horizontal) | Con vista casi horizontal, un auto delante tapa los cajones de atrás |
| Cobertura por cámara | Una o dos filas de cajones, con todos los cajones enteros en la imagen | Un cajón cortado por el borde se lee peor |
| Iluminación nocturna | Infrarrojo o luz del estacionamiento que deje ver las ruedas | La noche es el caso más débil del sistema |
| Lente | Fija; evitar «ojo de pez» sin corrección | La distorsión deforma los cajones del borde |
| Solapamiento entre cámaras | Que los cajones dudosos de una cámara se vean desde otra | La fusión multicámara resuelve parte de las oclusiones |

## 3. Condiciones en las que baja la precisión

- **Oclusión:** un vehículo alto (camioneta, furgón) delante tapa los cajones de atrás. Si un auto
  cubre la mitad o más de un cajón situado detrás, ese cajón pasa a **indeterminado («tapado»)**, o
  se mantiene **ocupado** hasta 10 minutos si antes se vio ocupado.
- **Noche, lluvia, niebla, contraluz** (sol de frente al atardecer), reflejos en charcos.
- **Sombras duras** de árboles o edificios que cambian durante el día.
- **Cámara movida o vibrando:** los cajones dibujados quedan desplazados.
- **Baja resolución o compresión fuerte** (bitrate bajo): bloques y bordes borrosos.
- **Personas, motos, carritos o bultos** dentro del cajón: pueden confundirse o no detectarse.
- **Vehículos en movimiento** entrando o saliendo: el sistema espera varias lecturas iguales antes
  de cambiar el estado (2 para ocupado, 4 para libre), así que hay unos segundos de retraso.
- **Red inestable:** cortes del flujo; el sistema reintenta y, si pasan más de 30 s sin imagen, el detector
  considera indeterminados los cajones de esa cámara (en la app se ven así tras unos 90 s, `--unknown-after 60`).

## 4. Casos donde no se puede garantizar un resultado correcto

- Cajones que **ninguna cámara** ve completos, o que siempre quedan tapados desde todas las cámaras.
- Vehículos **muy pequeños** en la imagen (lejanos) o **cortados** por el borde.
- Escenas con **oscuridad total** sin infrarrojo.
- Vehículos de forma poco común para el modelo (remolques, maquinaria, autos tapados con lona).
- Cajones **sin marcar** o mal dibujados en el mapeo.
- Cámaras que cambian de encuadre solas (PTZ con recorridos, patrullas automáticas).
- Una cámara que deja de enviar video: tras 30 s sin imagen sus cajones pasan a **indeterminado** (en la app, a
  los ~90 s), nunca a libre. Si lo que se cae es la **PC del detector**, los cajones quedan con el último
  estado publicado: el panel marca la cámara como desconectada, pero el cajón no cambia solo.

En todos estos casos el administrador puede corregir el estado a mano desde la web.

## 5. Hardware y red (recomendaciones para probar)

| Componente | Recomendación inicial |
|---|---|
| PC del detector | Windows 10/11, CPU de 4 núcleos o más, 8 GB de RAM, siempre encendida |
| GPU | Opcional. Con varias cámaras o modelos grandes, una GPU NVIDIA reduce mucho el tiempo por cuadro |
| Cámaras por PC | Medir: empezar con 1–2 cámaras con `yolo26n` y subir mientras el tiempo por cuadro lo permita |
| Red | Cable de red (o PoE) para las cámaras; switch de 100 Mbps o más |
| Ancho de banda | Del orden de 2–6 Mbps por cámara en 1080p H.264 (depende del bitrate configurado) |
| Energía | UPS para PC, switch y grabador: un corte deja todo en indeterminado |
| Internet | Necesario para escribir en Firebase; si cae, el detector no puede publicar la ocupación |

## 6. Vehículo detectado no es lo mismo que espacio libre verificado

- El sistema **detecta vehículos** con un modelo de visión y **deduce** la ocupación de cada cajón
  por la superposición entre el auto y el cajón dibujado.
- «Libre» significa: *la cámara ve el cajón y no detectó un vehículo encima en las últimas lecturas*.
  **No** es una verificación física: un objeto que el modelo no reconoce como vehículo, una persona
  o una moto pueden estar ahí.
- «Indeterminado» significa: *no hay evidencia suficiente* (cajón tapado, imagen oscura, cámara caída,
  lectura vieja). El sistema **no lo cuenta como libre** a propósito.
- Con varias cámaras: el cajón es **ocupado** si alguna lo ve ocupado; **libre** solo si alguna lo ve
  libre y ninguna ocupado; si no, **indeterminado**. Las lecturas de más de 2 minutos no cuentan.
- Los reportes de «mal estacionado» son **informativos**: no son una prueba ni generan multas.

## 7. Cámaras 360° y ojo de pez (fisheye)

El sistema trabaja con imágenes **rectas** (sin la curvatura del ojo de pez). Para una cámara 360°:

1. Configure en la cámara o en el grabador la **corrección de distorsión** («dewarping»), en modo de
   vistas panorámicas o de 2–4 vistas rectas.
2. Si cada vista tiene su propio flujo RTSP (canal), **registre cada vista como una cámara distinta**
   en «Agregar cámara» y mapee los cajones de cada una.
3. Si la cámara solo entrega la imagen circular sin corregir, **no se recomienda** para este sistema:
   los cajones del borde quedan muy deformados.
