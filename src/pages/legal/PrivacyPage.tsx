import { Link } from 'react-router-dom'
import { LEGAL_PARTY } from '../../config/legal'
import { LegalLayout } from './LegalLayout'

/**
 * Política de privacidad y aviso de videovigilancia.
 * Describe lo que el sistema HACE de verdad (revisado contra el código). Si cambia el tratamiento
 * de datos, hay que actualizar este texto y subir LEGAL_VERSION en src/config/legal.ts.
 */
export function PrivacyPage() {
  const p = LEGAL_PARTY
  return (
    <LegalLayout title="Política de privacidad y aviso de videovigilancia">
      <section>
        <h2>1. Quién es responsable</h2>
        <p>
          Responsable del tratamiento: <strong>{p.responsible}</strong>, {p.address}, {p.city}. Contacto para
          cualquier consulta o pedido sobre sus datos: <strong>{p.contactEmail}</strong>.
        </p>
        <p>
          «Estacionamiento Inteligente» es un prototipo desarrollado como proyecto de grado. Informa la disponibilidad
          de espacios de estacionamiento a partir de cámaras y visión artificial.
        </p>
      </section>

      <section>
        <h2>2. Qué datos se tratan</h2>
        <div className="overflow-x-auto">
        <table className="min-w-[34rem] text-xs sm:text-sm">
          <thead>
            <tr>
              <th>Dato</th>
              <th>De dónde sale</th>
              <th>Dónde queda</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Nombre, correo, celular (opcional), foto de perfil (si entra con Google), rol, carriles que sigue o administra, preferencias de avisos</td>
              <td>Lo escribe usted al registrarse o en su perfil; Google entrega nombre, correo y foto si usa «Continuar con Google»</td>
              <td>Base de datos (Firebase Firestore)</td>
            </tr>
            <tr>
              <td>Fecha de alta, último ingreso, versión y fecha en que aceptó estos documentos</td>
              <td>Se registran solos</td>
              <td>Base de datos, en su perfil</td>
            </tr>
            <tr>
              <td>Ubicación aproximada</td>
              <td>Su navegador, solo si usted lo permite</td>
              <td>No se guarda en la base: se usa en su dispositivo para ordenar carriles por distancia. Si pide una ruta, el origen y el destino se envían al servicio de rutas (punto 5)</td>
            </tr>
            <tr>
              <td>Imágenes de las cámaras del estacionamiento</td>
              <td>Cámaras fijas que enfocan los espacios (pueden aparecer vehículos, placas y personas que pasan)</td>
              <td>El video se analiza en la computadora del estacionamiento o en el navegador del administrador. <strong>No se graba ni se sube video.</strong> En la base solo queda el estado de cada espacio (libre, ocupado o indeterminado) y cifras de ocupación</td>
            </tr>
            <tr>
              <td>Captura de un vehículo mal estacionado</td>
              <td>Recorte de la imagen de la cámara (hasta 520 px de ancho) alrededor del vehículo; puede mostrar la placa y personas cercanas</td>
              <td>Base de datos, dentro del reporte. Solo la ven los administradores</td>
            </tr>
            <tr>
              <td>Imagen de referencia del estacionamiento (plano o «maqueta»)</td>
              <td>Una imagen de la cámara usada para dibujar los espacios</td>
              <td>Base de datos. Solo la ven los administradores</td>
            </tr>
            <tr>
              <td>Avisos que usted recibe (por ejemplo, «se liberó un espacio»)</td>
              <td>Los genera el sistema según los carriles que sigue</td>
              <td>Base de datos, asociados a su cuenta</td>
            </tr>
            <tr>
              <td>Registro de cambios manuales</td>
              <td>Cuando un administrador corrige un espacio o un carril: quién, qué y cuándo</td>
              <td>Base de datos. Solo lo ven los administradores; no se puede modificar</td>
            </tr>
            <tr>
              <td>Usuario y contraseña de las cámaras</td>
              <td>Los escribe el administrador al agregar una cámara</td>
              <td><strong>No</strong> van a la base: quedan cifrados solo en la computadora del estacionamiento</td>
            </tr>
          </tbody>
        </table>
        </div>
        <p className="mt-3">
          El sistema <strong>no</strong> hace reconocimiento facial, <strong>no</strong> lee placas (no hay lectura
          automática de matrículas) y <strong>no</strong> identifica a las personas que aparecen en las imágenes.
        </p>
      </section>

      <section>
        <h2>3. Para qué se usan</h2>
        <ul>
          <li>Mostrar a los conductores qué carriles y espacios están disponibles, y enviarle los avisos que usted active.</li>
          <li>Permitir el acceso a la cuenta y que cada persona vea solo lo que su rol permite.</li>
          <li>Que los administradores gestionen los carriles y revisen reportes <strong>informativos</strong> de mal estacionamiento (no generan multas).</li>
          <li>Medir y mejorar la precisión del sistema con estadísticas de ocupación (cifras, no imágenes).</li>
        </ul>
        <p>No se venden datos ni se usan para publicidad.</p>
      </section>

      <section>
        <h2>4. Base del tratamiento</h2>
        <p>
          Los datos de su cuenta se tratan con su <strong>consentimiento</strong>, que usted da al registrarse y que queda
          registrado con la versión de este documento y la fecha. Puede retirarlo pidiendo la eliminación de su cuenta
          (punto 8).
        </p>
        <p>
          Las cámaras captan la vía pública o el estacionamiento: el responsable debe contar con la autorización que
          corresponda para instalarlas y debe señalizar la zona con un aviso de videovigilancia (punto 10).
        </p>
      </section>

      <section>
        <h2>5. Con quién se comparten (proveedores)</h2>
        <ul>
          <li><strong>Google Firebase</strong> (autenticación, base de datos y alojamiento de la web). Los servidores pueden estar fuera de Bolivia.</li>
          <li><strong>Google</strong>, si usa «Continuar con Google» para entrar, y Google Fonts, que entrega la tipografía de la web (recibe la dirección IP del visitante).</li>
          <li><strong>OpenStreetMap</strong>: las imágenes del mapa y la búsqueda de direcciones (Nominatim) reciben la dirección IP y lo que se busca.</li>
          <li><strong>OSRM</strong> (servidor público de rutas): recibe el origen y el destino cuando usted pide «cómo llegar». Si abre la ruta en Google Maps, Google recibe esos puntos.</li>
          <li><strong>jsDelivr</strong>: solo si el navegador del administrador no encuentra el motor de detección en la web, lo descarga de ese servicio.</li>
        </ul>
        <p>Fuera de estos proveedores, los datos no se entregan a terceros salvo pedido de autoridad competente conforme a la ley.</p>
      </section>

      <section id="almacenamiento">
        <h2>6. Almacenamiento en su navegador («cookies»)</h2>
        <p>
          La web <strong>no usa cookies de publicidad ni de analítica</strong>. Solo guarda lo necesario para
          funcionar:
        </p>
        <ul>
          <li>La sesión iniciada (Firebase Authentication, en el almacenamiento del navegador).</li>
          <li>El tema claro u oscuro elegido.</li>
          <li>Que usted ya vio el aviso de almacenamiento.</li>
          <li>Una marca temporal para recargar la página una sola vez tras una actualización.</li>
          <li>En el modo de demostración, los datos de ejemplo.</li>
        </ul>
        <p>Puede borrarlos desde la configuración de su navegador; si borra la sesión, tendrá que volver a entrar.</p>
      </section>

      <section>
        <h2>7. Cuánto tiempo se conservan</h2>
        <ul>
          <li>Datos de la cuenta: mientras la cuenta exista.</li>
          <li>
            Capturas de mal estacionamiento: plazo previsto <strong>{p.captureRetention}</strong>. Hoy el sistema{' '}
            <strong>no las borra solo</strong>: las elimina el administrador del sistema desde «Vehículos mal
            estacionados» (una por una o todas las que superen el plazo).
          </li>
          <li>Estados de los espacios y cifras de ocupación: mientras el servicio funcione.</li>
          <li>Video: no se conserva (se analiza y se descarta).</li>
        </ul>
      </section>

      <section>
        <h2>8. Sus derechos</h2>
        <p>
          Puede pedir <strong>conocer</strong> qué datos suyos hay, <strong>corregirlos</strong>,{' '}
          <strong>eliminarlos</strong> u <strong>oponerse</strong> a su uso, escribiendo a {p.contactEmail}. Su nombre y
          celular puede cambiarlos usted mismo en «Perfil». La Constitución boliviana (art. 130) reconoce además la acción
          de protección de privacidad ante un juez.
        </p>
      </section>

      <section>
        <h2>9. Seguridad</h2>
        <p>
          Acceso por roles (reglas de la base de datos), conexión cifrada (https), contraseñas de cámaras cifradas solo en
          la computadora del estacionamiento y capturas visibles solo para administradores. Ninguna medida es infalible:
          si detecta un problema, avísenos al contacto indicado.
        </p>
      </section>

      <section id="videovigilancia">
        <h2>10. Aviso de videovigilancia</h2>
        <p>
          Las zonas con cámaras deben tener un cartel visible que diga, como mínimo: que hay cámaras, para qué (medir la
          ocupación de los espacios), quién es el responsable ({p.responsible}) y dónde pedir información ({p.contactEmail}).
          Las cámaras solo deben enfocar los espacios de estacionamiento y evitar ventanas, puertas o interiores de
          viviendas y comercios.
        </p>
        <p>
          Hay un cartel listo para imprimir en{' '}
          <Link to="/aviso-camaras" className="text-primary underline">Cartel de videovigilancia</Link>.
        </p>
      </section>

      <section>
        <h2>11. Menores de edad</h2>
        <p>El servicio está pensado para conductores y no está dirigido a menores de 18 años.</p>
      </section>

      <section>
        <h2>12. Marco legal</h2>
        <p>
          A la fecha de esta versión, Bolivia no tiene una ley general de protección de datos personales. Este documento
          toma como referencia la Constitución Política del Estado (art. 21, num. 2: privacidad, intimidad y propia imagen;
          art. 130: acción de protección de privacidad), la Ley 164 de Telecomunicaciones y TIC y su reglamento (DS 1793),
          y la Ley 453 de derechos de usuarios y consumidores (art. 40, num. 6: confidencialidad de la información). Es
          un texto informativo: no afirma el cumplimiento de ninguna norma y no reemplaza la revisión de un abogado.
        </p>
      </section>

      <section>
        <h2>13. Cambios</h2>
        <p>
          Si este documento cambia, se publica una versión nueva y se le pedirá aceptarla otra vez al entrar. Ver también
          los <Link to="/terminos" className="text-primary underline">Términos y condiciones</Link>.
        </p>
      </section>
    </LegalLayout>
  )
}
