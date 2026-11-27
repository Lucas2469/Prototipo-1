# Guía de diseño (web y móvil)

Resumen aplicable del paquete **taste-skill** instalado en `.agents/skills/` (design-taste-frontend, minimalist-ui, imagegen-frontend-mobile, redesign-existing-projects), filtrado para lo que sí corresponde a un sistema de gestión de estacionamientos. Es una referencia para cualquier pantalla nueva; no obliga a rehacer las existentes.

## Qué ya cumple el proyecto

| Regla del skill | Estado |
|---|---|
| Sin emojis en el código ni en los textos; íconos vectoriales | Cumple (lucide-react en web, sin emojis en móvil) |
| Colores como tokens (un solo acento, sin morado/neón) | Cumple (`index.css` y `mobile/src/theme.ts`, misma paleta) |
| Estados completos: cargando (skeletons), vacío, error | Cumple en las pantallas principales |
| Respeto de `prefers-reduced-motion` | Cumple |
| Zonas táctiles de al menos 44–48 px | Cumple en móvil (`TARGET = 48`) |
| Altura de pantalla estable en celulares (`100dvh`, no `100vh`) | Corregido: `min-h-screen` pasó a `min-h-dvh` |

## Reglas para pantallas nuevas

**Interfaz de administración (web)**

1. Una sola acción principal por pantalla; las demás en variante secundaria o menú.
2. Etiqueta del campo siempre arriba, ayuda opcional debajo y el error en línea justo bajo el campo (nunca solo en una alerta general).
3. Tarjetas solo cuando la elevación comunica jerarquía; para listas densas usar separadores (`divide-y`) en lugar de una caja por fila.
4. Texto corrido de máximo ~65 caracteres por línea; cifras importantes grandes y con unidad.
5. Estados vacíos que digan qué hacer ("Aún no hay cámaras: conecta la primera"), no solo "Sin datos".
6. Retroalimentación táctil en acciones (`active:scale-[0.98]`), sin animaciones continuas decorativas en pantallas de monitoreo.
7. Lenguaje claro y específico; evitar palabras vacías de marketing ("potente", "sin fricción", "next-gen").

**Aplicación del conductor (móvil)**

1. El mapa y la disponibilidad son lo primero; todo lo demás, una pulsación más allá.
2. Máximo 3 pestañas en la barra inferior (hoy: Carriles, Cámara solo administradores, Cuenta).
3. Respetar áreas seguras (notch y barra inferior) y no colocar acciones críticas en los bordes.
4. Estado de conexión visible (en línea, sin conexión, datos de hace X minutos): un dato viejo debe verse como viejo.
5. Colores de estado nunca solos: acompañar con texto o ícono (daltonismo y luz solar directa).
6. Tipografía mínima 14 px para texto de lectura y 12 px para metadatos; contraste mínimo 4.5:1.

## Modo "interfaz más sencilla"

Para el usuario final menos técnico:

- Mostrar primero el camino fácil de conectar una cámara (Buscar cámaras en mi red → elegir marca → probar) y dejar la ruta RTSP manual como "opción avanzada". (El celular y la webcam como cámara se retiraron.)
- Ocultar términos técnicos (RTSP, MJPEG, ONVIF) detrás de una explicación de una línea.
- Mensajes de error con la causa probable y el siguiente paso, no el error crudo.
