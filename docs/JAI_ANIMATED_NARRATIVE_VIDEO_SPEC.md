# J.A.I. — formato objetivo de vídeo narrativo animado

Estado: especificación de producto para la rama de desarrollo. No declara capacidades terminadas ni sustituye las pruebas de producción.

## Objetivo de producto

J.A.I. debe poder transformar un tema o una idea en un vídeo vertical narrativo terminado, con escenas visualmente construidas y animadas. Los resultados de referencia son dos formatos complementarios: (a) el vídeo educativo del chef en cartoon 2D y (b) el vídeo de receta con objetos, alimentos y personajes estilizados en 3D. Ambos deben sentirse como piezas animadas completas: escenas visualmente construidas, objetos que interactúan, acciones que explican la narración, texto integrado en edición, voz y un cierre que invita a responder o recordar la idea.

No se trata de una presentación de diapositivas, una secuencia de imágenes con zoom ni un montaje de subtítulos sobre material genérico. Cada escena debe representar y hacer avanzar una parte concreta de la historia.

## Familias visuales admitidas

La dirección visual selecciona el lenguaje adecuado al tema y lo mantiene consistente durante todo el vídeo:

1. **Ilustración 2D / cartoon**: personajes por capas, expresiones, gestos, utilería y fondos reutilizables. Debe poder reproducir el ejemplo del chef.
2. **Animación 3D estilizada**: personajes, alimentos y objetos tridimensionales con materiales suaves, proporciones caricaturizadas, iluminación cálida/cinemática, fondos escenográficos reutilizables y cámara con continuidad. Debe poder reproducir el ejemplo de receta/coco. Las escenas pueden alternar planos de producto, demostraciones de manos/objetos y reacciones de personajes sin perder la identidad del mundo visual.
3. **Visual realista / documental**: clips o imágenes realistas con montaje, rótulos y gráficos explicativos; no debe presentarse como generación de personas realistas si solo se utilizaron recursos de archivo.
4. **Motion graphics explicativos**: diagramas, tarjetas, comparaciones, indicadores y texto animado cuando el concepto lo requiera.

El usuario puede indicar un estilo. Si no lo hace, J.A.I. debe elegirlo según el tema y explicar brevemente la elección. No mezclar estilos incompatibles entre escenas salvo que exista una razón narrativa.

## Segunda referencia: receta animada 3D estilizada

El segundo vídeo de referencia (aprox. 75 segundos, vertical) establece un perfil visual propio, distinto del chef 2D pero compatible con el mismo producto:

- **Apariencia**: animación 3D caricaturizada de alimentos, utensilios y personajes; superficies suaves y redondeadas, iluminación cálida de estudio, fondos oscuros con una cocina/mesa reconocible, colores saturados y rótulos de alto contraste.
- **Narrativa observada**: gancho/pregunta sobre el coco; presentación y apertura del ingrediente; preparación paso a paso; transformación de ingredientes mediante hervido, corte, licuado/colado y mezcla; preparación y horneado; explicación del resultado/beneficio; cierre y llamada a compartir/seguir.
- **Composición**: alterna primeros planos de ingredientes y utensilios, escenas de proceso, comparaciones visuales, reacciones de personajes y planos finales del producto. Mantiene una paleta y un escenario reconocibles mientras cambia el objeto principal.
- **Movimiento que debe existir**: abrir/partir, hervir con burbujas y vapor, retirar/cortar en cubos, verter, licuar, colar, añadir ingredientes, mezclar/amasar, formar porciones, introducir al horno, mostrar temporizador, retirar/separar y presentar el resultado. El movimiento debe verse en los fotogramas, no quedar solo descrito en el guion.
- **Edición**: narración continua, subtítulos grandes por fragmentos, palabras clave resaltadas, rótulos breves para cantidades/temperatura/tiempo y efectos sonoros opcionales. Los subtítulos y rótulos se componen después de generar las escenas para conservar legibilidad.
- **Continuidad**: ingredientes, recipientes y utensilios conservan forma, escala, color y estado entre tomas. Las transformaciones deben ser causales: el objeto que entra en una acción debe corresponder con el que sale de ella.
- **Nota de inspección**: el archivo aportado contiene avisos superpuestos de la plataforma indicando que algunos segmentos no se pudieron cargar. Se ignoran como pidió el usuario; no se consideran parte del estilo ni del vídeo que J.A.I. debe imitar.

El archivo de referencia permite describir el resultado visual y la secuencia, pero no demuestra qué modelos o herramientas se usaron ni que cada píxel se haya generado con IA. Para J.A.I., el requisito de producto será que los activos visuales, la voz y los elementos sonoros declarados como generados sean realmente generados, y que no se etiqueten recursos de archivo o simples composiciones como generación íntegra por IA.

## Gramática narrativa obligatoria

Para una pieza corta de explicación, el director debe construir una progresión equivalente a:

1. Gancho visual y pregunta o promesa clara.
2. Presentación del personaje, objeto o problema.
3. Desarrollo por pasos: cada escena comunica una sola idea principal.
4. Demostración visual: el sujeto hace algo y el resultado se ve.
5. Comparación, ejemplo o consecuencia cuando ayude a entender.
6. Interacción, pregunta, quiz o recapitulación.
7. Respuesta y cierre que complete la promesa inicial.

La estructura se adapta al tema; no se fuerza un chef, una pregunta o una comparación cuando no corresponden.

## Contrato de escena

Cada escena/toma debe especificar, como mínimo:

- Identificador, orden, inicio, fin y duración.
- Objetivo narrativo y una idea principal.
- Segmento exacto de narración asociado.
- Sujeto principal, estado inicial, acción observable y estado final.
- Entorno, utilería y elementos secundarios necesarios.
- Identificadores persistentes de personaje, entorno y objetos reutilizados.
- Capas independientes cuando haya animación 2D; jerarquía de partes/rig cuando aplique.
- Acción y transformaciones temporizadas; movimiento de cámara separado del movimiento del sujeto.
- Texto en pantalla/subtítulo como capa de edición, no incrustado en la imagen generada.
- Transición y continuidad con la toma anterior y posterior.
- Evidencia/estado de verificación del recurso visual y del render.

Una toma no está lista si solo tiene una descripción bonita: debe tener recursos decodificables y acciones representables por el motor elegido.

## Continuidad visual

- Un personaje conserva identidad, silueta, vestuario, proporciones, paleta y rasgos entre tomas.
- Los objetos reutilizados conservan forma, escala relativa y apariencia.
- El entorno conserva su distribución y elementos reconocibles, salvo cambios motivados por la historia.
- Los rigs y jerarquías de partes no cambian accidentalmente entre tomas.
- La dirección debe reutilizar recursos aprobados en vez de regenerar todo en cada escena.
- Si la continuidad no puede garantizarse, J.A.I. debe advertirlo y no fingir que el personaje es consistente.

## Movimiento que explica

El movimiento debe cambiar algo relevante: señalar, cortar, mezclar, levantar, girar, abrir, comparar, revelar, reaccionar o mostrar una consecuencia. Se permiten movimientos secundarios (parpadeo, respiración, fuego, vapor, partículas funcionales), pero no sustituyen la acción principal.

Para 2D, las partes articuladas deben moverse con jerarquía coherente. Para 3D o clips, el motor debe preservar continuidad temporal y evitar saltos de estado. Un paneo o zoom por sí solo no cuenta como animación narrativa.

## Audio, texto y montaje

- La narración debe entenderse sin depender de la imagen.
- La duración real del audio es la referencia para la línea de tiempo final.
- Las escenas deben cubrir la narración completa, sin huecos ni solapamientos accidentales.
- Los subtítulos deben derivarse del audio/guion y declarar si sus tiempos son estimados o alineados con precisión.
- Música y efectos son opcionales, subordinados a la voz y con mezcla inteligible.
- Rótulos, tarjetas, comparaciones, flechas y respuestas se componen en el editor; no se confía texto importante al generador de imágenes.
- El montaje debe tener ritmo: cambios visuales motivados por la narración, no cortes aleatorios.

## Salida objetivo

- Formato principal: vertical 9:16, 720×1280 como mínimo de contrato actual; calidad superior si el entorno lo permite.
- MP4 H.264/AAC cuando el entorno de exportación lo soporte. Si solo se produce WebM u otro formato, mostrarlo sin etiquetarlo como MP4.
- Audio, imagen y subtítulos presentes cuando fueron solicitados.
- Duración y resolución verificadas con inspección del archivo exportado.
- El archivo final debe poder reproducirse, descargarse y recuperarse después de una interrupción cuando la recuperación remota esté habilitada.
- La interfaz debe mostrar estados reales por etapa y conservar los recursos válidos si una etapa posterior falla.

## Flujo de la página

1. Entrada: tema/idea, audiencia, duración aproximada y estilo opcional.
2. Guion: objetivo, gancho, secuencia narrativa y afirmaciones que necesitan respaldo.
3. Dirección: storyboard con escenas, personajes, acciones y continuidad.
4. Recursos: generar o seleccionar fondos, personajes, objetos y capas; validar que los archivos se decodifican.
5. Animación: asignar movimientos temporizados a personajes, objetos, cámara y elementos gráficos.
6. Narración: producir voz y obtener duración real.
7. Montaje: alinear escenas, voz, subtítulos, música, efectos y transiciones.
8. Inspección: revisar fotogramas reales y coherencia entre narración y visuales; corregir fallos.
9. Render: exportar y verificar el archivo final.
10. Recuperación: guardar checkpoints y medios; reanudar sin repetir etapas válidas.

La interfaz puede ocultar complejidad técnica, pero debe permitir revisar y corregir guion, storyboard, personaje, escenas y resultado antes de publicar.

## Criterios de aceptación para el vídeo de referencia del chef

La prueba de referencia será un vídeo vertical de 30–60 segundos sobre una explicación sencilla de cocina, con:

- Un chef ilustrado identificable que aparezca en varias tomas sin cambiar de identidad.
- Una cocina reutilizada y al menos tres objetos/ingredientes distinguibles.
- Al menos tres acciones visibles que expliquen la narración; no solo movimiento de cámara.
- Una comparación o demostración visual.
- Narración completa y subtítulos legibles alineados con la duración real.
- Una pregunta/quiz o recapitulación y su respuesta/cierre.
- Montaje continuo, sin imágenes vacías, placeholders, fotogramas 1×1 ni recursos rotos.
- MP4 real con vídeo y audio, duración/resolución comprobadas y reproducción completa.
- Recuperación del proyecto/archivo con bytes o hash coincidentes después de una interrupción de prueba.

La aceptación requiere inspeccionar el vídeo renderizado, no solo aprobar contratos, mocks, storyboard o respuestas de proveedores.

## Límites y honestidad de capacidad

- No afirmar que un vídeo fue generado por IA si contiene material de archivo o solo edición de recursos.
- No afirmar sincronización palabra por palabra sin alineación real.
- No marcar QA como aprobado con inspección simulada.
- No declarar producción autónoma cuando depende de que la pestaña del usuario permanezca abierta.
- No prometer generación ilimitada ni disponibilidad gratuita ilimitada de proveedores.
- Si una capacidad no está implementada o probada, mostrarla como pendiente.

## Relación con la arquitectura existente

La rama ya contiene una orquestación de siete etapas (plan, director, visuals, inspection, narration, timeline, render), contrato de escenas, dirección de tomas, validación de continuidad/rig 2D, motor de movimiento y renderizador para imágenes/secuencias/clips. Esos módulos son cimientos, no prueba suficiente de que el producto cumpla todos los criterios anteriores.

El cierre del formato requiere conectar y validar el recorrido de extremo a extremo en la página, especialmente generación de recursos utilizables, animación real de personajes/objetos, sincronización de audio, render final inspeccionado y recuperación remota del MP4.
