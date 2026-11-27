# Guía del front end: tokens, esqueletos, ley de Hick y accesibilidad

Resumen de las decisiones de interfaz del sistema, para el manual técnico y la defensa.

## 1. Design tokens

Todos los valores de diseño viven en `src/index.css` (bloque `@theme`) y se usan como clases de Tailwind
(`bg-primary`, `text-ink`, `z-(--z-modal)`...). Nada de colores sueltos en los componentes.

| Grupo | Tokens |
|---|---|
| Paleta de marca | `#8795A7` azul grisáceo, `#292D34` grafito, `#111418` negro profundo, `#5E626B` gris acero, `#E8E5D9` blanco cálido |
| Color semántico | `primary`, `primary-dark`, `on-primary`, `danger`, `on-danger`, `surface`, `surface-muted`, `ink`, `text-secondary`, `border`, `overlay` |
| Capas | `--z-header`, `--z-overlay`, `--z-sidebar`, `--z-modal`, `--z-menu`, `--z-toast` |
| Movimiento | `--duration-fast/base/slow`, `--ease-standard` |
| Tamaño táctil | `--size-target` (40 px) |

Modo oscuro: la clase `.dark` solo redefine los tokens de tema (el resto de componentes no cambia).
Donde no se pueden usar clases (lienzos, Leaflet, gráficos) hay equivalentes en TypeScript:
`src/config/palette.ts` (colores de marca) y `src/config/chartTheme.ts` (gráficos Recharts).

Dos colores no salen literalmente de la paleta, por contraste (WCAG AA 4.5:1): el azul de botones en modo claro
(`#4e5e72`, versión oscurecida de `#8795A7`) y el rojo semántico de peligro.

## 2. Esqueletos de carga (skeletons)

- Primitivas en `src/components/ui/Skeleton.tsx` y plantillas por pantalla en `PageSkeletons.tsx`
  (dashboard, tabla, lista, tarjetas, mapa, gráficos).
- Reservan el mismo espacio que el contenido final, así la pantalla no "salta" al llegar los datos.
- Las pantallas se cargan bajo demanda (`React.lazy` + `Suspense`): mientras baja el código se ve `PageSkeleton`
  y el paquete inicial pasó de ~1,65 MB a ~0,9 MB.
- Los hooks de datos exponen `loading` (`useLanesState`, `useCamerasState`, `useAlertsState`...), que marca la
  primera respuesta de Firestore.
- Accesibilidad: cada grupo es `role="status"` + `aria-busy` con un texto oculto "Cargando…"; las piezas
  sueltas son `aria-hidden`. Con "reducir movimiento" la animación se detiene.

## 3. Ley de Hick (menos opciones a la vez)

- Menú lateral: "Principal" y "Usuario" siempre visibles; "Gestión", "Monitoreo" e "Información" son
  secciones plegables con su contador, y solo queda abierta la de la pantalla actual. Un administrador pasó de
  ver 17 opciones a ~10.
- Portada: de 5 botones (todos a la misma pantalla) a 3 acciones claras: Iniciar sesión, Comenzar, Crear cuenta.
- Usuarios: acciones frecuentes a la vista (editar) y el resto en un menú ⋯ con 3 opciones; filtros por tarjeta.

## 3.1 Qué se verificó

- axe-core (WCAG 2.0/2.1/2.2 A y AA + buenas prácticas) en 20 pantallas, modo claro y oscuro:
  de 110 a 0 incumplimientos en claro y 0 en oscuro.
- Teclado: enlace "Saltar al contenido", foco al cambiar de pantalla, diálogos con foco atrapado y Escape,
  menú móvil inerte cuando está cerrado.

## 4. Accesibilidad (WCAG 2.2 AA)

- Estructura: un `<main>` por pantalla, `<nav aria-label>`, jerarquía de encabezados h1 → h2, `lang="es"`.
- Teclado: enlace "Saltar al contenido", foco visible en todo, foco al `<main>` y título de pestaña al navegar,
  aviso a lector de pantalla ("Pantalla: Carriles"), Escape cierra menús y diálogos.
- Diálogos: `role="dialog"`, `aria-modal`, `aria-labelledby/describedby`, foco atrapado y devuelto al cerrar.
- Formularios: etiquetas asociadas por `id` generado, errores con `role="alert"` y `aria-describedby`, campos sin
  etiqueta visible con `aria-label`.
- Contraste: texto ≥ 4,5:1; el estado nunca depende solo del color (siempre hay texto o número).
- Enlaces con aspecto de botón (`ButtonLink`) en vez de `<a><button>`.
- Movimiento: `prefers-reduced-motion` respetado.
- Tamaños: texto mínimo 12 px; objetivos táctiles de 32 a 40 px (mínimo WCAG 24 px).
