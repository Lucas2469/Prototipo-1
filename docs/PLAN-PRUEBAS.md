# Plan de pruebas en un estacionamiento real

> **Estado:** plan, **sin resultados todavía**. Los umbrales de aceptación son **objetivos propuestos**
> para decidir si el sistema está listo; no son cifras medidas. Anote los resultados reales en
> `vision/dataset/resultados.csv` (lo llena `evaluate.py`) y en la hoja de la sección 6.

## 1. Cuatro cosas distintas que hay que probar por separado

| Nivel | Qué significa | Cómo se comprueba | Herramienta |
|---|---|---|---|
| **A. Cámara conectada** | Llega video desde la cámara | La prueba del asistente informa resolución y FPS | *Agregar cámara* (paso 3) |
| **B. Vehículos detectados** | El modelo encuentra los autos en la imagen | Cajas sobre los autos en la ventana del detector | `detect.py --display` |
| **C. Cajones identificados** | Cada cajón del sistema coincide con uno real | Los cajones dibujados caen sobre las líneas pintadas | *Mapeo de espacios* |
| **D. Mapa confiable** | El estado libre/ocupado de cada cajón coincide con la realidad | Comparación con la **verdad de terreno** etiquetada a mano | `dataset.py` + `evaluate.py` |

Que A funcione no implica B, y que B funcione no implica D. Un cajón mal dibujado (C) arruina D aunque
el modelo detecte perfecto.

## 2. Verdad de terreno (lo que se compara)

1. Grabe **videos** de cada cámara: día, tarde, noche, lluvia si la hay. Cada video debe durar de 5 a
   15 minutos e incluir autos que entran y salen. Detalle en `docs/GUIA-EVALUACION.md`, sección 1.
2. Exporte los cajones de cada carril:
   `python dataset.py cajones --lane-id <carril> --salida dataset/cajones/<carril>.json`
3. Anote los videos en `dataset/videos.csv`, con la columna `condicion` (`dia`, `noche`, `oclusion`,
   `baja_resolucion`…).
4. Extraiga **200–500 fotogramas** y etiquete cada cajón a mano. El valor `?` («no se ve») sirve para
   cajones realmente tapados:
   `python dataset.py extraer --dataset dataset --total 300`, luego `python dataset.py etiquetar --dataset dataset`
5. Revise el balance: `python dataset.py revisar --dataset dataset`
6. Mida: `python evaluate.py --dataset dataset --model yolo26n --csv dataset/resultados.csv`

**Qué entrega `evaluate.py`:**
- precisión, exhaustividad (recall), F1 y exactitud;
- la matriz de confusión;
- los resultados por condición y por video;
- el porcentaje de cajones **indeterminados** del motor con oclusión;
- las **detecciones duplicadas** (dos cajas sobre el mismo vehículo);
- la latencia.

Los umbrales se eligen con la parte de «calibración» y se informan con la de «validación». **Solo los
números de validación** van al documento.

**Definiciones** (cajón «ocupado» = positivo):
- **Falso libre** = un cajón ocupado que el sistema muestra libre. Es el error más dañino para el
  conductor.
- **Falso ocupado** = un cajón libre que el sistema muestra ocupado.

## 3. Los 10 escenarios

En todos: anote fecha, hora, cámara (marca, modelo, resolución), altura y ángulo aproximados, y el modelo usado.

| # | Escenario | Cómo se arma | Qué se mide | Objetivo propuesto de aceptación |
|---|---|---|---|---|
| 1 | Una cámara con vista despejada de varios cajones | 1 cámara alta y fija, 6–15 cajones, de día | F1 y exactitud de validación; falsos libres | F1 ≥ 0,90; falsos libres ≤ 3 % de los cajones ocupados |
| 2 | Vista lateral con oclusión parcial | Cámara baja o lateral, autos que tapan a otros (etiquete `condicion=oclusion`) | F1 en `condicion:oclusion`; % indeterminados; falsos libres | Falsos libres ≤ 5 %; indeterminados ≤ 30 %. **Se prefiere «indeterminado» a un «libre» falso** |
| 3 | Varias cámaras sobre los mismos cajones | 2 cámaras con ángulos distintos, mapeadas sobre los mismos cajones (vista adicional) | Cajones que una cámara ve tapados y la otra resuelve; desacuerdos ocupado/libre | Indeterminados con 2 cámaras < indeterminados con 1 sola; ningún cajón marcado libre si una cámara lo ve ocupado |
| 4 | Varias cámaras independientes | 2+ cámaras en zonas distintas del mismo carril, un `detect.py` por cámara | Contadores del carril = suma real; cada proceso escribe solo sus cajones | Contadores correctos en 10 de 10 revisiones al azar |
| 5 | Cámara 360° o de varios lentes | Registrar **cada vista corregida (dewarp) como una cámara** (`docs/REQUISITOS-CAMARAS.md`, punto 7) | Igual que el escenario 1, por vista | Igual que el 1. Si la cámara solo entrega la imagen circular: **se declara no compatible** |
| 6 | Iluminación distinta y noche | Mismos cajones grabados de día, al atardecer (contraluz) y de noche | F1 por condición (`condicion:dia`, `noche`…) | Noche: F1 ≥ 0,80, o el sistema muestra «indeterminado» en vez de errar. Diferencia día-noche documentada |
| 7 | Baja resolución o video comprimido | El mismo video en flujo principal (1080p) y secundario (≤ 640×360) | F1 de cada uno; aviso de resolución baja del asistente | El asistente avisa por debajo de 1280×720. Se documenta la caída de F1 |
| 8 | Cortes de cámara y de red | Desenchufar la cámara 2 min y volver a conectarla; cortar el internet de la PC 2 min | Tiempo hasta «indeterminado»; tiempo de recuperación; que no aparezcan «libres» falsos | En la app, «indeterminado» en ≤ 2 min; vuelve a leer en ≤ 1 min después de reconectar; **0 cajones pasan a libre durante el corte** |
| 9 | Autos que entran, salen y se mueven | Grabar 10+ entradas y 10+ salidas; un auto que maniobra entre cajones | Tiempo entre el hecho real y el cambio en la app; cambios falsos al maniobrar | Ocupado visible en ≤ 20 s; libre visible en ≤ 30 s; ningún cambio de estado por un auto que solo pasa |
| 10 | Sin cámara: videos y fotos subidos | *Conectar cámara → Video de prueba* en la web, y `python analyze.py --source foto.jpg --auto-map` | Que funcione igual que con cámara, sin red | Mismos resultados que el escenario equivalente con cámara (± 0,05 de F1) |

**Cómo medir los tiempos (escenarios 8 y 9):**
- Una persona anota la hora real de cada hecho (entra, sale, se desenchufa).
- Otra lee la hora del cambio en la web, o en la consola del detector, que imprime la hora.
- La diferencia es la demora.

**Referencia:** con los valores actuales, el motor necesita del orden de 2 s quieto más 3 s de
confirmación para marcar «ocupado», unos 8 s para «libre», y escribe cada 3 s.

## 4. Rendimiento

- Por cada cámara, anote en la consola del detector los FPS y la latencia por cuadro. `evaluate.py`
  también da la latencia media, la mediana y el p95.
- **Objetivo propuesto:** la PC procesa todas sus cámaras con al menos 2 lecturas por cámara cada 3 s,
  sin que la latencia p95 supere 1 s.
- Para elegir el modelo:
  `python compare_models.py --dataset dataset --modelos yolo26n yolo26s yolo26m`

## 5. Criterio para decir «listo para usar con conductores»

Se cumplen los objetivos de los escenarios **1, 2, 8 y 9** en el estacionamiento real, con al menos
**200 fotogramas etiquetados** en validación y al menos **dos condiciones de luz**.

Si un escenario no se cumple, se documenta la limitación y se decide entre:
- otra ubicación de la cámara;
- otra cámara;
- un modelo más grande;
- o aceptar más «indeterminados».

## 6. Hoja de resultados (copiar una fila por prueba)

| Fecha | Escenario | Cámara / resolución | Modelo | Fotogramas val. | Precisión | Recall | F1 | Falsos libres | % indet. | % duplicados | Demora ocupado / libre | ¿Cumple? | Notas |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| | | | | | | | | | | | | | |

## 7. Lo que este plan no puede garantizar

- Que los resultados de un estacionamiento valgan para otro: hay que medir en cada lugar.
- Detección perfecta: el objetivo es que los errores sean **pocos, medidos y del tipo menos dañino**
  («indeterminado» en lugar de «libre» falso).
