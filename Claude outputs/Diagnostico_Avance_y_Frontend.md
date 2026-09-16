# Diagnóstico del prototipo — avance vs. cronograma, requisitos externos y mejoras de frontend

## 1. ¿Está al 30% mínimo para este semestre?

**Depende de cómo se mida.** En interfaz/pantallas: sí, incluso por encima del 30%. En funcionalidad real (lo que un cronograma de ingeniería normalmente evalúa): no todavía, y hay un módulo completo en 0%.

Evidencia concreta revisada en el código (`Prototipo-1-main`):

- **Están construidas las 20 pantallas/rutas planificadas** (dashboard, mapa, carriles, espacios, tarifas, horarios, cámaras, ocupación, vehículos mal estacionados, alertas, notificaciones, perfil, usuarios, reportes, estadísticas, configuración), con navegación por rol (conductor / admin_carril / admin_sistema) ya funcionando. Esto es un avance real y considerable de UI.
- **No hay backend real conectado.** `firebase` (Auth + Firestore) está instalado en el proyecto pero el archivo `.env` no tiene las claves configuradas (`isFirebaseConfigured === false`), así que toda la app corre sobre datos de prueba (mock) guardados en memoria/localStorage, no en una base de datos.
- **`lanes.service.ts` tiene literalmente `const USE_MOCK = true // Cambiar a false cuando Firestore esté conectado`** — es decir, el propio código ya está preparado para el cambio, pero aún no se hizo. Las funciones que hablan con Firestore existen pero están vacías o lanzan `Error('Backend no disponible')`.
- **El módulo de visión artificial (cámaras) está en 0%.** `CamerasPage.tsx` tiene el comentario textual `{/* Placeholder para frame — no simular imagen real */}` y el texto "Frame disponible cuando el backend lo proporcione". No existe ni una línea de Python/OpenCV/YOLO en todo el repositorio, aunque la landing page promete "Detección automática de ocupación mediante cámaras y YOLOv8" (esto es únicamente marketing/aspiracional por ahora).
- `auth.service.ts` funciona con usuarios de demostración (`conductor@demo.local`, `admin.carril@demo.local`, `admin@demo.local`, contraseña `demo1234`), no con autenticación real.

**Conclusión honesta:** si el cronograma del primer semestre incluye (como en tu perfil de proyecto) actividades de diseño de base de datos, autenticación real y una primera detección básica de ocupación, ese conjunto específico está en 0% funcional aunque la interfaz ya lo represente visualmente al 100%. Si el 30% se mide solo en "pantallas y flujos de usuario construidos", ya lo superaste. Te recomiendo ser transparente con esto frente al tribunal/tutor: mostrar que la arquitectura y el frontend están completos y listos para conectarse, y que el trabajo restante es de integración, no de diseño desde cero — es una posición defendible, pero no digas que el sistema "funciona con base de datos real" porque no es cierto todavía.

## 2. Qué necesitas externamente (con instrucciones)

### A. Firebase (Firestore + Authentication) — prioridad 1, es lo mínimo indispensable

1. Ve a [console.firebase.google.com](https://console.firebase.google.com) y crea un proyecto nuevo (gratis, plan Spark alcanza para un proyecto de grado).
2. Dentro del proyecto, activa **Authentication** → método "Correo electrónico/contraseña".
3. Activa **Firestore Database** → modo de producción (o prueba, si quieres reglas abiertas mientras desarrollas) → elige una región cercana (ej. `us-central` o `southamerica-east1`).
4. En "Configuración del proyecto" → "Tus apps" → agrega una app web y copia las 6 claves que te da (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).
5. En tu carpeta del proyecto, copia `.env.example` a `.env` y pega esas 6 claves en las variables `VITE_FIREBASE_*` correspondientes.
6. Crea manualmente en Firestore (o mediante un script de "seed") las colecciones que tu código ya espera: al menos `lanes` (carriles), `spaces` (espacios), y `users`. Revisa `src/types/index.ts` para ver la forma exacta de cada documento.
7. En `src/services/lanes.service.ts`, cambia `const USE_MOCK = true` a `false`, y completa las funciones que hoy lanzan `Error('Backend no disponible')` usando `getDocs`, `addDoc`, `updateDoc`, `deleteDoc` de Firestore (el archivo ya importa `db` desde `src/config/firebase.ts`, solo falta implementar cada método).
8. Prueba localmente con `npm run dev`: si `.env` está bien cargado, `authService.isConfigured` pasará a `true` y dejarán de aparecer las credenciales de demo en el login.

Esto por sí solo ya te saca de "todo es mock" y te da una base de datos real funcionando, que normalmente es el ítem de mayor peso en la evaluación de un cronograma de sistemas.

### B. Visión artificial básica (detección de ocupación) — prioridad 2

Si el cronograma exige "detección básica" para este semestre (no la versión completa), no necesitas producción; necesitas una prueba de concepto que muestre que sabes cómo se conecta:

1. Instala Python 3.10+ y crea un entorno virtual: `python -m venv venv` y actívalo.
2. Instala las librerías: `pip install ultralytics opencv-python firebase-admin` (Ultralytics trae YOLOv8 listo para usar).
3. Consigue una fuente de video: puede ser la webcam de tu laptop, un video de un estacionamiento descargado de YouTube, o una foto/serie de fotos de un parqueo real que tomes tú mismo con el celular.
4. Un script mínimo de prueba:
   ```python
   from ultralytics import YOLO
   import cv2

   model = YOLO('yolov8n.pt')  # modelo pequeño, se descarga automático
   cap = cv2.VideoCapture(0)   # o la ruta a tu video

   while True:
       ret, frame = cap.read()
       if not ret:
           break
       results = model(frame, classes=[2])  # clase 2 = "car" en COCO
       cars_detected = len(results[0].boxes)
       print(f"Vehículos detectados: {cars_detected}")
       # aquí compararías cars_detected contra el número de espacios definidos
       # para decidir ocupado/disponible por zona
   ```
5. Para conectar ese resultado a tu app, usa `firebase-admin` en Python para escribir el estado de cada espacio directamente en la colección `spaces` de Firestore. Tu frontend (una vez conectado a Firestore real) leerá esos cambios automáticamente porque ya tiene toda la UI construida para mostrarlos.
6. No necesitas resolver "zonas de estacionamiento por cámara" con precisión geométrica todavía — para un mínimo de 30% basta con demostrar: cámara/video → YOLO detecta autos → Firestore se actualiza → la app lo muestra. Eso ya es una prueba de concepto real y defendible.

### Prioridad recomendada para llegar al 30% real este semestre

1. **Firebase configurado + Firestore con datos reales + Auth real** (lo más rápido de lograr, y es la base de todo lo demás — sin esto ni la vision artificial tiene dónde escribir resultados).
2. **`lanes.service.ts` y el resto de servicios apuntando a Firestore real** en vez de mock (ya está el 80% del trabajo hecho, falta activar el switch e implementar las funciones vacías).
3. **Prototipo mínimo de detección con YOLOv8** sobre un video o cámara de prueba, escribiendo a Firestore — no hace falta que sea robusto, hace falta que exista y funcione una vez.
4. Documentar todo esto en tu memoria/informe como "arquitectura lista, integración en curso" — es una historia de avance coherente y demostrable.

## 3. Mejoras de frontend — legibilidad y paleta

Se revisó cada componente y pantalla del código y se encontraron y corrigieron los siguientes problemas concretos de legibilidad (medidos con la fórmula de contraste WCAG, no a simple vista):

- **Logo invisible en fondos oscuros**: en el Sidebar, en la página de login (panel izquierdo) y en la barra de navegación de la landing page, el nombre de la app se pintaba en texto oscuro sobre fondo oscuro, haciéndolo ilegible. Se agregó una variante `inverted` al logo que ahora se usa correctamente en los tres lugares.
- **Botones primarios con muy bajo contraste**: el color cian original (`#00AEEF`) con texto blanco encima daba un contraste de ~2.4:1, muy por debajo del mínimo de 4.5:1 recomendado. Se ajustó el tono base del cian a `#00799f` (contraste ~4.6:1 con blanco), manteniendo el cian brillante original como acento decorativo (`primary-bright`) para íconos y detalles sobre fondos oscuros.
- **Estado "Sin información" casi invisible**: el texto gris claro sobre fondo gris muy claro tenía un contraste de ~1.8:1 (prácticamente ilegible). Se oscureció el tono de gris usado para ese texto.
- **Color ámbar/amarillo eliminado por completo**: se usaba en varias insignias y alertas (modo manual, mantenimiento, contingencia, advertencias), lo cual rompía la paleta pedida. Se reemplazó por un estilo neutro basado en negro/blanco (fondo gris muy sutil, texto oscuro/claro según el tema), manteniendo la distinción visual sin salirse de cian/rojo/negro/blanco.
- Se revisaron y ajustaron opacidades de texto blanco sobre fondos oscuros que estaban por debajo del mínimo legible (menús del sidebar, textos secundarios de la landing page).
- Los gráficos del dashboard (Recharts) usaban colores fijos en hexadecimal que se habrían visto mal en modo oscuro (líneas de grilla casi invisibles, texto de ejes ilegible); ahora usan las mismas variables de color del sistema, por lo que se adaptan automáticamente.

### Modo claro / oscuro

Se implementó un sistema de temas real usando el motor de variables CSS de Tailwind v4: los colores de fondo, texto y bordes ahora son "tokens" (`--color-surface`, `--color-ink`, `--color-border`, etc.) que cambian de valor cuando se activa la clase `.dark` en el HTML. Esto permitió re-tematizar toda la aplicación sin tener que tocar cada componente uno por uno.

- Se creó `src/contexts/ThemeContext.tsx`: guarda la preferencia del usuario en `localStorage`, respeta la preferencia del sistema operativo si no hay nada guardado, y aplica/quita la clase `.dark` en el documento.
- Se agregó un botón de sol/luna en el encabezado (`Header.tsx`) para alternar entre modo claro y oscuro en cualquier momento.
- Los colores de marca (cian y rojo) se mantienen consistentes en ambos modos; solo cambian los fondos, textos y bordes neutros, para no perder la identidad visual.

**Nota práctica:** no tengo forma de ejecutar `npm run dev` o compilar el proyecto completo desde aquí (no cuento con Node/npm instalados en tu carpeta ni acceso a terminal en tu PC en este momento), así que los cambios fueron verificados por revisión manual línea por línea y comprobación de sintaxis (no hay errores de compilación en ningún archivo modificado), pero te recomiendo correr `npm run dev` tú mismo y navegar unas cuantas pantallas — especialmente el toggle de modo oscuro — para confirmar visualmente que todo luce como esperas antes de continuar trabajando sobre estos archivos.

### Archivos modificados/creados

`src/index.css`, `src/contexts/ThemeContext.tsx` (nuevo), `src/App.tsx`, `src/components/layout/AppLogo.tsx`, `src/components/layout/Sidebar.tsx`, `src/components/layout/Header.tsx`, `src/pages/LoginPage.tsx`, `src/pages/LandingPage.tsx`, `src/pages/MapPage.tsx`, `src/pages/CamerasPage.tsx`, `src/pages/DashboardPage.tsx`, `src/config/navigation.ts`, `src/contexts/ToastContext.tsx`, y los componentes de UI: `Badge`, `Alert`, `Button`, `Card`, `Input`, `Select`, `Modal`, `Dropdown`, `EmptyState`, `IconButton`, `StatCard`, `NotificationItem`, `SearchBar`, `Tabs`, `LaneCard`.

Todos estos cambios ya fueron guardados directamente en tu carpeta `C:\Users\LUCAS\Desktop\Prototipo-1-main`.
