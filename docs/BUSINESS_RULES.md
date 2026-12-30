# BUSINESS_RULES.md — Reglas del torneo

> Las reglas marcadas **(configurable)** se guardan por torneo (ver `DATABASE.md`). Los valores por defecto están confirmados por el propietario.

## 1. Visibilidad de torneos

- `draft`: solo visible en administración.
- `in_progress` y `finished`: visibles en la web pública.
- **Torneo predeterminado de administración:** la edición marcada como activa, incluso en borrador. Sin selección explícita, se usa la última creada (`created_at` descendente y, a igualdad, `id` descendente), o ninguna si la lista está vacía.
- **Torneo actual de la web pública:** el predeterminado de administración si está `in_progress` o `finished`. Si es un borrador, se usa la edición `in_progress` de fecha de torneo más reciente; si no hay ninguna, la `finished` más reciente. En ambos grupos se ordenan las fechas nulas al final y se desempata por `id` descendente. Si no hay ediciones visibles, no hay torneo actual.
- Marcar una edición como activa no la publica. Crear otra edición no reemplaza la selección explícita. Si se borra la activa o se vuelve al modo automático, se vuelve a calcular la edición predeterminada.
- **Selección por visitante en la web pública:** cada visitante puede consultar cualquier edición publicada (`in_progress` o `finished`) sin cambiar el torneo actual ni la selección de administración. Precedencia: `?torneo=<id>` en la URL, después la selección guardada en el navegador (`localStorage`, clave `public-tournament-id`) y por último `current`. Un `?torneo=` mal formado se ignora y se aplica la selección guardada. Un id bien formado que no está en la lista publicada (borrador, borrado o inexistente) cae a `current`, no a la selección guardada. Una selección guardada ausente o no publicada también cae a `current`. Si no hay `current` válido ni selección válida, no hay torneo.
- **No fijar el torneo actual:** si el visitante elige la edición que coincide con `current`, no se fija: se borra la selección guardada, se quita `?torneo=` de la URL y el visitante vuelve a seguir el torneo actual. Solo las selecciones distintas de `current` se guardan y se ponen en la URL (`?torneo=<id>`).
- La selección por visitante es solo del navegador: la API pública no cambia, no se hace polling de la selección y `/directo` (TV) sigue siempre `current`, ignorando `?torneo=` y `localStorage`.
- Un torneo `finished` no se juega más, pero **sigue siendo editable** para corregir datos.
- El estado es manual: ningún resultado lo cambia solo. Publicar un borrador lo pasa a `in_progress`; cerrar el torneo lo pasa a `finished` y exige que la final esté `finished` y que no quede ningún partido pendiente; reabrir un torneo `finished` lo devuelve a `in_progress`. No hay transiciones automáticas.

## 2. Puntuación (configurable)

Victoria 3, empate 1, derrota 0.

## 3. Clasificación de grupo

Columnas: PJ, PG, PE, PP, GF, GC, DG (GF − GC), PTS y faltas. Solo cuentan partidos `finished`; en modo provisional se añade el partido `live` con su marcador actual.

Criterios de ordenación **(configurable)**, por defecto y por este orden:

1. Puntos.
2. Enfrentamiento directo: puntos obtenidos en los partidos disputados solo entre los equipos empatados.
3. Diferencia de goles.
4. Goles a favor.
5. Fair play: menos faltas totales.
6. Decisión manual del administrador (`teams.tiebreak_override`).

Cada criterio se aplica solo a los equipos que siguen empatados tras el anterior. Si tras todos persiste el empate sin decisión manual, la clasificación lo marca como **empate sin resolver** y el administrador debe decidirlo. No hay recursividad: el enfrentamiento directo se calcula una sola vez sobre el grupo de equipos empatados.

Precisiones de implementación:

- El criterio `manual` ordena por `teams.tiebreak_override` ascendente: gana el valor numérico más bajo. Los equipos sin valor (`null`) quedan detrás de los que lo tienen y los valores iguales siguen empatados.
- Un grupo que sigue empatado tras aplicar todos los criterios solo se marca como **empate sin resolver** si al menos uno de sus equipos ha jugado un partido contado; al inicio del torneo, sin partidos, no se marca.
- Dentro de un grupo sin resolver, el orden de presentación es estable por `team_id` ascendente.
- **Entrada de `tiebreakers` (create/update):** `manual` debe ser el **último** criterio. La lista no puede estar vacía, tener repetidos ni criterios desconocidos. La lista por defecto ya termina en `manual`. Las listas antiguas guardadas sin `manual` siguen siendo legibles para mostrar la clasificación, pero no aceptan decisiones manuales (`manual_tiebreak_not_configured`) hasta que se edite la configuración.
- **Flujo de decisión manual:** solo se decide un empate sin resolver de un grupo **completo**. El administrador elige el ganador y se le asigna el siguiente valor de la secuencia (1, 2, 3…). En empates de tres o más equipos la elección se repite entre los que siguen empatados.
- El aviso de decisión manual solo aparece cuando el empate cruza el corte de clasificación; la API permite decidir cualquier empate sin resolver de un grupo completo. Cada grupo tiene un botón para borrar sus decisiones.
- Las decisiones obsoletas no se limpian automáticamente: un `tiebreak_override` que ya no hace falta es inerte mientras el criterio `manual` no se alcance, y solo desaparece con el borrado explícito del grupo.

## 4. Partidos

- Estados: `scheduled` → `live` → `finished`. Solo un partido `live` por torneo. Iniciar exige que el partido esté `scheduled`, que tenga ambos equipos y que no haya otro `live`.
- `reopen` devuelve un partido `finished` a `live` conservando el marcador. `unstart` devuelve un partido `live` a `scheduled`, resetea los cuatro contadores y borra `started_at` y `finished_at`.
- Goles y faltas: contadores por equipo, no negativos, sin jugador ni minuto. Un decremento sobre un contador ya en 0 es un no-op correcto: el partido no cambia y la revisión no sube.
- No hay cronómetro. La duración configurada solo sirve para estimar el horario.
- Un partido `finished` puede reabrirse o corregirse desde administración.
- **Eliminatorias:** no se puede finalizar con empate, tampoco en el partido por el tercer puesto. Si hay empate, se resuelve a penaltis y se anota el resultado final como marcador normal no empatado.

## 5. Fases del torneo

- Fase de grupos: todos contra todos dentro de cada grupo.
- Clasifican `qualifiers_per_group` equipos por grupo **(configurable, por defecto 1)**, según la clasificación **definitiva** (solo partidos `finished`). La clasificación provisional no decide cruces.
- El cuadro exige **exactamente 4 clasificados** si la primera ronda es `semifinal` y **exactamente 8** si es `quarterfinal`. Cualquier otro total responde `qualifier_count_mismatch`. La primera ronda y el partido por el tercer puesto son configurables (por defecto semifinal y sin tercer puesto).
- **Generación:** solo con todos los grupos completos (si algún partido de grupo no está `finished`, `groups_incomplete`). Un empate sin resolver que **cruza el corte** de clasificación bloquea con `unresolved_tie`; un empate íntegramente dentro o fuera del corte no bloquea. Dentro del corte, el orden de los equipos empatados es por `team_id` ascendente, y el administrador puede cambiarlo con una decisión manual de empate o reasignar los cruces a mano. Generar también se rechaza si ya hay algún partido de eliminatoria iniciado (`matches_started`).
- **Orden de cabezas de serie:** por posición y después por grupo. Ejemplos:
  - 4 grupos × 2 clasificados: A1, B1, C1, D1, A2, B2, C2, D2. Cruces por clasificación: QF1 A1-D2, QF2 B1-C2, QF3 C1-B2, QF4 D1-A2; semifinales: SF1 A1-B2, SF2 B1-A2.
  - 2 grupos × 2 clasificados: A1, B1, A2, B2. Semifinales: SF1 A1-B2, SF2 B1-A2.
- **Forma del cuadro:** cuartos → semifinales → (tercer puesto opcional) → final. Con 8 equipos hay 4 cuartos, 2 semifinales, tercer puesto opcional y final; con 4 hay 2 semifinales, tercer puesto opcional y final.
- **Cruces:** modos implementados: `classification` (rellena la primera ronda con el orden anterior, 1-N, 2-(N-1)…) y `manual` (el administrador elige los equipos de cada partido). El sorteo aleatorio con vista previa **no está implementado todavía**. Los cruces se pueden corregir mientras los partidos implicados estén `scheduled`; un partido de primera ronda ya iniciado bloquea con `matches_started`, y un partido dependiente iniciado bloquea con `dependent_match_started`.
- **Avance:** es una acción explícita del administrador. Rellena las rondas siguientes a partir de los ganadores (y perdedores, para el tercer puesto) de los partidos `finished`. Es idempotente: si no hay nada que rellenar responde `filledCount: 0` sin subir la revisión. **No hay cascada automática:** reabrir o corregir un partido de una ronda anterior no toca los partidos dependientes; un avance posterior repara los que sigan `scheduled`, pero si el dependiente ya está `live` o `finished` responde `dependent_match_started` y hay que reabrirlo o deshacer su inicio primero.
- **Empates:** un partido de eliminatoria no puede finalizarse empatado, tampoco el tercer puesto. Los penaltis se anotan como marcador normal no empatado.
- **Campeón y subcampeón:** el servidor no los calcula ni los guarda; `champion_name` y `runner_up_name` son campos manuales que solo se usan en ediciones sin final. La interfaz muestra como campeón al ganador de la final finalizada y como subcampeón a su perdedor; nunca usa esos campos para formar el podio cuando hay final.
- **Podio derivado (ADR-027):** el podio se calcula solo a partir de los partidos y la clasificación de grupo cargada, sin leer `tournaments.status` ni `tournament.tiebreakers` y sin pantalla de decisión manual. Se muestra cuando la final está `finished`, con ambos equipos y marcador no empatado (los penaltis se anotan como marcador normal no empatado), y se pueden derivar el 3.º y el 4.º. El ganador de la final es 1.º y su perdedor 2.º. Si la final se reabre, el podio desaparece hasta que vuelva a estar `finished`.
- **3.º y 4.º:** si existe exactamente un partido por el tercer puesto, debe estar `finished`, con ambos equipos y marcador no empatado; su ganador es 3.º y su perdedor 4.º. Si existe pero no es válido o está incompleto, no se muestra el podio (no se recurre a los perdedores de semifinales). Si no existe partido por el tercer puesto, debe haber exactamente dos semifinales `finished`, con ambos equipos y marcador no empatado; sus perdedores son los candidatos a 3.º y 4.º y se ordenan por esta cadena fija: (1) mayor diferencia de goles en su semifinal (goles a favor − goles en contra; perder 1-2 vale −1 y supera a perder 0-3, −3); (2) más puntos en la fase de grupos; (3) mayor diferencia de goles en la fase de grupos; (4) más goles a favor en la fase de grupos; (5) menos faltas en la fase de grupos; (6) mejor (menor) posición en el grupo; (7) menor `team_id` como desempate determinista final.
- **Sin podio:** si no hay final, hay varias finales o varios partidos por el tercer puesto, la final o las semifinales necesarias no están completas o son inconsistentes, falta el partido por el tercer puesto exigido, o los partidos o la clasificación no están cargados, no se calcula nada ni se muestra marcador de posición. Los campos manuales de campeón y subcampeón no sustituyen a la final.
- **Pantalla de campeón de la TV (ADR-029):** el campeón se deriva solo de la única final (`stage = 'final'`, `finished`, ambos equipos y marcador no empatado), con independencia de `tournaments.status` y de los campos manuales `champion_name`/`runner_up_name`, igual que el podio de ADR-027. Si la final se reabre, la pantalla se oculta hasta que vuelva a estar finalizada. El operador decide cuándo mostrarla con el modo `champion` del estado de la TV; no es automático y el servidor no comprueba que exista un campeón al guardar el modo. La pantalla muestra solo al campeón (trofeo, «CAMPEÓN», escudo y nombre), sin subcampeón, marcador ni 3.º y 4.º: esos datos siguen en `/clasificacion`. Un partido en directo siempre tiene prioridad sobre la pantalla de campeón; sin directo y sin campeón derivable, la TV cae a la espera o al próximo partido, nunca a una pantalla en blanco.
- **Regenerar** sustituye el cuadro completo si ningún partido de eliminatoria ha empezado; los cruces vuelven a las etiquetas provisionales.
- **Borrar** el cuadro solo se permite si ningún partido de eliminatoria está `live` o `finished`; borra únicamente los partidos de eliminatoria.
- **Configuración bloqueada:** con un cuadro existente no se pueden cambiar de forma efectiva `knockout_start`, `third_place_match` ni `qualifiers_per_group`; responde `knockout_matches_exist` y no escribe nada. Enviar el mismo valor está permitido. Para cambiarlos hay que borrar el cuadro.

## 6. Asignación de equipos a grupos

- Manual (tras el sorteo presencial): asignar, quitar y mover equipos.
- Aleatoria: reparte los equipos de forma equilibrada (tamaños de grupo que difieren como máximo en 1), con vista previa y repetible hasta confirmar. Usa un generador aleatorio criptográfico y barajado Fisher–Yates.

## 7. Calendario de fase de grupos

- Para cada grupo, método de rotación (round-robin): con n equipos, n−1 jornadas (n par). Con n impar, un equipo descansa cada jornada.
- **Orden global:** dentro de cada jornada se entrelazan los grupos (A1, B1, C1, D1, A2, B2, C2, D2…), de modo que todos los grupos avancen a la vez.
- **Horas estimadas:** a partir de `start_time`, sumando la duración de cada partido (`duration_group_min`) más `break_between_min`. El resultado es una estimación editable; los retrasos reales no recalculan el resto automáticamente.
- Guardar el horario base del torneo (fecha, hora de inicio, duraciones y pausa) no cambia los partidos ya generados. Para aplicar ese horario a un calendario existente hay que usar **Recalcular horas** o regenerar el calendario.
- **Recalcular horas** es una acción explícita que reescribe solo `scheduled_at` de los partidos `scheduled`, con la misma lógica de estimación que la generación: las horas de grupo se recalculan desde el horario base y las eliminatorias se encadenan desde la última hora efectiva de grupo usando la duración de cada fase. Conserva las horas de los partidos `live` y `finished`, sobrescribe las ediciones manuales de hora de los `scheduled` y no cambia el estado del torneo ni ningún otro dato del partido.
- Si falta la fecha, la hora de inicio o la duración de la fase de grupos, la operación se rechaza sin tocar nada. Si falta la duración de una fase, esa hora y las siguientes quedan sin hora.
- Caso límite aceptado: si un partido ya iniciado tiene una hora retrasada, el ancla de las eliminatorias se calcula desde el máximo de las horas efectivas y puede dejar a un partido `scheduled` con una hora anterior a la de ese partido ya iniciado. Recalcular no reordena ni mueve los partidos iniciados.
- El administrador puede editar a mano horas, orden y equipos mientras el partido esté `scheduled` (la corrección de un retraso del día se hace con la operación de desplazamiento), y la corrección de un partido `live` o `finished` se hace con las herramientas de partido en directo de la fase 9.

## 8. Duplicar un torneo como plantilla

- El administrador puede crear una edición nueva a partir de otra existente, sea cual sea su estado (`draft`, `in_progress` o `finished`). La nueva edición siempre nace en borrador (`draft`).
- Solo se copia la configuración: hora de inicio, lugar, puntuación (victoria, empate y derrota), criterios de desempate en su orden almacenado (incluidas listas antiguas sin `manual`), clasificados por grupo, partido por el tercer puesto, primera ronda de eliminatorias, duraciones de todas las fases y pausa entre partidos. También se copian los nombres y el `sort_order` de los grupos (incluidos los huecos), siempre como grupos vacíos con ids nuevos y sin equipos asignados.
- No se copia nunca nada de la edición anterior: ni equipos, ni jugadores, ni partidos, ni resultados, ni calendario generado, ni decisiones manuales de desempate, ni campeón o subcampeón, ni carátula, ni URL de noticia, ni estado de la pantalla de TV. El nombre y la fecha se indican al duplicar; el resto de campos de edición (etiqueta de edición, notas, carátula, noticia y campeón/subcampeón) queda vacío, con `completeness` y pantalla de TV por defecto y revisión 0.
- La duplicación nunca lee ni modifica la selección explícita de torneo activo (`tournament_settings`). Como la nueva edición es un borrador, no aparece en la web pública ni cambia el torneo actual público; sí aparece en la lista de administración.
- La fecha es opcional (`YYYY-MM-DD` real o nula). El `year` de la nueva edición se deriva de esa fecha cuando se indica y es nulo si no hay fecha; este es el único lugar de la aplicación que deriva el año a partir de la fecha.
- La operación es atómica: si falla la inserción de la nueva edición o de alguno de sus grupos, no queda ningún dato parcial. La edición original y todos sus datos hijos no se modifican.

## 9. Escudos de equipo (ADR-030, ADR-031)

- **Almacenamiento:** los escudos que sube el administrador se guardan en SQLite, en la tabla `team_crests` (migración `0003`), como BLOB WebP. Cada equipo tiene un único escudo propio vigente; no se comparte entre ediciones y duplicar un torneo no copia escudos. No existe carpeta estática de escudos ni respaldo por nombre (ADR-031): todos los escudos propios viven en SQLite y los equipos sin escudo subido muestran las iniciales.
- **Ámbito:** un escudo pertenece a un equipo de un torneo concreto. El torneo y el equipo deben existir y pertenecer el uno al otro; un equipo de otro torneo responde como inexistente (`404 not_found`). Se puede subir, cambiar o quitar un escudo en cualquier estado del torneo, también en borradores y ediciones finalizadas.
- **Subida y procesado:** se acepta una imagen PNG, JPEG o WebP de hasta 2 MiB y 4096 px por lado. El tipo real se comprueba por los bytes mágicos y debe coincidir con el `Content-Type` declarado (`image/png`, `image/jpeg` o `image/webp`); SVG, GIF y otros formatos se rechazan con `415 unsupported_image_type`. Se rechazan las imágenes animadas y las que no se pueden decodificar (`400 invalid_image`). La entrada demasiado grande o sin longitud conocida responde `413 image_too_large`. El servidor aplica la rotación EXIF, ajusta sin ampliar dentro de 768 × 768, recodifica a WebP calidad 85 sin metadatos y calcula una huella de 16 caracteres hexadecimales (primeros 16 del SHA-256 del WebP almacenado). El cliente valida antes de enviar solo para dar aviso temprano; el servidor siempre valida. Si falta el procesador de imagen, solo esta operación responde `503 crest_processing_unavailable`.
- **URL y caché:** el escudo subido se sirve en `/api/tournaments/<tournamentId>/crests/<teamId>-<hash>.webp`, con la huella en el nombre. La URL solo responde mientras esa huella sea la vigente; sustituir o quitar el escudo invalida la anterior. La ruta pública sirve también escudos de borradores y ediciones finalizadas, con caché inmutable y `ETag` (soporte de `304`). El nombre de archivo debe cumplir `^([1-9]\d*)-([0-9a-f]{16})\.webp$`.
- **`badgePath` y respaldo:** la administración no permite escribir `badgePath` por los endpoints normales de equipo. Al subir o cambiar un escudo, `teams.badge_path` pasa a la URL inmutable; al quitarlo, si era una URL subida pasa a `NULL`. Un valor heredado `/escudos/<slug>.webp` no se modifica al quitar un escudo subido. Al mostrar un equipo, la interfaz usa solo `badgePath` si no está vacío; si falta, no hay imagen. Tanto si falta como si la URL falla (por ejemplo, un valor heredado `/escudos/<slug>.webp`), muestra las iniciales con el color de camiseta. No existe búsqueda de archivos en `public/escudos` ni respaldo por nombre (ADR-031). Las pantallas públicas y de TV leen `badgePath` sin reglas propias.
- **Revisión:** una subida o sustitución real guarda el escudo, actualiza `badge_path` y sube `tournaments.revision` una vez en la misma transacción. Una resubida idéntica (misma huella y misma URL vigente) es un no-op y no sube la revisión. Quitar un escudo subido borra la fila y sube la revisión una vez; quitar sin escudo subido es un no-op y no sube la revisión.
