# Privacidad, consentimiento y marco legal

> **No es asesoramiento legal.** Este documento resume lo que el sistema hace con los datos y las normas
> bolivianas de referencia encontradas al 26/10/2026. No afirma que el sistema cumpla ninguna norma.
> Antes de usarlo con personas reales, un abogado debe revisarlo y el responsable debe completar los
> marcadores.

## Qué hay en el sistema

| Pieza | Dónde | Qué hace |
|---|---|---|
| Política de privacidad y aviso de videovigilancia | `/privacidad` (`src/pages/legal/PrivacyPage.tsx`) | Describe los datos que el sistema trata de verdad, revisado contra el código |
| Términos y condiciones | `/terminos` (`TermsPage.tsx`) | Uso del servicio, límites de la detección y obligaciones de los administradores |
| Cartel imprimible | `/aviso-camaras` (`CameraSignPage.tsx`) | Para colocar en cada zona con cámaras |
| Aceptación registrada | Registro y `LegalConsentGate.tsx` | Guarda en el perfil `legalAcceptance = {version, acceptedAt, adminCommitment?}`. Se vuelve a pedir si cambia `LEGAL_VERSION`. Los administradores aceptan además el compromiso sobre las cámaras |
| Aviso de almacenamiento | `StorageNotice.tsx` | Solo informa: la web **no** usa cookies de publicidad ni de analítica, solo almacenamiento esencial |
| Borrado de capturas | «Vehículos mal estacionados» (administrador del sistema) | Borra un reporte o todos los que superen el plazo. **No hay borrado automático** |

## Lo que debe completar el responsable

En `src/config/legal.ts`:
- `[NOMBRE DEL RESPONSABLE]`, `[CORREO DE CONTACTO]`, `[DIRECCIÓN]`, `[CIUDAD]`.
- `[PLAZO DE CONSERVACIÓN DE CAPTURAS]`: la pantalla propone 30 días, pero es solo un valor inicial.

Mientras queden marcadores, las páginas legales muestran el aviso «Borrador». Si cambia el texto, suba
`LEGAL_VERSION`.

Además, fuera del software:
- Conseguir la autorización que corresponda para instalar cámaras que enfocan la vía pública
  (alcaldía o dueño del predio). **No se verificó** una ordenanza específica de Cercado (Cochabamba).
- Colocar el cartel en cada zona con cámaras.
- No usar las cámaras para vigilar trabajadores. El Ministerio de Trabajo lo prohibió por resolución
  en 2015 (ver fuentes).

## Marco de referencia encontrado

- **No hay ley general de protección de datos personales** (a septiembre de 2026). Existen anteproyectos
  (AGETIC 2024, InternetBolivia) que no son ley.
- **Constitución Política del Estado:**
  - art. 21, num. 2: privacidad, intimidad, honra, propia imagen;
  - art. 130: acción de protección de privacidad ante un juez.
- **Ley 164 y su reglamento DS 1793:** consentimiento previo, expreso e informado para tratar datos
  personales en el ámbito de las TIC.
- **DS 1391:** consentimiento expreso para el sector de telecomunicaciones.
- **Ley 453** (consumidores), art. 40, num. 6: el proveedor debe proteger el secreto, la confidencialidad
  y la intimidad de la información.
- **Videovigilancia:** no se encontró una ley nacional específica. Hay una resolución del Ministerio de
  Trabajo (2015) contra cámaras para controlar trabajadores.
- **Cookies:** no hay una norma específica. El sistema no usa cookies de seguimiento, así que el aviso es
  solo informativo.

## Riesgos que siguen abiertos

- Las capturas se guardan como imagen dentro del reporte en Firestore y no se borran solas.
- Los proveedores (Google Firebase, Google Fonts, OpenStreetMap, OSRM) reciben la IP del visitante, y
  sus servidores pueden estar fuera de Bolivia.
- La aceptación queda en el perfil del usuario, que el propio usuario puede volver a escribir (las
  reglas validan la forma del dato, no impiden reescribirlo). No es una prueba con valor legal fuerte.

## Fuentes

- Opinión (16/09/2026), «¿Quién queda con tus datos?»: https://www.opinion.com.bo/tendencias/quien-queda-tus-datos-bolivia-todavia-tiene-ley-que-obligue-responder/20260916111314996213.html
- DLA Piper, Data Protection Laws – Bolivia: https://www.dlapiperdataprotection.com/?c=BO&t=law
- Lex Mundi, Data Privacy Guide – Bolivia: https://www.lexmundi.com/guides/data-privacy-guide/jurisdictions/latin-america/bolivia/
- InternetBolivia, cartilla «Derecho a la privacidad»: https://cursos.internetbolivia.org/wp-content/uploads/2024/10/cartilla-derecho-privacidad.pdf
- AGETIC, anteproyecto de ley de datos personales (2024): https://agetic.gob.bo/wp-content/uploads/2024/08/DATOS-PERSONALES-PRESENTACION-ANTEPROYECTO-DE-LEY-2024-firmado.pdf
- Ley 453 (Lexivox): https://www.lexivox.org/norms/BO-L-N453.html
- Ventas de Seguridad (2015), prohibición de cámaras para controlar trabajadores: https://www.ventasdeseguridad.com/en/news/latest-news/431-enterprises/15977-bolivian-government-bans-installation-of-surveillance-cameras-in-work-spaces.html.md
