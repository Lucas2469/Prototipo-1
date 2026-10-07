# Guía de Firebase: registro, inicio de sesión y gestión de usuarios

Pasos que se hacen **una sola vez, a mano, en la consola de Firebase** para que el código
de usuarios (módulo 5.1 del perfil) funcione contra el proyecto real.
Consola: https://console.firebase.google.com → proyecto **proyecto de grado**.

Orden recomendado: 1 → 2 → 3 → 4 → 5.

## 1. Habilitar el acceso con correo y contraseña
1. **Authentication** → pestaña **Sign-in method** (Método de acceso).
2. **Correo electrónico/contraseña** → **Habilitar** (solo el primer interruptor; el "vínculo por
   correo" no se usa) → **Guardar**.

> Si falta este paso, el registro muestra: "El acceso con correo y contraseña no está habilitado".

## 2. Crear el primer administrador del sistema
Solo un administrador puede crear a los demás, así que el primero se prepara a mano.

1. **Authentication → Users → Add user** (Agregar usuario): correo y contraseña (mín. 8
   caracteres, letras y números). Copia el **UID** que aparece en la tabla.
2. **Firestore Database → colección `users` → Add document**:
   - **Document ID**: pega el UID exacto del paso anterior (no lo dejes automático).
   - Campos:

   | Campo | Tipo | Valor |
   |---|---|---|
   | `uid` | string | el mismo UID |
   | `email` | string | el correo en minúsculas |
   | `displayName` | string | tu nombre |
   | `role` | string | `admin_sistema` |
   | `active` | **boolean** | `true` (no como texto) |
   | `createdAt` | string | por ejemplo `2026-10-07T12:00:00.000Z` |

3. Si la colección `users` ya tiene documentos de pruebas anteriores, revisa que cada uno tenga
   como ID el UID real de su cuenta en Authentication y `active` como booleano. Los que no
   correspondan a una cuenta real se pueden borrar desde la consola.

## 3. Publicar las reglas de seguridad
1. **Firestore Database → pestaña Reglas (Rules)**.
2. Borra todo el contenido y pega el archivo `firestore.rules` del proyecto (ábrelo con el
   editor y copia todo).
3. **Publicar**.

Alternativa con la CLI: `firebase deploy --only firestore:rules` (requiere `firebase login`).

Las reglas nuevas hacen que: el registro público solo cree conductores; cada persona edite solo
sus datos personales; y únicamente el administrador del sistema cree, cambie roles o elimine
perfiles. Se eliminó `pendingRoles` (permitía reclamar un rol ajeno con un correo no verificado).
Si en Firestore existe esa colección de pruebas anteriores, se puede borrar.

## 4. Dominios autorizados
**Authentication → Settings → Authorized domains**: `localhost` ya viene incluido. Si publicas
la app (Hosting u otro dominio), agrega ese dominio aquí o el login fallará.

## 5. Correo de restablecimiento de contraseña (opcional)
**Authentication → Templates → Password reset**: puedes cambiar el idioma a español y el
remitente. Los correos suelen llegar a *spam* las primeras veces.

## Prueba de punta a punta
1. `npm run dev` → `/register`: crea un conductor → entra a `/map`. En Firestore aparece
   `users/{uid}` con `role: conductor`.
2. Cierra sesión → `/login` con el administrador del paso 2 → **Usuarios**.
3. **Crear usuario**: crea un administrador de carril (con carriles a cargo). Tu sesión no se
   cierra. Inicia sesión con esa cuenta en una ventana privada y verifica que no ve **Usuarios**.
4. **Editar**, **Desactivar** (esa persona ya no puede entrar) y **Eliminar** a un usuario de
   prueba. Elimínalo también en **Authentication → Users** si quieres liberar su correo.
5. Intenta eliminarte a ti mismo o al único administrador: la app debe impedirlo.

## Problemas frecuentes
| Mensaje | Causa |
|---|---|
| "no está habilitado en Firebase" | Falta el paso 1 |
| "Tu cuenta existe, pero no tiene perfil" | Falta el documento `users/{uid}` o su ID no es el UID |
| "Missing or insufficient permissions" en consola | Reglas sin publicar, o `active` no es booleano `true` |
| "Ya existe una cuenta con este correo" | El correo ya está en Authentication (bórralo ahí si fue una prueba) |
