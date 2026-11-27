import { Link } from 'react-router-dom'
import { NO_PAYMENT_NOTICE } from '../../config/app'
import { LEGAL_PARTY } from '../../config/legal'
import { LegalLayout } from './LegalLayout'

/** Términos y condiciones de uso. Ver la nota de LEGAL_VERSION en src/config/legal.ts. */
export function TermsPage() {
  const p = LEGAL_PARTY
  return (
    <LegalLayout title="Términos y condiciones de uso">
      <section>
        <h2>1. Qué es el servicio</h2>
        <p>
          «Estacionamiento Inteligente», ofrecido por <strong>{p.responsible}</strong> ({p.contactEmail}), es un
          prototipo desarrollado como proyecto de grado que <strong>informa</strong> la disponibilidad de espacios de
          estacionamiento a partir de cámaras y visión artificial. {NO_PAYMENT_NOTICE}
        </p>
      </section>

      <section>
        <h2>2. La información puede equivocarse</h2>
        <ul>
          <li>
            El sistema detecta vehículos y deduce si cada espacio está ocupado. Un espacio «libre» es uno donde la cámara
            no vio un vehículo en las últimas lecturas: <strong>no es una verificación física</strong> ni una reserva.
          </li>
          <li>
            Puede fallar por oclusiones (un vehículo tapa a otro), noche, lluvia, reflejos, cámaras caídas o mal
            ubicadas. Cuando no hay evidencia suficiente, el espacio se muestra como <strong>indeterminado</strong>.
          </li>
          <li>Los datos tienen unos segundos de retraso y pueden cambiar mientras usted llega.</li>
          <li>Respete siempre la señalización y las normas de tránsito, por encima de lo que muestre la aplicación.</li>
        </ul>
      </section>

      <section>
        <h2>3. Reportes de mal estacionamiento</h2>
        <p>
          Son <strong>informativos</strong> y de uso interno de los administradores. No son una prueba, no generan multas y
          pueden ser erróneos.
        </p>
      </section>

      <section>
        <h2>4. Su cuenta</h2>
        <ul>
          <li>Los datos que registre deben ser verdaderos. La cuenta es personal: no comparta su contraseña.</li>
          <li>
            No está permitido intentar acceder a datos de otras personas, alterar el sistema, sobrecargarlo ni usarlo con
            fines ilícitos. Ante un uso indebido, la cuenta puede ser suspendida.
          </li>
          <li>Puede pedir la eliminación de su cuenta en cualquier momento a {p.contactEmail}.</li>
        </ul>
      </section>

      <section>
        <h2>5. Obligaciones de los administradores</h2>
        <p>Quien administra carriles o cámaras se compromete a:</p>
        <ul>
          <li>Usar las cámaras solo para medir la ocupación de los espacios, enfocando únicamente esos espacios.</li>
          <li>Contar con la autorización correspondiente y colocar el cartel de videovigilancia en cada zona con cámaras.</li>
          <li>No copiar, publicar ni compartir capturas fuera del sistema, y eliminarlas al cumplirse el plazo de conservación.</li>
          <li>Proteger las contraseñas de las cámaras y la computadora del estacionamiento.</li>
          <li>Corregir a mano un espacio solo cuando lo haya comprobado.</li>
        </ul>
        <p>Esta aceptación queda registrada con la fecha y la versión de estos términos.</p>
      </section>

      <section>
        <h2>6. Disponibilidad y responsabilidad</h2>
        <p>
          El servicio se ofrece «tal como está», sin garantía de funcionamiento continuo ni de exactitud. En la medida que
          lo permita la ley, el responsable no responde por decisiones tomadas solo en base a la información mostrada
          (por ejemplo, un espacio que resultó ocupado).
        </p>
      </section>

      <section>
        <h2>7. Privacidad</h2>
        <p>
          El uso de sus datos se explica en la <Link to="/privacidad" className="text-primary underline">Política de privacidad</Link>.
        </p>
      </section>

      <section>
        <h2>8. Cambios y ley aplicable</h2>
        <p>
          Si estos términos cambian, se publicará una versión nueva y se le pedirá aceptarla al entrar. Se rigen por las
          leyes del Estado Plurinacional de Bolivia. Consultas: {p.contactEmail}.
        </p>
      </section>
    </LegalLayout>
  )
}
