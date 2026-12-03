# Revisión web (accesibilidad, rendimiento, diseño) — Plan de implementación

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Corregir los hallazgos P1–P3 del informe sin cambiar la identidad visual (vidrio + 3D + paleta).

**Architecture:** Cambios locales por componente; dos piezas nuevas compartidas: `hooks/useReducedMotion.ts` y
`hooks/useFocusTrap.ts` (extraído de `Modal`). Lógica pura nueva en `src/core/` con tests Vitest; el resto se
verifica con build + revisión manual en la versión desplegada (no hay Testing Library en el proyecto).

**Tech Stack:** React 19, Vite 8, Tailwind v4, Recharts 3, Firebase 12, Vitest 5.

**Spec:** `docs/superpowers/specs/2026-12-02-informe-revision-web.md` (los códigos A1, R4, D2… remiten a él).

## Global Constraints

- **Sin `git commit` ni `git push`** (CLAUDE.md regla 4). Ninguna tarea termina en commit.
- Al cerrar **cada fase**: `npm run test` y `npm run build` en verde; si falla, no se pasa a la siguiente.
- Respetar `prefers-reduced-motion`, `forced-colors` y `prefers-reduced-transparency` existentes en `index.css`.
- Textos en español, voz activa, `…` (no `...`).
- No tocar `firestore.rules` (el despliegue sigue siendo `--only hosting`).
- No añadir dependencias.

## Review Focus

1. Modo demostración (sin `VITE_FIREBASE_*`): «Recordarme» no debe romper el login mock → test en Tarea 1.
2. Tema guardado inválido en `localStorage` (p. ej. `"azul"`) → se usa la preferencia del sistema; test en Tarea 6.
3. Menú lateral en escritorio: la trampa de foco **no** debe activarse (solo móvil abierto) → verificación manual Tarea 4.
4. Dropdown dentro de tablas con scroll: debe seguir cerrándose al desplazar y devolver el foco → manual Tarea 3.
5. Usuario con «reducir movimiento»: gráficos sin animación y números del `StatCard` sin conteo → manual Tarea 2.

---

## Fase 1 — Accesibilidad (P1)

### Task 1: «Recordarme» funcional (A1)

**Files:**
- Create: `src/core/sessionPersistence.ts`, `src/core/sessionPersistence.test.ts`
- Modify: `src/services/auth.service.ts:72` (`login`), `src/contexts/AuthContext.tsx:39`, `src/pages/LoginPage.tsx:23,122,124`

**Interfaces:**
- Produces: `persistenceKind(remember: boolean): 'local' | 'session'`; `authService.login(email, password, remember = true)`; `useAuth().login(email, password, remember?)`.

- [ ] **Step 1: Test** — `persistenceKind(true) === 'local'`, `persistenceKind(false) === 'session'`.
- [ ] **Step 2:** `npx vitest run src/core/sessionPersistence.test.ts` → FAIL (módulo no existe).
- [ ] **Step 3:** Implementar; en `auth.service.login`, si Firebase está configurado, `await setPersistence(auth, kind === 'local' ? browserLocalPersistence : browserSessionPersistence)` antes de `signInWithEmailAndPassword`; en modo mock ignorar el parámetro. Pasar `remember` desde `LoginPage`; checkbox con `border-control-border`.
- [ ] **Step 4:** test → PASS.

### Task 2: Movimiento reducido en JS (A2)

**Files:**
- Create: `src/hooks/useReducedMotion.ts`
- Modify: `src/pages/DashboardPage.tsx:202-255`, `OccupancyPage.tsx`, `ReportsPage.tsx`, `StatisticsPage.tsx` (cada `<Area|Line|Bar|Pie>`), `src/hooks/useCountUp.ts:12`

**Interfaces:**
- Produces: `useReducedMotion(): boolean` = `useMediaQuery('(prefers-reduced-motion: reduce)')`.

- [ ] **Step 1:** Crear el hook; en cada serie Recharts `isAnimationActive={!reduce}`; `useCountUp` usa el hook en vez de leer `matchMedia` dentro del efecto.
- [ ] **Step 2:** `grep -rn "animationDuration" src/pages` → toda serie con `animationDuration` tiene también `isAnimationActive`.

### Task 3: Formularios, foco y menús (A3–A8, A14, A15)

**Files:**
- Modify: `components/ui/Input.tsx:34,54,56`, `Select.tsx:34`, `SearchBar.tsx:31`, `map/MapSearch.tsx:171`, `pages/RatesPage.tsx:91`, `pages/MisplacedVehiclesPage.tsx:170,242-246`, `pages/SettingsPage.tsx:41-52`, `components/ui/Dropdown.tsx:100-137`, `pages/MapPage.tsx:176-223`

- [ ] **Step 1:** Clase de foco común en los 6 campos: `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:border-primary`; bordes `border-control-border`.
- [ ] **Step 2:** `MisplacedVehiclesPage:242` `aria-label="Observación interna"`; `SettingsPage` `<label htmlFor={id}>` con `useId()` y `aria-valuetext={format(value)}` (quitar el `aria-label` duplicado).
- [ ] **Step 3:** `Dropdown`: el disparador pasa a ser `trigger: (props: { onClick; 'aria-haspopup': 'menu'; 'aria-expanded': boolean; ref }) => ReactNode` **o** se mantiene el nodo y se clona con `cloneElement` — elegir `cloneElement` para no tocar los usos existentes. Al cerrar, devolver el foco al disparador; `Tab` cierra. Ítems: `focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary`; `key={item.label}` se mantiene.
- [ ] **Step 4:** `aria-hidden="true"` en los íconos listados; enlace Google Maps con `<span className="sr-only"> (abre en otra pestaña)</span>`.
- [ ] **Step 5:** `grep -rn "ring-primary/20\|placeholder=\"[^\"]*\.\.\.\"" src` → sin resultados en controles.

### Task 4: Mapa, dashboard, menú móvil y modal (A9–A13)

**Files:**
- Create: `src/hooks/useFocusTrap.ts`
- Modify: `components/ui/Modal.tsx:37-80,117`, `components/layout/Sidebar.tsx:89-136`, `pages/MapPage.tsx:204-212,250-257`, `pages/DashboardPage.tsx:309-317`

**Interfaces:**
- Produces: `useFocusTrap(ref: RefObject<HTMLElement>, active: boolean, onEscape: () => void): void` — foco inicial al primer enfocable (excepto `[data-modal-close]`), Tab cíclico, Escape, retorno del foco al cerrar. `onEscape` se guarda en un ref (evita el cierre obsoleto del efecto actual de `Modal:80`).

- [ ] **Step 1:** Extraer la lógica de `Modal` al hook; `Modal` lo usa y añade `overscroll-contain` al cuerpo.
- [ ] **Step 2:** `Sidebar`: con `!isDesktop && open` → `role="dialog" aria-modal="true" aria-label="Menú"` y `useFocusTrap(asideRef, !isDesktop && open, onClose)`; quitar su efecto propio de Escape/foco.
- [ ] **Step 3:** `MapPage`: quitar el `<div onClick>` (el botón de `LaneCard` ya selecciona); el anillo de seleccionado pasa a `LaneCard` vía `selected`. Botón seguir: sin `aria-label`, con `aria-pressed={siguiendo}`.
- [ ] **Step 4:** `DashboardPage`: junto al punto, `<span className="sr-only">{SEVERITY_LABEL[alert.severity]}: </span>` con `SEVERITY_LABEL = { critical: 'Crítica', warning: 'Advertencia', info: 'Información' }`; `warning` usa `bg-warning` en vez de `bg-ink`.
- [ ] **Step 5 (fin de fase):** `npm run test` y `npm run build` → ambos OK.

---

## Fase 2 — Rendimiento (P2)

### Task 5: Contextos y suscripciones (R4–R7, R10)

**Files:**
- Modify: `contexts/ToastContext.tsx:95`, `contexts/ThemeContext.tsx:43-49`, `components/layout/AppShell.tsx`, `Header.tsx:15-16`, `BottomNav.tsx:33-35`, `components/ui/Card.tsx`, `pages/DashboardPage.tsx:48-73`, `components/parking/ParkingSpace.tsx:79`

- [ ] **Step 1:** `useMemo` en ambos `value`; `useCallback` en `setTheme`/`toggleTheme`.
- [ ] **Step 2:** `AppShell` llama `useUnreadCount()` una vez; `Header({ unreadCount })` y `BottomNav({ unreadCount, onMenuClick })` lo reciben por props.
- [ ] **Step 3:** `Card`: si `hover` es falso, render sin hook; si es verdadero, componente interno `TiltCard` que llama `useTilt3D`.
- [ ] **Step 4:** `laneIdSet = useMemo(() => new Set(laneIds))` en Dashboard; `selectedSet` en `ParkingSpaceGrid`.

### Task 6: Tema sin destello (A16)

**Files:**
- Create: `src/core/theme.ts`, `src/core/theme.test.ts`
- Modify: `index.html` (`<head>`), `contexts/ThemeContext.tsx:14-26,31-41`

**Interfaces:**
- Produces: `resolveTheme(stored: string | null, prefersDark: boolean): 'light' | 'dark'`; `THEME_COLOR = { light: '#e3e0d4', dark: '#111418' }`.

- [ ] **Step 1: Test** — `resolveTheme('dark', false) === 'dark'`, `resolveTheme('light', true) === 'light'`, `resolveTheme('azul', true) === 'dark'`, `resolveTheme(null, false) === 'light'`.
- [ ] **Step 2:** test → FAIL. **Step 3:** implementar; `ThemeContext` usa `resolveTheme` y en su efecto actualiza todas las `<meta name="theme-color">` a `THEME_COLOR[theme]`. En `index.html`, script en línea (antes del CSS) que replica `resolveTheme` y añade `class="dark"` a `<html>` (mantener la regla en comentario: «si cambias core/theme.ts, cambia este script»).
- [ ] **Step 4:** test → PASS.

### Task 7: Bundle y animaciones baratas (R2, R3, R8, R9, R11)

**Files:**
- Modify: `routes/AppRoutes.tsx:7-11,46-52`, `index.css:2,422,594`, `components/map/ParkingMap.tsx`, `components/map/LocationPicker.tsx`, `index.html:17-19`, y los 10 archivos de R8.

- [ ] **Step 0:** Anotar tamaños actuales: `npx vite build` (referencia: `index` 250 kB, `Card` 646 kB, CSS 113.6 kB).
- [ ] **Step 1:** Landing/Login/Register/ForgotPassword/NotFound con `lazy()` y `<Suspense fallback={<AppLoader fullScreen />}>`.
- [ ] **Step 2:** Mover `import 'leaflet/dist/leaflet.css'` a los dos componentes de mapa.
- [ ] **Step 3:** `transition-all` → `transition-[color,background-color,box-shadow,transform]` (botones/nav) o `transition-colors`; barras de `LotMapPanel:61`, `LaneDetailPage:200`, `OccupancyPage:112` con `w-full origin-left` + `style={{ transform: \`scaleX(${p/100})\` }}` y `transition-transform`.
- [ ] **Step 4:** Quitar `will-change` de `.tilt-3d` y ponerlo solo en `.tilt-3d[data-tilting]`. Añadir `<link rel="preload" as="style">` para la hoja de Inter.
- [ ] **Step 5:** `npx vite build` → el chunk de entrada baja respecto al Step 0 (reportar cifras antes/después). `grep -rn "transition-all" src` → 0.
- [ ] **Step 6 (fin de fase):** `npm run test` y `npm run build` → OK.

---

## Fase 3 — Diseño (P3)

### Task 8: Menos movimiento, interacción honesta (D1, D2, D6, D8)

**Files:**
- Modify: `components/ui/StatCard.tsx:51`, `pages/DashboardPage.tsx:99,117,179-227,261`, `components/parking/LaneCard.tsx:25,72,96`, `index.css:485-510,549-560`, `pages/MapPage.tsx:142,243`, páginas con `animate-fade-in` en la raíz.

- [ ] **Step 1:** `StatCard` y tarjetas de gráficos sin `hover` (sin inclinación ni destello); `LaneCard` compacta conserva `hover` solo si tiene `onSelect`, la completa solo por su enlace.
- [ ] **Step 2:** Quitar las animaciones infinitas `glow-breathe` e `icon-float` (dejar el brillo estático); `live-dot` solo en estados `pending`/`offline`.
- [ ] **Step 3:** Quitar `animate-fade-in` de la raíz de las páginas (ya la anima `page-enter` en `AppShell`); dejar `stagger-3d` solo en la fila de indicadores.
- [ ] **Step 4:** Disponibles en `text-success` en ambas variantes de `LaneCard`; `100vh` → `100dvh` en `MapPage`.

### Task 9: Portada y textos (D3, D4, D7)

**Files:**
- Modify: `pages/LandingPage.tsx:80-136`, `components/ui/SearchBar.tsx:14`, `pages/LanesPage.tsx:126`, `pages/SpacesPage.tsx:132`, `pages/UsersPage.tsx:650`, `components/ui/EmptyState.tsx:43`, `pages/CameraConnectPage.tsx:1345`

- [ ] **Step 1:** Píldora → texto «Cercado de Cochabamba» sin «·»; botón principal «Ver dónde estacionar» (sin flecha) → `/login`; título de la sección: «Cómo sabe el sistema qué cajón está libre»; CTA final con `ButtonLink` «Crear cuenta de conductor» (`/register`) y «Iniciar sesión» (`/login`) en lugar del texto «desde la parte superior».
- [ ] **Step 2:** Las cuatro tarjetas pasan a una secuencia real de 3 pasos (Cámara detecta → Sistema actualiza → Conductor ve el mapa); ahí sí la numeración es información.
- [ ] **Step 3:** `...` → `…` en los 6 textos.
- [ ] **Step 4 (fin de fase):** `npm run test` y `npm run build` → OK. Entregar el bloque de despliegue estándar de CLAUDE.md.

---

## Fuera de este plan (decisiones tuyas)

- **D5 tipografía:** cambiar Inter por una familia con más carácter (p. ej. una grotesca técnica para cifras y
  rótulos). Cambia la identidad: solo si lo apruebas.
- **R1 Firebase en la portada:** sacar Firestore/Auth del chunk inicial exige que `AuthProvider` cargue Firebase
  bajo demanda. Ahorro grande (~190 kB gzip en `/`) pero toca el arranque de sesión; mejor como plan aparte.
- **D9** pausa de animaciones decorativas fuera de pantalla.
