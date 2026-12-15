# Especificaciones de pantallas — Fase 11

Fuente: Figma "Champions" (lectura del 2026-12-09) + correcciones de docs/UI_DESIGN.md. Si este documento y el Figma discrepan, manda este documento. Las cifras, fechas y nombres del torneo salen de la API; la portada tiene textos editoriales en `app/content/inicio.ts`. Textos de interfaz en español.

## Reglas comunes

- Escritorio 1440 de referencia; móvil 390 debe funcionar; tableta 834 intermedia (rejilla de 2 columnas se colapsa a 1 columna por debajo de ~900 px).
- Contenedor de contenido: ancho máx. 1440, márgenes laterales de 62 px en escritorio y 16 px en móvil.
- Cabecera de página pública (todas menos /directo): "eyebrow" pequeño en cian y mayúsculas, título grande Barlow Condensed Bold en mayúsculas, subtítulo en gris azulado. Pie: línea fina superior, a la izquierda "EL PUIG CHAMPIONS LEAGUE {año}", a la derecha "Institut Puig Castellar · Santa Coloma de Gramenet".
- Se elimina de todas las pantallas: enlace público a Administración, cronómetro, "Pista principal", registro de goleadores, contraseña demo, chip "SIMULACIÓN ELIMINATORIA" (solo es de maqueta).
- Escudo: imagen indicada por el equipo, imagen local por nombre o emblema generado con sus iniciales y el color de camiseta.
- Nombre de equipo: Barlow Condensed Bold, mayúsculas. Si el equipo aún no existe en un cruce, mostrar la etiqueta (homeLabel/awayLabel) en gris y sin escudo.
- Estados de partido: `scheduled` → "PRÓXIMAMENTE" (marcador "— : —"), `live` → "EN DIRECTO" en verde, `finished` → "FINALIZADO".
- Las horas son orientativas: mostrar solo la hora en los partidos no jugados ("09:20"), sin etiqueta adicional; en partidos finalizados no hace falta. En /jornadas, bajo el subtítulo, se añade la nota pequeña "Los horarios son orientativos y pueden variar."
- Datos obsoletos o sin conexión: se mantiene lo último recibido y se muestra una pequeña indicación "Sin conexión · reintentando" (no vaciar la pantalla).
- «Actualizar» es un botón de recarga de solo icono con nombre accesible, ayuda emergente y giro durante la carga. «Reintentar» conserva el texto. Las acciones de eliminación muestran una papelera; el texto se conserva salvo en las filas de Torneos. Los campos de fecha y hora usan el selector nativo con tema oscuro.

## /directo (TV) — prioridad 1

Layout `tv`, sin menú. Línea azul fina arriba (4 px, color primario). Cabecera: logo a la izquierda, fecha del torneo a la derecha ("18 DICIEMBRE 2026", gris azulado, mayúsculas), línea fina inferior. Pie: "INSTITUT PUIG CASTELLAR" a la izquierda y "FÚTBOL SALA · SANTA COLOMA DE GRAMENET" a la derecha, pequeño y gris.

Fondo: foto estática `public/brand/estadio.webp` con un degradado azul marino oscuro para que el marcador, las etiquetas y la clasificación conserven el contraste a distancia. Es decorativa y no usa vídeo, filtros ni desplazamiento fijo.

El modo viene del estado de la TV (`display`: mode full|split, panel standings|upcoming). Se obtiene con `GET /api/tournaments/:id/live`. El campo `showNextMatchPopup` sigue en la respuesta por compatibilidad, pero la interfaz ya no lo usa.

### Modo dividido (el del Figma)

Dos columnas separadas por una línea vertical fina.

**Izquierda (≈ 45 %) — partido en curso:**
1. Fila superior: a la izquierda "JORNADA {n}" (cian) y debajo "GRUPO {X}" (gris; sin "Pista principal"); a la derecha "EN DIRECTO" (verde). **Sin recuadro de reloj.**
2. Dos columnas centradas: escudo grande (≈ 105 px), nombre en Barlow Condensed ≈ 32 px y, debajo, los goles de ese equipo en Barlow Condensed Bold ≈ 150 px, blancos.
3. Los dos puntos en cian van entre las dos columnas, alineados verticalmente con los goles. Debajo de ambas columnas, centrada, la etiqueta "GOLES" en gris pequeño.
4. Franja inferior con fondo de tarjeta: cada número de faltas centrado bajo su columna de equipo y "FALTAS" en el centro (números en blanco grande, etiqueta gris).

**Derecha (≈ 55 %) — panel elegido:**
- Panel "clasificación": título "CLASIFICACIÓN" (Barlow, grande). Insignia "EN VIVO / PROVISIONAL" solo si hay partido en juego y se usa `provisional=true`. Pestañas de grupo (Grupo A, B, C, D) con la activa en azul primario; por defecto el grupo del partido en juego, y si no hay partido, rotar cada ~10 s o dejar el último elegido. Subtítulo "GRUPO A" + "PARTIDO ACTUAL" en cian si el grupo es el del directo. Tabla: `# · Equipo · PTS · PJ · GF · GC · DG` (en TV basta con estas; el escudo pequeño precede al nombre). Filas de equipos del partido en juego resaltadas (barra cian a la izquierda y fondo azul). Pie de panel: texto de clasificación calculado de los datos ("Acceso a semifinales: primero de grupo" solo si así lo dice la configuración `qualifiersPerGroup`) y "El resultado en juego ya está incluido." si es provisional.
- Panel "próximos": lista de todos los partidos pendientes, del siguiente al último (hora, grupo, equipos). La pantalla ocupa exactamente una ventana (la página no se desplaza) y el marcador permanece visible; solo se desplaza la lista, con rueda, gesto táctil o barra de desplazamiento, y no hay desplazamiento automático. La barra es fina, temática y siempre visible.

Al actualizarse la clasificación del mismo grupo, la tabla muestra los nuevos datos de inmediato y desplaza las filas que cambian de lugar. Los equipos que suben se resaltan brevemente en verde. Cargar la tabla, cambiar de grupo o recibir los mismos puestos no dispara el efecto. Con movimiento reducido, las filas cambian directamente de sitio y solo queda el realce.

### Modo completo

Solo la parte izquierda, centrada a todo el ancho, con marcador aún mayor. En pantallas de escritorio de poca altura se compactan las separaciones y los tamaños para que se sigan viendo goles y faltas aunque aparezcan los controles de administración.

### Sin partido en juego

Pantalla de espera: «PRÓXIMO PARTIDO», dos escudos grandes separados por «VS», nombres de los equipos, hora prevista cuando esté disponible y nombre del grupo o fase. Si aún no se conoce un equipo, se usa su etiqueta de cruce sin escudo. La tarjeta entra con un único desplazamiento breve, omitido con movimiento reducido. Si no hay ninguno programado, se conserva «A la espera del siguiente partido».

### Pantalla de TV y barra de administración

La barra de administración aparece al mover el ratón o al enfocar sus controles por teclado y solo si hay sesión. Ocupa una fila arriba a la derecha, fuera del marcador. Usa cuatro botones de solo icono con nombres accesibles y ayuda emergente: «Pantalla completa», «Pantalla dividida», «Clasificación» y «Próximos partidos». Las opciones activas van en azul y se marcan como pulsadas. Cambiar modo o panel llama a `PUT display`. El antiguo popup (`showNextMatchPopup`) ya no se muestra ni se configura desde la interfaz; el campo permanece en la API y se conserva al guardar. Los próximos partidos se ven en el panel «Próximos» del modo dividido.

## /clasificacion — prioridad 2

Layout público. Eyebrow "LA COMPETICIÓN", título "CLASIFICACIÓN", subtítulo generado (p. ej. "Los líderes avanzan a semifinales" a partir de `qualifiersPerGroup`; si hay partido en juego, añadir "· Grupo A actualizado con el partido en curso").

A la derecha del título: enlaces de grupo (Grupo A–D) que saltan a la tarjeta correspondiente. En móvil se alinean a la izquierda en una fila con desplazamiento horizontal. El enlace elegido queda activo con el azul primario de los botones seleccionados; la tarjeta recibe el foco y su borde se resalta brevemente en cian (`#47D7FF`), aunque ya esté a la vista. El salto deja margen para la cabecera y es suave salvo con movimiento reducido.

Insignia "EN DIRECTO · PROVISIONAL" (verde) cuando hay partido en juego. Leyenda a la derecha: "PJ jugados · PG ganados · PE empatados · PP perdidos · GF / GC goles · F faltas". (El Figma usa "GA"; usar GC, goles en contra.)

Cuadrícula 2×2 de tarjetas de grupo (1 columna en móvil). Cada tarjeta: título "GRUPO A" (Barlow) y, si es el del directo, insignia "EN DIRECTO". Tabla con columnas `# · Equipo · PJ · PG · PE · PP · GF · GC · F · DG · PTS`; PTS en cian y negrita. Fila de clasificado (posiciones ≤ `qualifiersPerGroup`) resaltada con barra cian a la izquierda y fondo azul; el resto con fondo de tarjeta. Por debajo de 640 px se muestran solo `# · Equipo · PJ · DG · PTS`, sin desplazamiento horizontal y con los nombres de equipo en un máximo de tres líneas.

Empates sin resolver en el corte de clasificación: icono/nota "Empate pendiente de desempate" visible solo para administración (en público no se muestra nada especial).

## /jornadas — prioridad 3

Eyebrow "EL CALENDARIO", título "JORNADAS", subtítulo "Fútbol sala · {fecha larga}" (sin "Pista principal"). Justo debajo del subtítulo, en texto pequeño y gris: "Los horarios son orientativos y pueden variar."

Fila de filtros: a la izquierda pestañas de fase ("Fase de grupos", "Semifinales", "Final"; con cuartos o tercer puesto si existen en el torneo) y a la derecha, solo en fase de grupos, pestañas "Jornada 1/2/3…" (según calendario). Cuando se apilan, ambas filas se alinean con el borde izquierdo del contenido. La activa en azul primario.

Fase de grupos: cuadrícula de 2 columnas de MatchCard horizontales con barra azul a la izquierda. Orden: por número de partido dentro de la jornada. Cada tarjeta: fila superior con escudo y nombre local a la izquierda, marcador centrado ("2 : 0" Barlow grande), nombre y escudo visitante a la derecha; fila inferior pequeña: "GRUPO A · 09:00" a la izquierda y estado a la derecha ("FINALIZADO", "EN DIRECTO" en verde, "PRÓXIMAMENTE"). Nombres largos se parten en dos líneas (no truncar). En móvil, ambos escudos se alinean en la parte superior de sus columnas aunque los nombres ocupen distintas alturas.

Semifinales: cabecera con fondo de estadio y título "A UN PASO DE LA GLORIA" (o equivalente en datos), tarjetas anchas con una por semifinal. Debajo, una línea de cruce por semifinal con la etiqueta de la regla ("SEMIFINAL 1 · 1.º GRUPO A vs. 1.º GRUPO B") tomada de `homeLabel/awayLabel`.

Final: fondo de estadio a toda la pantalla, título "FINAL" muy grande, "{fecha} · {hora} · PUIG CASTELLAR" en cian, dos escudos grandes a los lados, marcador central "— : —" con estado "PRÓXIMAMENTE", nombres en Barlow con la etiqueta debajo en gris ("GANADOR SEMIFINAL 1") **solo si el equipo aún no está decidido**. En la franja inferior, en lugar del lema del Figma, el título del torneo tal como se escribe al crearlo (p. ej. "El Puig Champions League IX"), en Barlow Condensed, mayúsculas. Es el campo nombre/título del torneo; si el modelo actual no distingue un título de edición del nombre interno, usar `name` y no crear columnas nuevas sin consultarlo. Si la final está jugada: mostrar campeón con trofeo y "CAMPEÓN".

Cuando aún no hay eliminatorias generadas: EmptyState "Las eliminatorias se publicarán cuando termine la fase de grupos".

## /grupos, /equipos y /jugadores — bloque 9

- Las tres pantallas usan la cabecera pública y la edición indicada por `current` en `GET /api/tournaments`. Tienen estados de carga, error con «Reintentar», ausencia de torneo publicado y lista vacía. Se conserva el orden de las respuestas públicas.
- **Cuadrículas:** una columna en móvil, dos desde 640 px y cuatro desde 1280 px. Las tarjetas se estiran a la altura de su fila y los pies se alinean abajo; en una columna cada tarjeta se ajusta a su contenido.
- **Grupos:** «La competición», título «Fase de grupos». El subtítulo usa el número de grupos, su tamaño cuando todos tienen el mismo y las plazas por grupo según los datos públicos. Cada tarjeta muestra el identificador del grupo en cian sobre una banda azul marino, seguido de una fila con escudo por equipo. El pie muestra el número de equipos y, cuando está disponible el calendario público, el número de partidos de fase de grupos de ese grupo. Se indica si el grupo está vacío.
- **Equipos:** «Los protagonistas», título «Equipos» y subtítulo con el recuento de la edición. «Cuadrícula» es la vista inicial; «Lista» muestra una tarjeta compacta por fila. Ambos botones llevan icono, nombre y estado pulsado, con fondo azul primario en la vista activa. Se recuerda la elección si `localStorage` está disponible. Las tarjetas usan un degradado azul marino suave y muestran escudo, nombre y, debajo, la camiseta junto al ciclo. La «Cuadrícula» muestra en una sola línea grupo y número de jugadores; la «Lista» los separa en dos filas, grupo arriba y jugadores abajo. Solo en «Lista» desde 1280 px se consultan las plantillas: sus nombres se muestran en la segunda fila tras el recuento, separados por «·», con puntos suspensivos si no caben y el texto completo accesible. Si falla una plantilla, se omiten sus nombres. Cada tarjeta enlaza a `/jugadores#equipo-<id>`.
- **Jugadores:** «Los protagonistas», título «Jugadores» y subtítulo «Plantillas oficiales · El capitán aparece en primer lugar.» Tarjeta con borde superior azul, escudo, nombre del equipo y, debajo, la camiseta junto al ciclo. El capitán va primero, con el nombre en negrita y la insignia «Capitán»; después se muestran los demás nombres de pila o pseudónimos, uno por fila y sin dorsales. El pie en cian muestra solo grupo y número de jugadores con iconos en una fila; en móvil puede ocupar varias líneas. Se indica si la plantilla está vacía. Las plantillas se cargan de forma independiente, con un máximo de cuatro peticiones simultáneas; los errores y reintentos se muestran dentro de su tarjeta.
- **Cabecera y datos compartidos por Equipos y Jugadores:** escudo alineado arriba, nombre en un máximo de dos líneas con puntos suspensivos y, debajo, una fila con el icono de camiseta y el ciclo a su derecha, alineada con el nombre. El nombre completo sigue disponible para tecnologías de asistencia y como ayuda emergente. El icono de camiseta identifica el color y, si no se reconoce, usa un contorno neutro; si no hay ciclo, se muestra solo la camiseta. El nombre accesible de esa fila incluye el color de camiseta y el ciclo. Las tres vistas comparten el mismo degradado azul marino. Los datos de grupo y jugadores muestran solo icono y valor: nombre del grupo sin el prefijo «Grupo» y número de jugadores. Cada icono tiene la ayuda nativa «Grupo» o «Jugadores» y el valor lleva una etiqueta para lectores de pantalla sin añadir paradas de tabulación. Si falta un dato, se omite.
- Un enlace a una plantilla desplaza y enfoca su tarjeta aunque tarde en aparecer. El salto deja margen para la cabecera fija y marca el borde brevemente en cian. Con movimiento reducido el salto es inmediato.

## Admin · Control en directo — prioridad 4

Layout `admin`: barra lateral izquierda (≈ 237 px): logo, etiqueta «ADMINISTRACIÓN» y enlaces con icono decorativo y texto: Torneos, Equipos, Grupos, Calendario, Eliminatorias y Control en directo. La sección activa se resalta en azul primario. Al pie: resumen del torneo cuando está disponible, botón "Volver al torneo ↗" (abre la web pública) y "Cerrar sesión". Cabecera superior: "PANEL DE ORGANIZACIÓN" (cian) y a la derecha indicador de guardado ("● Guardado" en verde; "Guardando…"/"Error al guardar" según estado).

Contenido:
1. Título «CONTROL EN DIRECTO» y cabecera compacta «Torneo: …» con estado y enlace a Torneos. Abre `defaultTournamentId` sin selector de torneo. Para una edición publicada, se mantienen «Actualizar», el subtítulo de guardado y «Ver pantalla pública» (abre `/directo` en otra pestaña).
2. Barra «PARTIDO ACTUAL»: muestra jornada, grupo y equipos. «Cambiar partido» abre «Seleccionar partido» con los equipos, la hora, el estado y la acción «Seleccionar» en cada fila. La fila en directo tiene acento verde, las finalizadas usan tonos atenuados y las programadas conservan el fondo normal. Al abrir el diálogo, la lista se desplaza de inmediato al partido en directo o al próximo programado y enfoca su botón; si no hay ninguno, el foco inicial queda en el título. «Cancelar» y Escape cierran el diálogo y devuelven el foco.
3. Dos tarjetas (local/visitante): escudo, nombre, etiqueta "LOCAL"/"VISITANTE" (cian). Marcador grande al centro con botones "−" (secundario) y "+" (primario, grande). Debajo, fila "FALTAS" con botones "−" y "+" más pequeños.
4. Barra de estado del partido: "EN DIRECTO" (verde) (**sin "12:34 · Primera parte"**, no hay cronómetro) y botones "Iniciar partido", "Finalizar" (primario), "Corregir / reiniciar" (peligro, rojo apagado, con confirmación). Habilitar solo las acciones válidas según el estado: iniciar solo si programado y no hay otro en juego; finalizar solo si en juego; reabrir si finalizado; "reiniciar" = deshacer inicio (`unstart`).
5. **Se elimina** "REGISTRO DE GOLES" (no hay goleadores).

Reglas: "−" en 0 no hace nada (sin error). Cada pulsación llama al endpoint de contadores; mientras responde se muestra estado "Guardando…"; si falla, se revierte y se avisa. Confirmación modal en "Finalizar" ("¿Finalizar el partido con el resultado 2 – 1?") y "Corregir / reiniciar". Tras finalizar un partido de eliminatoria, llamar a `knockout/advance` y mostrar si se han rellenado cruces.

Si la edición predeterminada es un borrador, se muestra un aviso y un enlace a su Calendario para publicarla. En ese estado solo se pueden consultar los partidos: no hay controles de marcador, de estado del partido ni de configuración de TV. Si el torneo devuelve un 404 definitivo, se vuelve a resolver el predeterminado una vez y se informa del cambio o de que no hay una edición disponible.

Selector de modo de TV: bloque adicional (no está en el Figma) con "Vista de TV: Completa / Dividida" y "Panel: Clasificación / Próximos". Se refresca desde el servidor cada 3 s mientras la pestaña está visible, sin pisar un guardado en curso. No incluye el aviso de siguiente partido: el campo `showNextMatchPopup` queda como resto sin uso en la interfaz y se conserva al guardar.

Aviso de desempate (previsto para el bloque 5b; ver la regla de UI_DESIGN.md): cuando un empate cruza el corte de clasificación y el grupo está completo, diálogo "Desempate manual" para elegir el equipo que queda primero entre los empatados.

## Admin · Equipos y plantillas

- `/admin/equipos`: abre el listado de la edición predeterminada de administración; «Cambiar» permite consultar otra edición, incluidos los borradores.
- `/admin/equipos/[tournamentId]`: listado por nombre con búsqueda solo por nombre. Rejilla de una columna en móvil, dos en tableta y tres o cuatro en escritorio. Cada tarjeta enlaza a la ficha mediante «Gestionar» y muestra escudo (`TeamBadge`), nombre y número de jugadores. Un icono de camiseta relleno con el color del equipo se alinea a la izquierda del ciclo y tiene su misma altura; el icono tiene un nombre accesible en español. Si falta uno de estos datos, solo se muestra el otro; si faltan ambos, no se muestra ninguno. No hay controles ni etiquetas de grupo.
- "Nuevo equipo" abre un diálogo con nombre, color de camiseta, ciclo y correo del capitán. "Plantilla inicial (opcional)" está plegada al abrirlo. Si se introduce una plantilla, se crea junto al equipo en una sola operación. Al crear, se abre su ficha.
- `/admin/equipos/[tournamentId]/[teamId]`: "Guardar datos" guarda solo los campos modificados; "Guardar plantilla" guarda la plantilla completa. Se puede guardar cada formulario sin perder los cambios sin guardar del otro. Al salir con cambios pendientes se pide confirmación.
- Plantilla: capitán opcional en la primera fila, seguido de los demás jugadores en su orden guardado; los nuevos se añaden al final. Solo se pide nombre de pila o pseudónimo. "Hacer capitán" intercambia la posición del jugador con la del capitán anterior, que pasa a ser jugador; si no había capitán, mueve al jugador al principio. "Quitar" no abre un diálogo: la retirada, incluido dejar la plantilla vacía, solo se aplica al pulsar "Guardar plantilla". Contador `n/12` incluyendo al capitán; errores junto a la fila para nombres de 1–60 caracteres y duplicados (ignorando mayúsculas y normalizando espacios).
- "Eliminar equipo" pide confirmación e indica que también se eliminará su plantilla. Si hay partidos asociados, el diálogo explica por qué no se puede borrar. Los diálogos se cierran con Escape o el fondo cuando no están guardando; cancelar un formulario modificado pide confirmación.
- El listado y la ficha cargan al entrar y se pueden recargar con "Actualizar". La ficha toma como datos guardados los devueltos tras guardar y el listado vuelve a consultar los recuentos al regresar. No se hace una lectura previa al guardado ni se sobrescribe un formulario modificado al actualizar. Los torneos finalizados siguen siendo editables.
- "Importar CSV", junto a "Nuevo equipo" incluso con el listado vacío, abre `/admin/equipos/[tournamentId]/importar`. El selector admite CSV de Google Forms en UTF-8, hasta 256 KiB y 100 equipos por lote. El archivo y el informe solo se mantienen en memoria de la página.
- Cada selección (aunque sea el mismo archivo) y cada cambio de "Solo el primer nombre" (desactivado por defecto) generan otra vista previa. Se muestran recuentos, listas separadas de errores y avisos, cambios de nombre «Antes → Después» y detalles por equipo plegados. "Actualizar" repite la vista previa; un fallo invalida su uso aunque siga visible el informe anterior.
- "Importar" solo se habilita con una vista previa del archivo y opción actuales, al menos un equipo y ningún error. El diálogo confirma el torneo y los recuentos de equipos y jugadores. Al terminar se limpia la selección, se muestran los recuentos importados y "Volver a equipos" recarga el listado. Una escritura a la vez, sin reintentos automáticos; si no se recibe la confirmación, se comprueba el listado antes de volver a intentarlo. Se pide confirmación al salir con un archivo sin aplicar. En móvil se apilan los bloques y los nombres largos se parten en varias líneas.

## Admin · Torneos

- `/admin/torneos`: una tarjeta por edición con nombre, estado, fecha, recuento de equipos y grupos, y edición y lugar si se han indicado. La rejilla tiene una, dos o tres columnas según el ancho. Las insignias distinguen «Activo», «Predeterminado» (selección automática) y «Actual en la web pública».
- La estrella marca o desmarca el torneo activo; «Volver a selección automática» también quita la selección explícita. Se confirma el cambio y se vuelve a consultar la lista cuando se guarda. Las acciones de estrella, engranaje y papelera tienen ayudas emergentes y nombres accesibles.
- La papelera abre el mismo diálogo que «Eliminar torneo» en la configuración: describe qué datos se perderán y pide escribir el nombre. Si falla, muestra el error en el diálogo; al eliminar desde la lista, esta se vuelve a consultar.

## Admin · Entrada y cambio de edición

- `/admin/login`: la foto decorativa del estadio queda bajo el mismo degradado oscuro que en TV, detrás de la tarjeta opaca de acceso. El formulario, el foco por teclado y los mensajes de acceso se mantienen.
- Equipos, Grupos, Calendario y Eliminatorias abren `defaultTournamentId` sin un selector intermedio. Si no hay ediciones, se ofrece ir a Torneos. Los enlaces con id conservan la edición indicada.
- «Torneo: … · Cambiar» abre la rejilla en un diálogo. Elegir otra tarjeta no modifica la estrella y respeta la confirmación de cambios sin guardar. Si el torneo devuelve un 404 definitivo, se consulta de nuevo el predeterminado una vez: una entrada automática puede abrir el nuevo predeterminado con un aviso; un enlace con id muestra el aviso y ofrece abrirlo.

## Admin · Grupos, sorteo y calendario (bloque 7)

- Las páginas de detalle de `/admin/grupos` y `/admin/calendario` enlazan entre sí para el mismo torneo.
- **Grupos:** tarjetas con los equipos y "Equipos sin grupo". "Crear grupo" y "Cambiar nombre" usan un diálogo; "Eliminar grupo" pide confirmación y explica que los equipos seguirán inscritos y quedarán sin grupo. Los grupos con partidos asociados no se pueden eliminar. Se destaca todo grupo con menos de dos equipos.
- **Asignación:** "Arrastra un equipo a otro grupo para cambiarlo." Con ratón, se puede arrastrar a otro grupo o a "Equipos sin grupo", sin confirmación; soltar en la zona de origen no escribe. Un equipo con partidos de grupo lleva un candado con el texto "Tiene partidos de grupo: no se puede mover". El destino válido se resalta y muestra un hueco de borde discontinuo con el nombre y la camiseta en la posición que corresponde al orden de la API (nombre, distinguiendo mayúsculas y tildes, y después id). Tras soltar, el hueco muestra "Guardando…" hasta recargar el reparto; si se rechaza el cambio, se quita el hueco y el equipo sigue en su sitio. Los equipos sin grupo impiden generar el calendario. En móvil se apilan las tarjetas; se aplaza el arrastre táctil.
- **Sorteo:** "Vista previa del sorteo" y "Volver a sortear" no guardan; "Aplicar sorteo" guarda el reparto mostrado bajo el aviso "Se sustituirán todas las asignaciones actuales." Se destacan los grupos con menos de dos equipos. La vista previa se bloquea si no hay grupos o equipos, o si ya hay partidos de grupo.
- **Horario base:** fecha del torneo, hora de inicio, duración de partido y pausa entre partidos. "Guardar horario base" guarda solo los cambios; no recalcula por sí solo los partidos existentes. Si falta fecha, inicio o duración, aún se pueden generar los partidos, pero salen como "Sin hora". Guardar o descartar los cambios pendientes antes de generar o recalcular. Con partidos programados, tras guardar se consulta al servidor una vista previa y, si hay horas que cambian, se abre automáticamente el diálogo "Recalcular horas"; si no cambia ninguna, la página avisa "Las horas de los partidos ya están actualizadas." El botón "Recalcular horas", con el icono de refresco, permanece disponible en las acciones de la fase de grupos mientras haya partidos programados; se desactiva con cambios sin guardar o sin fecha, inicio y duración, y muestra "Calculando…" durante la vista previa. El diálogo usa solo los recuentos del servidor: indica cuántos partidos programados cambian de hora, conserva equipos, orden y resultados, avisa de que se perderán los cambios manuales de hora y de que los partidos en directo o finalizados conservan la suya, y añade cuántos se quedarán "Sin hora" si falta alguna duración. "Ahora no" no escribe nada; "Recalcular horas" aplica el cambio. Si no hay partidos: "Todavía no hay partidos que recalcular."; si falta el horario: "Completa la fecha, la hora de inicio y la duración de partido antes de recalcular las horas."
- **Calendario:** `Jornada N`, número global de partido, grupo, equipos con escudo y nombre en mayúsculas solo mediante CSS (sin icono de camiseta; el nombre completo se conserva en el texto), hora y estado. Las filas de eliminatorias aplican la misma regla; las etiquetas provisionales y «Por determinar» conservan su estilo. Se lee el calendario completo para comprobar bloqueos. Se muestran los partidos de grupo y, si existe, el cuadro de eliminatorias por rondas con sus equipos o etiquetas provisionales. Horas consecutivas y orientativas en `Europe/Madrid`, con fecha si el partido cae en otro día. Vacío: "Todavía no se ha generado el calendario."
- **Generar / regenerar:** exige grupos, todos los equipos asignados, al menos dos por grupo, ningún partido de grupo en directo o finalizado y ningún partido de eliminatoria. Se muestran los motivos cuando la acción está bloqueada. Para regenerar se confirma: "Se sustituirán todos los partidos de grupo y se perderán los cambios manuales de hora, orden y equipos. Las horas se recalcularán con el horario base guardado." Si hay eliminatorias, la pantalla informa del bloqueo sin ofrecer borrarlas.
- **Eliminar calendario de grupos:** "Se eliminarán los partidos de grupo. Los grupos, sus equipos y las eliminatorias se conservarán." Bloqueado si algún partido de grupo está en directo o finalizado.
- **Editar hora:** solo partidos programados. Se puede cambiar la fecha y hora de un partido o quitarle la hora; el resto no cambia. Si la hora local se repite al cambiar al horario de invierno, se usa la primera ocurrencia; si no existe al cambiar al de verano, se muestra un error. Se guarda como instante UTC.
- **Publicar torneo:** disponible en borrador cuando hay calendario de grupos y todos esos partidos tienen hora. La confirmación indica: "Toda la edición pasará a ser pública y no se inicia ningún partido." Para ediciones visibles: "Los cambios guardados se verán en la web pública."
- Ambas pantallas cargan al entrar, al pulsar "Actualizar" y tras un guardado confirmado. Una escritura a la vez, sin reintentos automáticos de escritura. En caso de error se conservan los datos de la última carga correcta, se muestra un mensaje en español y se puede actualizar manualmente. Se pide confirmación al abandonar formularios o vistas previas sin guardar.

## Inicio

- En las dos versiones de la navegación pública, cada enlace conserva el texto y lleva un icono decorativo delante. La navegación expandida marca la sección con un borde inferior del naranja corporativo. El menú plegado marca la sección con un borde izquierdo del mismo color. No hay fondo relleno en el enlace activo y «En directo» mantiene su color verde.
- Cabecera de ancho completo con foto del estadio, degradado en toda la superficie más oscuro en la zona del texto y fundido inferior hacia el fondo de la página. La altura crece con el ancho en escritorio y admite títulos de más de dos líneas. Incluye la insignia «FP · FORMACIÓN PROFESIONAL» y el título en Barlow con acento naranja. Los textos editoriales viven en `app/content/inicio.ts`; se priorizan el nombre, la edición, la fecha y el lugar publicados. Si no se ha indicado una etiqueta de edición, no se muestra.
- El marco de vídeo se alinea con el borde derecho del contenedor de navegación y cifras. Sus controles de reproducción y sonido son de solo icono y accesibles por teclado. Pulsar sobre el vídeo alterna reproducir y pausar con un indicador breve. La reproducción inicial tiene sonido solo si hubo interacción previa y el navegador la permite; en caso contrario se intenta en silencio. En móvil se omite y, con movimiento reducido, solo se muestra el cartel si está disponible.
- «Ver jornadas →» y «En directo» se apilan a todo el ancho en móvil. Si hay un partido en directo, la tarjeta bajo los botones muestra el marcador, los escudos y el grupo/jornada o la fase, y enlaza al directo. Si falla la conexión conserva el último marcador y deja de animar la indicación de directo.
- Debajo se muestran grupos, equipos y jugadores; el campeón solo aparece cuando se conoce. Las cifras se animan una vez al aparecer, con el valor final disponible para lectores de pantalla y sin animación con movimiento reducido.
