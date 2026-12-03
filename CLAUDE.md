# Estacionamiento Inteligente — guía para Claude Code

Proyecto de grado de Lucas Espinoza (Ingeniería de Sistemas Informáticos, Univalle Cochabamba):
«Sistema híbrido basado en visión artificial para la identificación de carriles disponibles del
estacionamiento tarifado en el municipio de Cercado de Cochabamba».
Web de administración + app móvil del conductor + detección de ocupación con cámaras (YOLO).

## Reglas de trabajo (obligatorias)

1. Responder en **español**, conciso y directo. Sin relleno ni resúmenes largos de lo ya hecho.
2. Todo cambio que se diga hecho debe estar **verificado** (código leído, tests, build). Si algo no
   se pudo verificar, decirlo claramente.
3. El usuario prueba **solo en la versión desplegada** (Firebase Hosting), no con `npm run dev`.
   Al terminar trabajo de código, dar **un único bloque de comandos de PowerShell** para desplegar.
4. **No hacer `git commit` ni `git push`** hasta que el usuario lo pida.
5. **No mostrar ni copiar** el contenido de `.env`, `vision/serviceAccountKey.json`, `mobile/.env`
   ni `mobile/google-services.json`. Se pueden leer solo los nombres de las variables.
6. Preguntar lo mínimo; si algo es obvio, decidir e informar.
7. Si algo pedido ya existe, decirlo en vez de reescribirlo. Si una instrucción contradice el
   código, señalarlo.
8. No poner comandos de ejemplo o de "deshacer" en bloques de código que parezcan pasos a ejecutar.

## Despliegue

- Proyecto Firebase: `proyecto-de-grado-71616` (cuenta superlecheundertaker@gmail.com, plan Spark).
- La CLI ya tiene sesión con esa cuenta: **no incluir `firebase logout` / `firebase login`** en los
  bloques de despliegue.
- Bloque estándar:

```powershell
cd C:\Users\LUCAS\Desktop\Prototipo-1-main
npm run test
npm run build
firebase deploy --only hosting
```

  (Agregar `firestore:rules` al `--only` solo si cambió `firestore.rules`.)

## Stack y comandos

- Web: React 19 + Vite + TypeScript + Tailwind v4, Firebase Auth/Firestore, Recharts, Leaflet,
  onnxruntime-web (YOLO en el navegador). Tests: Vitest (`npm run test`). Lint: oxlint (`npm run lint`).
- Visión (Python, `vision/`): YOLO26 + OpenCV. Tests con `python -m unittest` (archivos `test_*.py`).
  En Windows, `pip install --user`.
- Móvil (`mobile/`): Expo / React Native (ver `mobile/AGENTS.md`).
- **Modo demostración**: sin variables `VITE_FIREBASE_*` la web usa datos locales; cuentas
  `admin@demo.local`, `admin.carril@demo.local`, `conductor@demo.local` (contraseña `demo1234`).
  Sirve para probar la interfaz sin tocar Firestore.

## Estructura

- `src/core/` lógica pura con tests (motor de ocupación de 3 estados con oclusión, geometría,
  validación, legal, retención).
- `src/services/` acceso a Firestore / almacén mock. `src/hooks/useLiveData.ts` suscripciones.
- `src/components/ui/` sistema de componentes (Button, Card, Modal, Alert, StatCard, Skeleton…).
- `src/index.css` tokens de diseño: paleta azul grisáceo/grafito/blanco cálido, **glassmorfismo**
  (`glass`, `glass-strong`, `glass-card`, `glass-bar`), fondo `aurora`, animaciones 3D
  (`tilt-3d` + `hooks/useTilt3D.ts`, `stagger-3d`, `dialog-enter`), escena 3D de la portada
  (`components/brand/ParkingScene3D.tsx`). Respetar `prefers-reduced-motion`.
- `vision/agent.py` asistente local de cámaras (127.0.0.1:8765), se abre bajo demanda desde la web
  (`estacionamiento-asistente://`) y se cierra tras 15 min sin uso. Paquete descargable:
  `public/descargas/asistente-camaras.zip` (regenerar con `vision/empaquetar_asistente.py`).
- `docs/` guías: PLAN-PRUEBAS, GUIA-PROBLEMAS, MARCO-LEGAL, AUDITORIA-SEGURIDAD, GUIA-DISENO, etc.
- `Claude outputs/` carpeta temporal de trabajo (ignorada por git).

## Pendientes conocidos

- Cuota de escrituras de Firestore (Spark: 20k/día): el detector escribe todos los cajones al menos
  una vez por minuto + latido de cámara cada 15 s. Optimización propuesta (escribir solo cambios,
  latido cada 60 s) sin aprobar todavía.
- Datos del responsable legal en `src/config/legal.ts` siguen como [marcadores].
- Las tablas en celular usan desplazamiento horizontal (podrían pasar a tarjetas).
