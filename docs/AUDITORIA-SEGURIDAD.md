# Auditoría de seguridad de credenciales

Fecha: 26/10/2026. Alcance: credenciales de cámaras, claves de Firebase, reglas de la base, registros
(logs) y dependencias. Es una revisión del código, **no una prueba de penetración**.

## Hallazgos y estado

| # | Hallazgo | Estado | Cómo se comprobó |
|---|---|---|---|
| S1 | La colección `cameras` (IP, rutas y usuario de cada cámara) la podía leer **cualquier usuario con sesión**, conductores incluidos | **Corregido:** solo `isLaneAdmin()`. La web ya no se suscribe a `cameras` si el usuario no es administrador | Prueba de las reglas (`firestoreRules.test.ts`). Hay que desplegar las reglas |
| S2 | Una URL con `usuario:clave@` podía guardarse tal cual en Firestore | **Corregido:** `camerasService.register` rechaza cualquier URL con credenciales o tokens (en claro, codificados o enmascarados). La detección del navegador guarda la URL sin credenciales (`stripCredentials`) | Pruebas de `cameraUrls.test.ts` |
| S2b | Registros **antiguos** con la clave dentro de la URL se mostraban en pantalla, en el comando del detector y en el JSON exportado | **Corregido:** se enmascaran en pantalla, se quitan del comando y de la exportación, y *Cámaras* muestra una alerta roja para volver a registrarlas | Pruebas de `cameraSources.test.ts` |
| S3 | `maskCredentials` no ocultaba credenciales dentro de URLs **codificadas** (`src=rtsp%3A%2F%2Fu%3Ap%40…`) | **Corregido:** revisa también la versión decodificada y oculta los tokens | Pruebas de `cameraUrls.test.ts` |
| S4 | Usuario y clave viajaban en la URL del asistente local (`/fetch?user=&pass=`, `/mjpeg?…`) y quedaban en el historial del navegador | **Corregido (asistente 1.3.0):** van en el cuerpo de `POST /stream`, que devuelve un token temporal (30 min, en memoria). El asistente **rechaza** usuario y clave en la URL | `test_agent_probe.py` y prueba de punta a punta con una cámara simulada |
| S5 | `mobile/.gitignore` no excluía `google-services.json` | **Corregido:** se excluyen `google-services.json`, `GoogleService-Info.plist` y `.env` | Lectura del archivo |
| S6 | `VITE_FIREBASE_*` en el navegador | **Correcto por diseño:** la configuración web de Firebase es pública; protegen las reglas | — |
| S7 | Historial de git: no sé si `.env`, `serviceAccountKey.json` o `google-services.json` se subieron alguna vez | **Pendiente tuyo:** comandos abajo | No tengo acceso a `.git` |
| S8 | Mensajes de error del asistente podían incluir la URL de la cámara | **Corregido:** pasan por `secret_store.redact`. El detector ya lo hacía. El asistente no escribe registros (`log_message` silencioso) | Revisión del código |
| S9 | `mobile/.expo/dev/logs/start.log` contiene la clave web de Firebase | Riesgo bajo: es pública por diseño y la carpeta `.expo/` está excluida de git | Búsqueda de patrones de claves |

**Contraseñas de cámaras (resumen del diseño actual):**
- Solo existen en la PC del estacionamiento, en `%LOCALAPPDATA%\EstacionamientoInteligente\camaras.local.json`, cifradas con DPAPI de Windows.
- Llegan al asistente por `POST` desde páginas permitidas, y solo para direcciones de red local.
- Nunca van a Firestore, a la URL ni al comando del detector.

## Dependencias (`npm audit`)

- **Web:** se aplicó `npm audit fix` sin `--force`. Solo cambió `package-lock.json`, dentro de los
  rangos permitidos: vite 8.3.5, vitest 5.0.5, source-map-js 1.2.2. Las pruebas y el build siguen pasando.
- **Quedan 4 «altas»:** son la cadena `firebase` → `@firebase/firestore` → `@grpc/grpc-js`. `npm audit`
  propone bajar a firebase 9.14.0, un cambio incompatible que **no se aplica**. Además, `grpc-js` solo
  se usa cuando Firestore corre en Node, no en el navegador.
- **App móvil:** 12 avisos (9 altas). Están en herramientas de Expo (`@expo/cli`, `node-forge`, `zod`)
  y en la misma cadena de firebase. Las correcciones automáticas proponen bajar Expo a la versión 44,
  lo que rompe la app. El arreglo sin `--force` cambiaba el lockfile y no lo pude compilar aquí, así
  que **no lo apliqué**. Conviene revisarlo al actualizar Expo.

## Comprobar el historial de git (S7)

En PowerShell, en la carpeta del proyecto:

```powershell
git log --all --oneline -- .env vision/serviceAccountKey.json mobile/.env mobile/google-services.json
git ls-files .env vision/serviceAccountKey.json mobile/.env mobile/google-services.json
```

Si **ninguno** imprime nada, nunca se subieron.

Si `git log` muestra commits:
1. **Rote** la clave en la consola de Firebase. En *Configuración del proyecto → Cuentas de servicio*,
   genere una clave nueva y **elimine la anterior**.
2. Borrar el archivo del historial **no basta** si el repositorio ya se publicó.

Si `git ls-files` muestra algún archivo, deje de seguirlo con
`git rm --cached <archivo>`. El archivo queda en su disco.

## Pendientes conocidos

- La aceptación legal la puede reescribir el propio usuario (las reglas validan la forma, no la impiden).
- No hay borrado automático de capturas (se hace desde *Vehículos mal estacionados*).
- No se probó contra una cámara RTSP real ni en el Windows del estacionamiento (DPAPI).
