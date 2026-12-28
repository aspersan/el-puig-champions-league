# UI_DESIGN.md — Diseño de interfaz

> **Estado:** borrador del arquitecto basado en el Figma "Champions" (fileKey `SgPlLeyXRRr6Bnc30eN0ky`). Pendiente de aprobación del propietario.
> El Figma es la referencia visual. Este documento fija lo que se implementa, las **correcciones** respecto al Figma y las **pantallas que faltan**. Si hay conflicto, manda este documento.

## 1. Principios

1. Tres contextos: TV (lectura a distancia, sin interacción), escritorio y móvil (público), y administración (escritorio/tablet, uso rápido durante el torneo).
2. Tema oscuro único. Sin librería de componentes: Tailwind 4 y componentes propios.
3. Tipografía grande y contraste alto en TV y marcadores.
4. La administración no se enlaza desde la web pública; se accede escribiendo `/admin`.
5. Todo estado vacío tiene mensaje (sin torneo, sin equipos, sin partidos, sin clasificación).

## 2. Tokens

| Token | Valor | Uso |
|---|---|---|
| `--color-bg` | `#030B24` | fondo de página |
| `--color-surface` | `#091B40` | fondo secundario / barra lateral |
| `--color-card` | `#0C2855` | tarjetas |
| `--color-primary` | `#1768FF` | botones principales, activo en menú lateral de administración |
| `--color-accent` | `#47D7FF` | etiquetas, números, detalles |
| `--color-institute-accent` | `#FB8200` | naranja corporativo del instituto: reservado, salvo la pantalla de campeón de la TV (ADR-029); borde activo del menú público, línea del título de Inicio e indicadores de selección de torneo |
| `--color-success` | `#61F0B0` | "En directo", guardado |
| `--color-danger` | rojo apagado (botón "Eliminar") | acciones destructivas |

- Títulos y marcadores: **Barlow Condensed Bold**, mayúsculas. Texto: **Inter**.
- Tarjetas de partido: borde izquierdo azul de 4 px, radio pequeño.
- Los valores de espaciado y radio se ajustan al implementar comparando con el Figma; no se definen más tokens de los necesarios.

## 3. Componentes

Cabecera pública con menú · tarjeta de partido (escudo, nombre, marcador, grupo, hora, estado) · tabla de clasificación · tarjeta de grupo · tarjeta de equipo/plantilla · pestañas de fase y jornada · botón primario/secundario/peligro · campo de formulario · barra lateral de administración · indicador "Guardado" · estado vacío · selector de color de camiseta (lista cerrada de 14).

### Iconos

- Usa `AppIcon` y los nombres tipados de `app/utils/app-icons.ts` para iconos de interfaz. Son trazos SVG de Lucide (ISC, con MIT para los derivados de Feather), incluidos localmente, sin dependencia. Se dibujan con `currentColor` y miden `1em` por defecto; `size` acepta un número en píxeles o una longitud CSS. Son decorativos salvo cuando se les asigna `label`. El escudo generado de `TeamBadge` y la camiseta rellena de `ShirtIcon` son emblemas específicos del equipo.
- Los botones de solo icono tienen un nombre accesible en español, un `title` con la acción y un área de interacción de al menos 44 × 44 px. Usa `RefreshButton` para «Actualizar»: se deshabilita y gira durante la carga, sin giro con movimiento reducido. «Reintentar» conserva su texto. Las acciones de eliminación llevan papelera y tema de peligro, con borde, fondo y foco en rojo.
- Los botones habilitados tienen sombra, realce bajo el puntero y estado presionado. En administración, las acciones de texto como guardar, cancelar, crear, importar y publicar conservan su etiqueta y tienen un icono decorativo a la izquierda; los contadores de goles y faltas mantienen solo «+» y «−» y llevan más elevación. El foco es visible y se omiten los desplazamientos y transiciones con movimiento reducido. Los campos nativos de fecha y hora declaran `color-scheme: dark` para los iconos y selectores del navegador.
- El naranja corporativo está reservado, salvo la pantalla de campeón de la TV (ADR-029). Se usa para los bordes, la estrella activa y las insignias «Activo» y «En vista» sobre fondo oscuro. Si se usa como relleno detrás de texto, el texto debe ser oscuro. El foco general conserva el anillo cian y el foco de peligro, el rojo.

## 4. Pantallas públicas

| Ruta | Contenido |
|---|---|
| `/` | Portada de ancho completo: nombre, edición, fecha y lugar, cifras de grupos, equipos, jugadores y campeón cuando exista, selector «Torneo» cuando hay más de una edición publicada, botones «Ver jornadas» y «En directo» y tarjeta de marcador si hay un partido en juego. |
| `/equipos` | Cuadrícula o lista con escudo, nombre de hasta dos líneas y, debajo del nombre, una fila con la camiseta y el ciclo a su derecha (solo la camiseta si no hay ciclo). «Cuadrícula» muestra una sola línea con grupo y número de jugadores; «Lista» los separa en dos filas, grupo y jugadores, y en pantallas anchas añade los nombres de la plantilla tras el recuento. La vista seleccionada usa el azul primario. Las tarjetas llevan a su plantilla en `/jugadores`. Sobre la rejilla, un campo «Buscar por equipo, grupo o ciclo» filtra en el cliente por nombre, ciclo y grupo sin distinguir mayúsculas ni tildes. |
| `/jugadores` | Tarjetas con la misma cabecera y el mismo degradado azul marino que Equipos, capitán primero, nombres de pila o pseudónimos y pie fijo abajo con solo grupo y número de jugadores. El borde de la tarjeta de destino se resalta brevemente en cian. Un campo «Buscar por equipo, grupo, ciclo o jugador» filtra en el cliente, incluidos los nombres de las plantillas ya cargadas. |
| `/grupos` | Fase de grupos: cuadrícula con identificador en cian, equipos con escudo y recuentos de equipos y partidos de grupo publicados. |
| `/jornadas` | Pestañas Fase de grupos / Semifinales / Final (y Cuartos / Tercer puesto si existen) y por jornada. |
| `/clasificacion` | Podio (ADR-027) encima de la leyenda y las tablas solo cuando se puede derivar de los partidos; si no, no se muestra nada. Tabla por grupo, sin enlaces de salto a los grupos: todas las tarjetas están visibles y se llega a ellas desplazándose por la página. El escudo y el nombre de cada equipo enlazan a su ficha en `/jugadores#equipo-<id>` (con `?torneo=` si procede). |
| `/directo` | Pantalla de TV: partido en directo con marcador y faltas; modo completo, dividido o de campeón y panel lateral (clasificación con todos los grupos apilados, el del partido actual primero, o próximos partidos); en modo campeón, pantalla de celebración con trofeo, «CAMPEÓN», escudo y nombre (ADR-029); polling cada 3 s mediante `revision`. No muestra ni usa el selector de torneo público ni `?torneo=`. |
| `/historico` | Ediciones anteriores (fase 12, si hay tiempo). |

**Fondo de TV y acceso de administración:** `public/brand/estadio.webp` es una imagen decorativa estática con un degradado azul marino oscuro por encima. El contenido conserva el contraste AA y el formulario de acceso mantiene su fondo opaco. La imagen no cambia las dimensiones de la página.

**Pantalla de TV sin partido en directo:** el modo dividido y el panel de clasificación solo existen mientras hay un partido en juego. Sin partido se muestra el próximo partido programado con los escudos grandes, «VS», la hora y el grupo o fase a partir de los datos publicados. Si no queda ningún partido programado, se mantiene el mensaje de espera.

**Movimiento en TV:** el próximo partido tiene una entrada breve sin ocultar el contenido. Cada tabla de grupo se anima por separado: si se reordena la clasificación de un grupo, solo sus filas se desplazan hasta su nueva posición y se resaltan en verde las de ese grupo que suben. No hay animación de filas en la primera carga, al recibir de nuevo el mismo orden ni al cambiar la clasificación de otro grupo, y los bloques de grupo no se animan cuando cambian de posición. Con movimiento reducido se omiten los desplazamientos y solo se conserva el breve realce.

**Modos de la pantalla de TV:** el estado se guarda en el servidor, por torneo, y lo comparten todas las pestañas de TV y el panel de administración; el selector de administración se refresca cada 3 s mientras la pestaña está visible. `mode` es `full` (marcador a pantalla completa), `split` (marcador a la izquierda y panel derecho) o `champion` (pantalla de campeón, ver más abajo). En `split`, `panel` elige clasificación (`standings`) o próximos partidos (`upcoming`). El panel de clasificación apila todas las tablas de grupo: si el partido en juego es de grupo, su tabla va primero con «Partido actual»; si es de eliminatoria, se muestran todas en orden normal sin esa etiqueta ni insignia provisional, manteniendo el resaltado de los equipos en juego. Por debajo de 900 px la lista crece con su contenido y la página desplaza todas las tablas en orden; desde 900 px la cabecera y el pie con las notas quedan fijos y solo se desplaza verticalmente la lista de tablas. El panel no tiene pestañas ni elementos interactivos. `showNextMatchPopup` sigue en el esquema y en la API como resto documentado: la interfaz ya no lo muestra ni lo configura, y lo conserva sin cambios al guardar el resto del estado.

**Pantalla de campeón de la TV (ADR-029):** el modo `champion` lo elige el operador y el servidor solo valida el esquema, sin comprobar que exista un campeón. El campeón se deriva solo de la única final (`stage = 'final'`, `finished`, ambos equipos y marcador no empatado), con independencia del estado del torneo y de los campos manuales; reabrir la final oculta la pantalla y finalizarla de nuevo la recupera mientras el modo siga en `champion`. Un partido en directo siempre tiene prioridad: con modo `champion` y un partido `live`, la TV se ve como `full`; sin directo, con modo `champion` y campeón derivable se muestra la pantalla de campeón, y sin campeón derivable se cae a la espera o al próximo partido, nunca a una pantalla en blanco. La pantalla muestra solo trofeo, «CAMPEÓN», escudo y nombre, sin subcampeón, marcador ni 3.º y 4.º (esos datos siguen en `/clasificacion`). Usa los tokens oscuros; el naranja corporativo (`--color-institute-accent`) está permitido solo en esta pantalla por decisión explícita del propietario (ADR-029) y sigue reservado en el resto. La celebración es solo CSS (confeti lento, rayos de luz giratorios, resplandor pulsante y entrada suave) y se aplica solo con `prefers-reduced-motion: no-preference`; con movimiento reducido la pantalla queda estática, sin animaciones. No tiene elementos interactivos ni enfocables, los adornos son decorativos y desde 900 px la pantalla no desplaza la página.

**Barra de administración en la TV:** aparece al mover el ratón o al llevar el foco por teclado y solo si hay sesión de administración. Está agrupada arriba a la derecha, en su propio espacio sin tapar el marcador. Los botones, solo de icono, tienen nombre accesible y ayuda emergente; el modo y el panel seleccionados usan el azul primario. El botón «Mostrar el campeón» (icono de trofeo) solo aparece si hay un campeón derivable o el modo ya es `champion`; en modo `champion` los botones de panel no se resaltan. La pantalla hace polling cada 3 s con `?since=<revision>`, conserva los últimos datos si falla una petición y reintenta según el protocolo de `ARCHITECTURE.md` §3.

**Navegación pública:** los enlaces llevan iconos decorativos delante del texto en escritorio y en el menú plegado. Desde 1280 px se muestran en una fila con un borde inferior del naranja corporativo (reservado, salvo la pantalla de campeón de la TV, ADR-029) en la sección activa. Por debajo, la hamburguesa reemplaza esos enlaces y la sección activa lleva un borde izquierdo del mismo color. En ambos casos la sección activa no tiene relleno y «En directo» conserva el verde. Administración y TV tienen layouts independientes; administración usa su barra lateral y TV no tiene menú. En móvil, las tarjetas de partido pasan a una columna.

**Escudos:** `TeamBadge` respeta el escudo indicado en los datos. Si falta, busca `public/escudos/<slug>.webp`: nombre en minúsculas, sin tildes, con cada secuencia fuera de `a-z0-9` convertida en un guion y sin guiones en los extremos. Cuando no hay imagen se muestra un emblema con iniciales, color de camiseta y contraste suficiente. Las imágenes conservan su proporción dentro de un cuadro. Para comprobar los archivos de un torneo publicado en una instancia local: `node --import tsx scripts/check-team-crests.ts --tournament <id>`.

**Portada:** la foto `public/brand/estadio.webp` cubre una cabecera que crece con el ancho en escritorio y se funde con el fondo. Un degradado suave cubre toda la cabecera, con más sombra en la zona del texto y menos en el resto del estadio. El vídeo decorativo `public/brand/portada-lateral.mp4` se distribuye fuera de Git; se recomienda vertical, de 6 a 10 s y hasta 1,5 MB. En escritorio y tableta, su marco se alinea al borde derecho del contenedor. Tiene botones de reproducción y sonido de solo icono; pulsar el vídeo también alterna reproducir y pausar e indica el cambio brevemente. Arranca silenciado, salvo si el documento ya recibió interacción y el navegador permite reproducir con sonido. En móvil no se solicita; con movimiento reducido se usa solo el cartel opcional `public/brand/portada-lateral.jpg`. Si no hay medios laterales se oculta el marco.

**Selector de torneo público:** en la portada, la fila de acciones empieza con un selector nativo con la etiqueta visible «Torneo», a la izquierda de «Ver jornadas» desde 640 px y apilado a todo el ancho sobre los dos botones por debajo de 640 px. Solo ofrece las ediciones publicadas (`in_progress` y `finished`) y se oculta por completo cuando hay una o ninguna. Los enlaces públicos de la portada y de la navegación llevan `?torneo=<id>` solo cuando el visitante sigue una edición distinta de la actual; al elegir la actual se limpia la preferencia y la URL. `/directo` no muestra ni usa el selector, no lleva `?torneo=` y sigue siempre el torneo actual. La elección es por visitante y vive en el navegador; la decisión de estado de TV en el servidor (ADR-020) no se aplica a esta selección pública.

**Podio de /clasificacion (ADR-027):** una sección «Podio» directamente bajo la cabecera y sobre la insignia, la leyenda y las tablas. Solo aparece cuando la final está finalizada con ambos equipos y marcador no empatado y el 3.º y el 4.º se pueden derivar; no depende del estado del torneo, así que reabrir la final lo oculta hasta finalizarla de nuevo. Lista ordenada en el DOM de 1.º a 4.º, con la posición visible fuera del enlace y el escudo decorativo y el nombre del equipo dentro de un único enlace público a `/jugadores#equipo-<id>` (con `?torneo=` si procede). Jerarquía de tamaño: 1.º como tarjeta principal con escudo y tipografía mayores, 2.º después y 3.º y 4.º compactos e iguales; una columna a 390 px y rejilla de dos columnas desde 900 px, sin trucos de `order`. Nombres largos partidos en varias líneas, objetivos táctiles de al menos 44 px, anillo de foco visible y solo tokens existentes; el naranja corporativo `--color-institute-accent` está reservado, salvo la pantalla de campeón de la TV (ADR-029), y no se usa aquí. Con partido por el tercer puesto, el 3.º y el 4.º salen de él; si no existe, son los perdedores de semifinales y se añade una nota atenuada. Si el podio no es calculable no se muestra nada ni hay marcador de posición. Los partidos se cargan con `useRevisionMatches` (sin endpoint nuevo) y su fallo solo añade «Sin conexión · reintentando» sin ocultar ni romper las tablas de grupo.

**Enlaces de equipo (ADR-026):** en las pantallas públicas, pulsar el escudo o el nombre de un equipo abre su ficha en `/jugadores#equipo-<id>`; si el visitante sigue una edición distinta de la actual, el enlace conserva `?torneo=<id>` (ADR-025). Se reutiliza el salto existente de `/jugadores` (desplaza, enfoca y resalta la tarjeta) y no se añade ningún parámetro `?equipo=`; el desplazamiento hasta la tarjeta lo gestiona la propia página cuando ya existe, y el router no intenta desplazarse para ese hash. El nombre accesible es el nombre del equipo, el escudo es decorativo, el nombre se realza al pasar el puntero (color o subrayado) y el foco usa el anillo cian global con esquinas redondeadas y desplazamiento. `TeamLink` recibe un `to` opcional: sin él representa un `span` con las mismas clases y disposición, de modo que el valor por defecto nunca es un enlace; con él representa un `NuxtLink`. `MatchCard`, `StandingsTable` y `TournamentFinal` aceptan un `teamLink` opcional (por defecto ausente, sin enlaces) y solo envuelven escudo y nombre cuando el equipo existe y el constructor devuelve ruta; las etiquetas provisionales (`homeLabel`/`awayLabel`, «Por determinar») siguen en gris y nunca enlazan. En `StandingsTable` la nota accesible de clasificado queda fuera del enlace. La tarjeta de directo de la portada usa enlace estirado: la tarjeta es relativa, el enlace a `/directo` cubre toda la tarjeta con `after:absolute after:inset-0` y nombre accesible «Ver marcador en directo», y cada bloque de equipo es un `TeamLink` independiente por encima del área (`relative z-10`), con foco visible en ambos y orden de tabulación lógico. En administración, el destino es `/admin/equipos/<tournamentId>/<teamId>` (con identificadores codificados mediante `adminTeamPath`), implementado en las filas de partido de Calendario (grupos y eliminatorias) y en las tarjetas del cuadro de Eliminatorias, también en ediciones finalizadas; las etiquetas provisionales nunca enlazan y los controles de la fila («Editar hora») quedan fuera del enlace. Quedan sin enlaces de equipo, por defecto, la pantalla de TV y `app/components/tv/*`, el control en directo (`app/pages/admin/directo.vue` y `AdminTeamCounters`), la pantalla de arrastre de equipos entre grupos y `AdminGroupCard`, los diálogos (`AdminDrawPreview`, `AdminTiebreakDialog`), los selectores de cruces (`AdminKnockoutPairings`) y `ui-kit`.

**Iconos del sitio:** `public/favicon.ico` (icono de varias resoluciones) es el icono de la pestaña del navegador y `public/apple-touch-icon.png` (180 × 180) el de la pantalla de inicio de iOS. `nuxt.config.ts` los declara en `app.head.link` y añade el color de tema `#030B24` (token `--color-bg`) en `theme-color`. No hay `favicon.svg`. Los archivos se publican en la raíz del sitio y se copian a `.output/public` en la compilación. `public/icon-192.png` (192 × 192) y `public/icon-512.png` (512 × 512) se distribuyen para una futura aplicación instalable, pero todavía no se enlazan desde la cabecera.

## 5. Pantallas de administración

Barra lateral: Torneos · Equipos · Grupos · Calendario · Eliminatorias · Control en directo. Cada enlace lleva un icono decorativo delante del texto. Pie: nombre del torneo, "Volver al torneo", "Cerrar sesión".

Del Figma (se implementan): login, lista de equipos, crear/editar equipo (datos, color de camiseta, correo del capitán y plantilla), grupos (tarjetas con equipos, crear, editar equipos, eliminar), control en directo.

**Selección de torneo (P2):** Equipos, Grupos, Calendario y Eliminatorias abren directamente el torneo predeterminado de administración, aunque sea un borrador. «Torneo: … · Cambiar» abre un diálogo con tarjetas para consultar otra edición sin cambiar el torneo activo. Los enlaces a una edición concreta siguen funcionando.

**Equipos y plantillas (bloque 6):** Los escudos son de solo lectura (escudo existente o iniciales); la subida de archivos queda para otro bloque. En el listado, el color se muestra con un icono de camiseta junto al ciclo, y un campo «Buscar por equipo o ciclo» filtra en el cliente por nombre y ciclo sin distinguir mayúsculas, tildes ni espacios sobrantes (la lista de administración no incluye los nombres de grupo). Cada tarjeta del listado termina con un icono de engranaje (`settings`) del mismo tamaño y color de texto atenuado que el icono de jugadores, en lugar del texto «Gestionar» y la flecha; al pasar el puntero por la tarjeta o al enfocarla por teclado, el engranaje cambia al mismo azul vivo del borde resaltado (`accent`). El enlace de toda la tarjeta conserva el nombre accesible y la ayuda emergente «Gestionar equipo <nombre>», el área de interacción de al menos 44 × 44 px y el anillo de foco visible.

La plantilla inicial es opcional, está plegada al abrir el alta y se guarda con el equipo. En la ficha se guarda por separado de los datos del equipo. El capitán es opcional y va primero; "Hacer capitán" conserva al capitán anterior como jugador. Las acciones de cada fila son botones de solo icono (estrella para «Hacer capitán», papelera para «Quitar») con nombre accesible y ayuda emergente. El límite es de 12 jugadores contando al capitán. Quitar jugadores no pide confirmación y solo se aplica al guardar la plantilla; eliminar el equipo sí pide confirmación.

**Pantallas que faltan en el Figma y se añaden:**

1. Rejilla de tarjetas de torneos, con degradados por estado, insignias, fecha y recuentos. Solo en Torneos se puede marcar o desmarcar una edición con la estrella, duplicar con el icono de copiar, volver a selección automática, configurar con el engranaje y eliminar con la papelera. Las cuatro acciones de la tarjeta son de solo icono, con nombre accesible, ayuda emergente, área de al menos 44 × 44 px y foco visible; la de duplicar abre el diálogo «Duplicar torneo». La lista y la configuración comparten el diálogo de confirmación escribiendo el nombre.
2. Configuración del torneo (puntos, criterios de desempate, clasificados por grupo, inicio de eliminatorias, tercer puesto, duraciones, pausa, hora de inicio).
3. Sorteo de grupos (manual y aleatorio con vista previa).
4. Calendario: generar, regenerar, recalcular las horas de los partidos programados, borrar y editar la fecha/hora de un partido de grupo programado. La edición de orden y equipos queda fuera del bloque 7. En las filas de partido (grupos y eliminatorias), el escudo y el nombre de cada equipo real abren su ficha en `/admin/equipos/<torneo>/<equipo>`, también en ediciones finalizadas; las etiquetas provisionales no enlazan y «Editar hora» queda fuera del enlace.
5. Cruces de eliminatorias (manual y por clasificación; el sorteo aleatorio con vista previa queda pendiente).
6. Resolución manual de empate (ver §6).
7. Estados vacíos y mensajes de error de todas las anteriores.

**Alcance del bloque 7 para el 18 de diciembre:** administrar grupos, asignar equipos por arrastre con un hueco en la posición de destino, sortear con vista previa y gestionar el calendario de grupos. La edición se prepara en borrador y se publica desde Calendario con todos los partidos de grupo con hora. Las jornadas son consecutivas en `Europe/Madrid`. Desde Calendario se pueden configurar fecha, hora de inicio, duración de partido y pausa, y corregir una hora individual. Quedan fuera del bloque el reordenamiento, los desplazamientos en bloque, la edición de equipos o etiquetas de un partido, la página pública `/grupos`, las etiquetas de descanso, un calendario privado en un torneo ya visible y el arrastre táctil.

**Pantalla de eliminatorias.** El cuadro se muestra por rondas (cuartos, semifinales, tercer puesto y final) y cada partido reutiliza la tarjeta de partido. El escudo y el nombre de cada equipo real de la tarjeta abren su ficha en `/admin/equipos/<torneo>/<equipo>`, también en ediciones finalizadas; las etiquetas provisionales no enlazan. Los selectores de cruces y los diálogos de sorteo y desempate quedan sin enlaces de equipo. La pantalla se adapta a estos estados:

- **Sin cuadro:** mensaje y botón "Generar cuadro". Si los grupos no están completos, hay un empate que cruza el corte o el número de clasificados no es 4 (semifinal) u 8 (cuartos), se explica el motivo y no se envía la petición.
- **Cuadro sin equipos:** las primeras rondas muestran las etiquetas ("1.º Grupo A", "2.º Grupo B"); se ofrecen "Cruces por clasificación" y "Cruces manuales". El editor manual elige un equipo clasificado para cada lado de cada partido de la primera ronda; no permite repetir equipo ni poner el mismo equipo en local y visitante.
- **Cuadro con equipos:** se muestran los equipos y las etiquetas de las rondas pendientes ("Ganador SF1", "Perdedor SF1"). Los cruces se pueden corregir mientras los partidos de la primera ronda sigan `scheduled`.
- **En curso:** los marcadores se actualizan con `revision`. La pantalla llama a `POST .../knockout/advance` después de finalizar o reabrir un partido de eliminatoria; un `409 round_incomplete` significa "todavía no hay nada que rellenar" y se trata como no-op, no como error. Cualquier otro `409` se muestra como aviso.
- **Terminada:** la final finalizada resalta al campeón; el subcampeón es su perdedor. `champion_name`/`runner_up_name` solo se usan cuando la edición no tiene final.

Acciones y avisos:

- **Generar** sustituye el cuadro completo si no hay partidos de eliminatoria iniciados; pedir confirmación si ya existe un cuadro.
- **Borrar** el cuadro exige confirmación explícita y solo está disponible si ningún partido de eliminatoria está `live` o `finished`.
- **Configuración bloqueada:** con un cuadro existente no se puede cambiar el inicio de eliminatorias, el tercer puesto ni los clasificados por grupo; la pantalla de configuración lo explica y remite a borrar el cuadro.
- **Reabrir un partido anterior no propaga el cambio:** los partidos dependientes conservan sus equipos hasta el siguiente avance; si ya estaban `live`/`finished`, hay que reabrirlos o deshacer su inicio antes de avanzar.
- **Empates:** finalizar una eliminatoria empatada está bloqueado, también el tercer puesto; se explica que los penaltis se anotan como marcador normal.
- **Empate sin resolver que cruza el corte:** se avisa y se enlaza con la decisión manual de empate; un empate íntegramente dentro o fuera del corte no bloquea.

## 6. Reglas de interfaz

- **Empate sin resolver:** el diálogo de decisión manual solo aparece cuando el grupo ha terminado y el empate cruza el corte de clasificación. Antes, o si el empate no cruza el corte, la tabla muestra un aviso discreto sin diálogo. En empates de tres o más equipos la elección se repite entre los que siguen empatados. Cada grupo tiene un botón "Borrar decisiones".
- **Eliminatorias:** el botón de finalizar se bloquea con empate, también en el partido por el tercer puesto, y explica que los penaltis se anotan como marcador normal.
- **Control en directo:** botones grandes de +1/−1 para goles y faltas (el decremento no baja de 0), iniciar, finalizar, reabrir y deshacer el inicio. Solo un partido en directo; iniciar exige ambos equipos. Reabrir conserva el marcador y deshacer el inicio lo resetea. Los escudos y nombres de equipo no son enlaces. El bloque «Vista de TV» incluye el botón «Campeón» (icono de trofeo, nombre accesible «Mostrar el campeón»), visible solo si hay un campeón derivable o el modo ya es `champion`; en modo `champion` los botones de panel no se resaltan. Sobre el contenido aparece el aviso descartable «El campeón ya está decidido.» con «Mostrar el campeón en la TV» y «Ahora no» solo si hay campeón derivable, no hay partido en directo, el modo no es `champion` y la edición no es de solo lectura; «Ahora no» lo oculta solo en la visita actual.
- Control en directo usa el torneo predeterminado de administración sin selector de edición; la selección global se gestiona en Torneos. Un borrador se consulta en modo de solo lectura y enlaza a su Calendario para publicarlo. Inicio, Directo público, Clasificación, Jornadas, Grupos, Equipos y Jugadores usan el torneo actual que devuelve la API pública.
- **Borrados:** confirmación explícita; borrar torneo exige escribir su nombre.
- Los errores de API conocidos se traducen a mensajes de interfaz en español según el código devuelto; los demás usan un mensaje genérico. No se muestran datos internos.

## 7. Correcciones al Figma

| En el Figma | Decisión |
|---|---|
| Cronómetro en el control en directo | **Se elimina** (no hay cronómetro, ver `BUSINESS_RULES.md` §4). |
| Registro de goleadores | **Se elimina** (goles son contadores por equipo, sin jugador). |
| Contraseña de demostración en el login | **Se elimina.** |
| Enlace público "Administración" en el menú | **Se elimina**; acceso solo por URL `/admin`. |
| "Pista principal del Puig Castellar" | No hay campo de pista en la base de datos. Se muestra solo `location` del torneo. |
| Fechas incoherentes entre pantallas | Todas las fechas salen de `tournament.date`. |
| Cifras fijas (4 grupos, 16 equipos, 112 jugadores) | Siempre calculadas desde los datos. |
| Una jornada por hora (09:00, 09:10…) | Horas calculadas por el calendario, editables (ver `BUSINESS_RULES.md` §7). |

## 8. Decisiones del propietario (2026-12-05)

- `notes` del torneo: **solo administración**. Si hace falta un aviso público, se añadirá un campo aparte (p. ej. `public_notice`).
- Las horas de los partidos son **orientativas**: se calculan desde la hora de inicio, la duración y la pausa, son editables y no se recalculan solas. La administración puede recalcularlas explícitamente desde Calendario con el horario base guardado; los partidos en directo o finalizados conservan su hora. La web pública muestra solo la hora, sin etiqueta adicional; `/jornadas` añade bajo el subtítulo la nota "Los horarios son orientativos y pueden variar."
- Estado de la pantalla de TV (2026-12-07): se guarda en el servidor, por torneo, y lo comparten todas las pestañas de TV y el panel de administración. No se usa `localStorage` ni parámetros de URL por pestaña.

## 9. Pendiente

- Revisión de frames: Equipos, Jugadores, Semifinales, Final, móvil/tablet y prototipo.
