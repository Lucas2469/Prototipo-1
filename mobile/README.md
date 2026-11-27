# App móvil — Estacionamiento Inteligente (Expo / React Native)

App para el **conductor**. Corre en el celular con **Expo Go**.
El celular **no** se usa como cámara del estacionamiento: la detección usa cámaras IP / DVR / NVR
(ver `docs/REQUISITOS-CAMARAS.md`).

## Qué hace
- **Carriles:** lista y mapa (OpenStreetMap) con disponibilidad en tiempo real y distancia desde tu ubicación.
  Lee la misma base Firestore que el sistema web; sin claves de Firebase muestra carriles de ejemplo.
- **Cuenta:** iniciar y cerrar sesión con la misma cuenta del sistema web.

## Permisos que pide
- **Ubicación (mientras se usa la app):** solo para ordenar los carriles por cercanía. No se guarda.
- **Cámara y micrófono:** no se piden (bloqueados en `app.json`).

## Preparar (una sola vez)
1. Instala **Expo Go** en el celular (Play Store o App Store).
2. En el PC: `cd mobile` y `npm install`.
3. (Opcional) copia `.env.example` como `.env` y pega las claves de Firebase del proyecto web para ver los carriles reales.

## Probar
1. En `mobile`: `npx expo start`. Aparece un **código QR en la terminal**: escanéalo con Expo Go (Android) o con la cámara del iPhone.
2. Si Expo Go no encuentra el PC: `npx expo start --tunnel` o revise que el firewall permita Node en redes privadas.
