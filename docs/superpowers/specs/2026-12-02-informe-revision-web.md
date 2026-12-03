# Informe de revisión de la web (`src/`) — 2026-12-02

Skills aplicadas: web-design-guidelines (Vercel Web Interface Guidelines), vercel-react-best-practices,
frontend-design. Solo lectura: no se modificó código. Bundle medido con `npx vite build`.

Prioridad: **P1** = afecta a usuarios reales o a la accesibilidad legal (WCAG AA) · **P2** = rendimiento o
consistencia notable · **P3** = pulido.

## P1 — Accesibilidad y fallos visibles

| # | Ubicación | Problema | Arreglo |
|---|---|---|---|
| A1 | `pages/LoginPage.tsx:23,122` | La casilla «Recordarme» no hace nada (`remember` nunca se usa; no hay `setPersistence` en ningún lado). | Conectarla: sin marcar → `browserSessionPersistence`. |
| A2 | `pages/DashboardPage.tsx:202-221,248-255` (y Occupancy/Reports/Statistics) | Recharts anima con JS (1100–1400 ms): `prefers-reduced-motion` en CSS no lo detiene. | `isAnimationActive={!reduce}`. |
| A3 | `pages/MisplacedVehiclesPage.tsx:242` | Campo de observación sin `<label>`/`aria-label` (solo placeholder). | `aria-label`. |
| A4 | `pages/SettingsPage.tsx:41` | `<label>` sin `htmlFor` (no asociado); el valor formateado no se anuncia. | `htmlFor` + `aria-valuetext`. |
| A5 | `components/ui/Input.tsx:34`, `Select.tsx:34`, `SearchBar.tsx:31`, `map/MapSearch.tsx:171`, `RatesPage.tsx:91`, `MisplacedVehiclesPage.tsx:246` | Foco = `ring-primary/20` (20 % opacidad): indicador de foco por debajo de 3:1 (WCAG 2.4.11/1.4.11). | `focus-visible:ring-2 ring-primary` opaco. |
| A6 | `RatesPage.tsx:91`, `MisplacedVehiclesPage.tsx:170,246`, `LoginPage.tsx:124` | Borde `border-border` en controles: no llega a 3:1 (ya existe `--color-control-border` para eso). | Usar `border-control-border`. |
| A7 | `components/ui/Dropdown.tsx:100` | `<div onClick>` envuelve el disparador; sin `aria-haspopup`/`aria-expanded`; al cerrar no devuelve el foco; Tab deja el menú abierto. | Pasar props al disparador, devolver foco, cerrar con Tab. |
| A8 | `components/ui/Dropdown.tsx:124` | Ítems con `focus:outline-none` + fondo casi igual al vidrio: foco casi invisible. | `focus-visible:ring-2` inset. |
| A9 | `pages/MapPage.tsx:250-257` | `<div onClick>` alrededor de `LaneCard` (que ya tiene su botón): clic duplicado, sin teclado. | Quitar el `onClick` del div. |
| A10 | `pages/MapPage.tsx:208` | `aria-label` «Dejar de seguir» ≠ texto visible «Siguiendo» (WCAG 2.5.3). | Quitar `aria-label`, usar `aria-pressed`. |
| A11 | `pages/DashboardPage.tsx:309-317` | Severidad del evento solo por color del punto (WCAG 1.4.1). | Texto `sr-only` + forma/ícono. |
| A12 | `components/layout/Sidebar.tsx:125` | Menú móvil abierto no es diálogo: sin `role="dialog"`/`aria-modal`, sin trampa de foco (Tab sale al contenido tapado). | `role="dialog"` + trampa de foco compartida con `Modal`. |
| A13 | `components/ui/Modal.tsx:117` | Sin `overscroll-behavior: contain` (en el celular el scroll se encadena al fondo). | `overscroll-contain`. |
| A14 | `pages/MapPage.tsx:176,187,192,198,210,223`, `Input.tsx:54,56` | Íconos sin `aria-hidden`. | Añadir. |
| A15 | `pages/MapPage.tsx:181-189` | `target="_blank"` sin aviso de que abre otra pestaña. | Texto `sr-only`. |
| A16 | `contexts/ThemeContext.tsx:31` | Tema aplicado en `useEffect`: destello de tema claro al cargar en modo oscuro. `meta theme-color` no sigue el tema elegido. | Script en línea en `index.html` + actualizar meta. |

## P2 — Rendimiento React y bundle

| # | Ubicación | Problema | Arreglo |
|---|---|---|---|
| R1 | Carga inicial de `/` | Landing descarga ~980 kB (≈300 kB gzip): `index` 250 kB + `Card-*.js` **645 kB** (Firebase Auth + Firestore) + `AppLogo` 34 kB. | Ver R2; diferir Firebase en la portada queda como mejora aparte (refactor de `AuthProvider`). |
| R2 | `routes/AppRoutes.tsx:7-11` | Landing, Login, Register, ForgotPassword y NotFound se importan sin `lazy` (arrastran `ParkingScene3D`, `BrandMark`, `GoogleButton`). | `lazy()` como el resto. |
| R3 | `index.css:2` | `leaflet.css` global en todas las páginas (CSS total 113 kB / 24 kB gzip). | Importarlo en `ParkingMap`/`LocationPicker`. |
| R4 | `contexts/ToastContext.tsx:95` | `value={{ toast }}` nuevo en cada render → cada aviso re-renderiza todas las pantallas que usan `useToast`. | `useMemo`. |
| R5 | `contexts/ThemeContext.tsx:49` | Igual que R4 (impacto menor). | `useMemo`/`useCallback`. |
| R6 | `Header.tsx:16` + `BottomNav.tsx:35` | `useUnreadCount()` dos veces → dos suscripciones a notificaciones y doble filtrado. | Una sola en `AppShell`, pasar por props. |
| R7 | `components/ui/Card.tsx:34` | `useTilt3D` (y su `matchMedia`) corre en **todas** las tarjetas, aunque no tengan `hover`. | Componente interno solo para `hover`. |
| R8 | `Button.tsx:45`, `IconButton.tsx:29`, `Tabs.tsx:59`, `Header.tsx:50`, `Sidebar.tsx:186`, `BottomNav.tsx:27`, `ParkingSpace.tsx:34`, `LotMapPanel.tsx:61`, `LaneDetailPage.tsx:200`, `OccupancyPage.tsx:112` | `transition-all`; tres barras animan `width` (provoca reflujo). | Propiedades explícitas; barras con `scaleX`. |
| R9 | `index.css:422,594` | `will-change: transform` permanente en `.aurora` y en cada `.tilt-3d` → muchas capas de GPU junto a `backdrop-filter`. | Quitar de `.tilt-3d` (ya hay `data-tilting`). |
| R10 | `DashboardPage.tsx:50,54,72`, `ParkingSpace.tsx:79` | `array.includes` dentro de `filter`/`map` (O(n·m)). | `Set`. |
| R11 | `index.html:19` | Inter por hoja de Google Fonts que bloquea el render. | `preload` o fuente local (ver D5). |

## P3 — Diseño (frontend-design) y pulido

| # | Ubicación | Problema | Arreglo |
|---|---|---|---|
| D1 | `StatCard.tsx:51`, `DashboardPage.tsx:180,227`, `LaneCard.tsx:25,72` | Tarjetas **no clicables** se inclinan en 3D y brillan al pasar el mouse: prometen una interacción que no existe (y estorban el tooltip de los gráficos). | Inclinación solo en tarjetas que navegan. |
| D2 | `index.css:495,505,556`, Dashboard | Movimiento disperso: icono que flota y brillo que «respira» en infinito en 8 tarjetas, `page-enter` + `animate-fade-in` + `stagger-3d` + `stagger` + gráficos animados en la misma pantalla. | Un solo momento orquestado (entrada de página); quitar bucles infinitos decorativos. |
| D3 | `LandingPage.tsx:129-136` | La sección final «¿Listo para…?» no tiene ningún botón («inicia sesión desde la parte superior»). | Botones reales. |
| D4 | `LandingPage.tsx:80-82,94-97,117` | Clichés de plantilla: píldora con «A · B», botón «Comenzar →», título genérico «Tecnología al servicio…», 4 tarjetas idénticas ícono+título. | Copia concreta del subject (conductor en Cochabamba). |
| D5 | `index.css` `--font-sans` | Inter es la tipografía por defecto de casi todo; la personalidad la ponen solo el vidrio y el 3D. | **Decisión tuya** (ver plan). |
| D6 | `LaneCard.tsx:52` vs `:96` | Disponibles en verde en la versión compacta y en azul de marca en la completa. | `text-success` en ambas. |
| D7 | `SearchBar.tsx:14`, `LanesPage.tsx:126`, `SpacesPage.tsx:132`, `UsersPage.tsx:650`, `EmptyState.tsx:43`, `CameraConnectPage.tsx:1345` | `...` en vez de `…`. | Reemplazar. |
| D8 | `MapPage.tsx:142,243` | `100vh` en celular (la barra del navegador corta el mapa). | `100dvh`. |
| D9 | `brand/ParkingScene3D.tsx`, `.glow-orb`, `.aurora` | Bucles >5 s sin control de pausa (WCAG 2.2.2); con «reducir movimiento» sí se detienen. | Aceptable si es decorativo; opcional: pausar fuera de pantalla. |

## Lo que ya está bien (no tocar)

Enlace «Saltar al contenido», anuncio de cambio de pantalla y foco al `<main>` (`AppShell`), `Modal` con
trampa de foco y retorno, `Tabs` con patrón WAI-ARIA, `Toast` con `aria-live` y pausa al pasar el puntero,
`:focus-visible` global, soporte de `forced-colors` y `prefers-reduced-transparency`, objetivos táctiles de
40 px, `safe-area-inset` en la barra inferior, rutas internas con `lazy`, ONNX Runtime cargado bajo demanda.
