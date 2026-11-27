# Guía de solución de problemas

Para quien opera el estacionamiento, sin conocimientos técnicos. Busque el síntoma y siga los pasos
en orden. Si nada funciona, anote **qué hizo, qué mensaje apareció y a qué hora**, y páselo a quien
mantiene el sistema.

## Antes de nada: las tres piezas

1. **La web**, que se abre en el navegador.
2. **El asistente de cámaras**: la ventana negra que abre `vision\iniciar-asistente.bat`. Solo hace
   falta para agregar o ver cámaras.
3. **El detector**: la ventana que corre `detect.py`, una por cámara. Es el que actualiza los cajones.

La mayoría de los problemas son una de estas tres piezas **cerrada**, o una PC **sin internet**.

## Cámaras

| Síntoma | Qué hacer |
|---|---|
| No tengo una cámara para probar | Use la **cámara simulada**: `vision\iniciar-camara-simulada.bat` (pasos en `docs/GUIA-CONEXION-CAMARAS.md`) |
| «Falta el asistente de cámaras en esta PC» | Pulse **Abrir asistente** y acepte la pregunta del navegador. Si no pasa nada, instálelo una vez: **Descargar asistente (Windows)** → `instalar.bat` (o `vision\instalar-asistente.bat` con la carpeta del proyecto). La pantalla lo detecta sola |
| El asistente «desaparece» después de un rato | Es normal: se cierra tras 15 min sin uso para no gastar memoria. Vuelva a pulsar **Abrir asistente** |
| La búsqueda no encuentra la cámara | Verifique que la cámara esté encendida y en el **mismo router** que la PC. Si sigue sin aparecer, busque su IP en la app de la cámara o en el router y use **Escribir los datos** |
| «La cámara rechazó el usuario o la contraseña» | Use la cuenta **de la cámara**, no la del Wi‑Fi. En EZVIZ e Imou es el código de la etiqueta. Tras varios intentos fallidos, espere 5 minutos |
| «No llegó ninguna imagen» | En la configuración de la cámara elija **H.264** (no H.265) |
| Aviso amarillo de resolución baja | Use el **flujo principal** de la cámara, no el secundario |
| El video de una cámara encontrada con la búsqueda deja de verse tras un rato | El permiso de vista previa dura 30 minutos (o hasta cerrar el asistente): pulse **Desconectar** y otra vez **Usar esta cámara** |
| En *Cámaras* aparece una alerta roja de «contraseña guardada en la base» | Elimine esa cámara, agréguela de nuevo con **Agregar cámara** y **cambie la contraseña** de la cámara |
| Una cámara figura como «Fuente retirada (webcam o celular)» | La webcam y el celular ya no se admiten: elimínela y agregue una cámara IP |

Más detalle: `docs/GUIA-CONEXION-CAMARAS.md`.

## El mapa de cajones

| Síntoma | Qué hacer |
|---|---|
| **Todos los cajones quedan iguales y no cambian** | El detector está cerrado o la PC no tiene internet. Abra la ventana del detector: debe imprimir una línea cada pocos segundos. Si no, vuelva a ejecutar el comando de *Cámaras → (cámara) → Cómo conectar el detector* |
| **Muchos cajones en «Indeterminado»** | Normal si están **tapados** por otro vehículo, si es **de noche** o si la cámara **se cortó**. Si dura mucho, revise que la cámara se vea bien. Una segunda cámara desde otro ángulo resuelve los tapados |
| Un cajón marca ocupado sin auto (o libre con auto) | Revise en *Mapeo de espacios* que el cajón dibujado coincida con las líneas del piso. Si la cámara se movió, hay que volver a mapear. Mientras tanto, el administrador puede corregirlo a mano |
| Tarda en cambiar cuando un auto entra o sale | Es a propósito: el sistema espera varias lecturas iguales para no equivocarse con autos que pasan. Lo normal son entre 10 y 30 segundos |
| El detector dice «Este carril no tiene espacios mapeados» | Entre a *Cámaras → Mapeo de espacios* y dibuje los cajones (o use **Mapear automáticamente**) |
| El detector dice «La webcam del equipo no se admite» | En `--source` va la dirección de la cámara IP (`rtsp://…`), no un número |
| «Imagen demasiado oscura» o «congelada» | La cámara no ve bien: revise la luz o el infrarrojo y que la lente esté limpia. Mientras dure, el sistema conserva el último estado confiable |

## Cuentas y avisos legales

| Síntoma | Qué hacer |
|---|---|
| Al entrar aparece «Antes de continuar» | Es la aceptación de los términos y la privacidad. Se pide una vez por versión. Los administradores marcan además el compromiso sobre las cámaras |
| Las páginas legales dicen «Borrador» | Faltan los datos del responsable en `src/config/legal.ts` |
| Un conductor no ve las cámaras | Es lo esperado: solo los administradores las ven |
| No se pueden borrar las capturas de mal estacionamiento | Solo el **administrador del sistema** puede: *Vehículos mal estacionados → Conservación de capturas* |

## Si hay que reinstalar o actualizar

En PowerShell, en la carpeta del proyecto:

```powershell
npm install
npm test
npm run build
firebase deploy --only "hosting,firestore:rules"
```

Y en la carpeta `vision`, para comprobar el detector:
`.\venv\Scripts\python.exe -m unittest discover -p "test_*.py"`
