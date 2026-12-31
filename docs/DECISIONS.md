# DECISIONS.md — Registro de decisiones (ADR)

Estados: **Aceptada** (aprobada por el propietario), **Propuesta** (pendiente de aprobación) y **Sustituida**.
Las decisiones se escriben aquí antes de implementarse.

---

## ADR-001 — Nuxt como aplicación única
- **Estado:** Aceptada (2026-12-01)
- **Contexto:** aplicación pequeña, pocos administradores, propietario con experiencia en Vue.
- **Decisión:** una sola aplicación Nuxt (Vue 3 + TypeScript) sobre Node.js, con rutas de servidor para la API.
- **Alternativas:** Laravel + MySQL (descartada), Vue + Express separados.
- **Consecuencias:** un único proyecto que mantener y desplegar.

## ADR-002 — Modo cliente (sin renderizado en servidor)
- **Estado:** Aceptada (2026-12-01)
- **Contexto:** todas las pantallas son dinámicas, con datos refrescados por polling; no hace falta posicionamiento en buscadores.
- **Decisión:** `ssr: false`; el navegador construye las páginas.
- **Consecuencias:** menos errores de hidratación y menos complejidad.

## ADR-003 — SQLite
- **Estado:** Aceptada (2026-12-01)
- **Contexto:** poca escritura, pocos administradores, sin servidor de base de datos que mantener.
- **Decisión:** SQLite con WAL, claves foráneas, transacciones y copia de seguridad del archivo, fuera del directorio de despliegue.
- **Consecuencias:** el driver nativo debe funcionar en Windows y en la VM (a verificar con las versiones reales).

## ADR-004 — Drizzle ORM
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** Drizzle ORM con `drizzle-kit` para las migraciones.
- **Alternativas:** Prisma (más pesado, binarios problemáticos en la VM); Kysely (sin migraciones).
- **Consecuencias:** esquema en TypeScript, tipos inferidos, migraciones SQL versionadas en Git.

## ADR-005 — Tailwind CSS, sin librería de componentes
- **Estado:** Aceptada (2026-12-01)
- **Contexto:** el Figma tiene identidad visual propia.
- **Decisión:** Tailwind con variables de diseño tomadas del Figma. Sin Vuetify, Nuxt UI ni similares.
- **Alternativas:** CSS a mano; librerías de componentes (imponen su aspecto).

## ADR-006 — Vitest
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** Vitest para tests unitarios (clasificación, desempates, calendario) y de integración (base de datos y API).

## ADR-007 — Torneo como raíz, sin relación de equipos entre ediciones
- **Estado:** Aceptada (2026-12-01)
- **Sustituye a:** la separación `Teams` / `TournamentTeams` / `TournamentPlayers` del briefing inicial.
- **Contexto:** el propietario no quiere relación entre equipos de distintas ediciones.
- **Decisión:** equipos y jugadores pertenecen a un solo torneo, con borrado en cascada. Se conserva el principio histórico: nada de lo que se edite en un torneo afecta a otro.
- **Consecuencias:** modelo más simple; no hay "historial de un equipo" entre ediciones.

## ADR-008 — Clasificación derivada
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** nunca se guarda; se calcula desde los partidos con los criterios configurados por torneo. El modo provisional suma el partido en directo.

## ADR-009 — Goles y faltas como contadores por equipo
- **Estado:** Aceptada (2026-12-01)
- **Contexto:** no se registran jugador ni minuto.
- **Decisión:** contadores en `matches`, modificados con sumas atómicas. La alternativa de eventos individuales se descarta porque no aporta nada sin jugador ni minuto.
- **Consecuencias:** no hay línea temporal de goles; si se quisiera, habría que migrar a eventos.

## ADR-010 — Sin cronómetro de partido
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** el árbitro controla el tiempo. Los estados son `scheduled`, `live` y `finished`. La duración configurada por fase y la pausa entre partidos solo sirven para estimar el horario.

## ADR-011 — Polling HTTP
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** polling cada 3 s en la pantalla pública de directo sin fallos, con pausa en pestañas ocultas y reintentos según `ARCHITECTURE.md` §3; cada ~2 s en el panel de administración; cada 10-15 s en el resto de pantallas públicas. Se apoya en `tournaments.revision` para devolver respuestas ligeras.
- **Alternativas:** SSE o WebSockets, solo si el polling resulta insuficiente.

## ADR-012 — Reglas de competición por defecto
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** 3 puntos por victoria, 1 por empate, 0 por derrota. Desempates: puntos → enfrentamiento directo → diferencia de goles → goles a favor → fair play (menos faltas) → decisión manual del administrador. Todo es configurable por torneo. Los empates en semifinales y final se resuelven por penaltis, anotados como resultado normal.

## ADR-013 — Despliegue en la VM del instituto
- **Estado:** Propuesta (detalles pendientes)
- **Contexto:** el administrador TIC ofrece una VM con Node.js y nginx o Apache, en `champions.elpuig.xeill.net`.
- **Decisión propuesta:** Node con systemd detrás de un proxy inverso, HTTPS, base de datos y subidas en directorios persistentes con copias de seguridad.
- **Pendiente:** sudo, versión de Node, HTTPS, copias de seguridad y espacio en disco (cuestionario al administrador). Plan B: ejecución local en el portátil con copia de la base de datos.
- **Puesta en marcha:** la guía concreta la topología observada (Apache en la VM y HTTPS en el frontal del centro) y las comprobaciones todavía pendientes. Véanse [DEPLOYMENT.md](DEPLOYMENT.md) y ADR-024.
- **Sustituida en parte por:** ADR-030: los escudos se guardan en SQLite (tabla `team_crests`), no en un directorio de subidas persistente.

## ADR-014 — Acceso de administración con contraseña única
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** hash de la contraseña en una variable de entorno, sesión en cookie firmada (HttpOnly, Secure, SameSite), comprobación de `Origin`, límite de intentos y protección de todas las rutas de API del administrador. Sin tablas de usuarios.
- **Consecuencias:** no se muestra ninguna contraseña en la interfaz (el Figma enseña una de demostración que debe retirarse).

## ADR-015 — Fase eliminatoria configurable
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** cada torneo configura si la eliminatoria empieza en cuartos o en semifinales (por defecto semifinales), si hay partido por el tercer puesto, cuántos equipos pasan por grupo (por defecto 1) y la duración de cada fase.

## ADR-016 — Versiones de las dependencias
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** Node 26 (LTS desde octubre de 2026), Nuxt 4.7.1, Drizzle ORM 0.45.4 con drizzle-kit 0.31.x, better-sqlite3 13.x y Tailwind 4. Se evita Drizzle 1.0 mientras solo exista como candidata (rc).
- **Pendiente:** confirmar que la VM ofrece una versión de Node compatible (22.21 o superior, 24.11 o superior, o 26) y que better-sqlite3 13 funciona con Drizzle 0.45 en el primer test; si no, usar better-sqlite3 12.11 o superior.

## ADR-017 — Validación de entradas con esquemas
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** un esquema de validación por endpoint (Zod), aplicado siempre en el servidor.
- **Alternativas:** Valibot (más ligero), validación manual (más propensa a errores).

## ADR-018 — Cruces de eliminatoria manuales, aleatorios o por clasificación
- **Estado:** Aceptada (2026-12-01)
- **Contexto:** los cruces de semifinales se suelen decidir por sorteo durante el torneo.
- **Decisión:** el administrador puede definir los cruces de cada ronda eliminatoria de forma manual (elige los equipos de cada partido), por sorteo aleatorio entre los equipos clasificados (con vista previa y repetible hasta confirmar) o autocompletando según la clasificación. Cualquier cruce se puede corregir mientras el partido no esté en directo.

## ADR-019 — Los torneos se crean desde cero
- **Estado:** Aceptada (2026-12-01)
- **Decisión:** la aplicación no incluye ninguna edición fija. Cada torneo, con su fecha y configuración, se crea desde administración. Las fechas del Figma son solo de diseño.

## ADR-020 — Estado de la pantalla de TV en el servidor
- **Estado:** Aceptada (2026-12-07)
- **Contexto:** varias pestañas de TV y el panel de administración deben mostrar el mismo modo y panel, y un cambio debe llegar a todas sin recargar.
- **Decisión:** el estado `{ mode, panel, showNextMatchPopup }` se guarda en `tournaments.tv_display_state` con el valor por defecto `full` / `standings` / `false`. Se administra con `GET`/`PUT /api/admin/tournaments/:id/display` (reemplazo completo) y la respuesta pública de `/live` lo expone como `display`. Un `PUT` idéntico no sube `tournaments.revision`; uno distinto sí, en la misma transacción.
- **Alternativas:** `localStorage` por navegador o parámetros de URL por pestaña; se descartan porque cada pestaña mostraría un estado distinto y el administrador no podría cambiarlas todas.
- **Consecuencias:** el estado es único por torneo y compartido; el polling habitual propaga los cambios.

## ADR-021 — Cuadro de eliminatorias: topología por id y avance explícito
- **Estado:** Aceptada (2026-12-08)
- **Contexto:** el cuadro debe ser estable ante la edición de horas, el borrado o la regeneración y las correcciones de resultados; además, reabrir un partido ya jugado no debe dejar los partidos dependientes con equipos obsoletos sin control.
- **Decisión:** la topología se define por `stage` y el `id` ascendente de los partidos de cada fase; `match_order` es solo orden de presentación y puede reordenarse. El avance es una acción explícita del administrador (`POST .../knockout/advance`), idempotente y sin cascada automática. Los cruces implementados son `classification` y `manual`; el sorteo aleatorio con vista previa queda aplazado. El cuadro exige exactamente 4 clasificados para semifinales y 8 para cuartos.
- **Alternativas:** una columna `bracket_slot` (requiere migración y no aporta nada frente a `stage` + `id`); avance automático al finalizar (se vuelve ambiguo al reabrir o corregir un partido y puede dejar dependientes incoherentes).
- **Consecuencias:** reordenar partidos no cambia los cruces; tras reabrir o corregir un partido anterior hay que volver a avanzar, y el avance solo repara destinos `scheduled` (un destino `live` o `finished` debe reabrirse o deshacerse primero). La configuración de eliminatorias (`knockout_start`, `third_place_match`, `qualifiers_per_group`) queda bloqueada mientras exista un cuadro. El sorteo aleatorio de ADR-018 sigue pendiente y su criterio de corrección se concreta: solo se reasignan cruces con la primera ronda y los partidos dependientes en `scheduled`; esta ADR fija lo implementado (topología, avance y bloqueo de configuración).

## ADR-022 — Importación CSV en memoria
- **Estado:** Aceptada (2026-12-12)
- **Decisión:** la importación web lee el CSV en memoria para la vista previa y la aplicación. Nunca guarda el fichero ni crea ficheros temporales, no registra el cuerpo ni datos personales y no devuelve correos. Solo persiste los equipos y jugadores aceptados, en una transacción.
- **Copias de seguridad:** no hay copia automática por importación web; se usa la copia diaria de SQLite, configurada en el despliegue. El comando local conserva su propia copia de seguridad.
- **Despliegue:** antes de usar datos reales, se verificará con datos ficticios que el proxy inverso Apache y el sistema de registros no guardan cuerpos de petición ni vistas previas en disco ni los capturan en registros o sistemas de monitorización.

## ADR-023 — Torneo activo y selección automática
- **Estado:** Aceptada en P2.
- **Contexto:** administración y la web pública necesitan un torneo predeterminado común cuando la edición es visible. Administración también necesita poder preparar un borrador como edición activa.
- **Decisión:** una fila única en `tournament_settings` guarda la selección explícita. Si no existe o su referencia es nula, administración usa la última edición creada (`created_at` descendente, después `id` descendente). La web pública usa esa misma edición cuando está `in_progress` o `finished`. Si es un borrador, conserva la regla anterior entre las ediciones visibles: la más reciente `in_progress`, o, si no hay ninguna, la más reciente `finished`, por fecha del torneo con las fechas nulas al final y, a igualdad, por `id` descendente.
- **Alternativa descartada:** una marca en cada torneo con un índice único parcial exigiría desmarcar una fila y marcar otra. Una sola referencia representa directamente la selección global y se limpia al borrar la edición.
- **Consecuencias:** solo administración puede cambiar o borrar la selección explícita. Hacerlo no publica un borrador ni altera los partidos o sus revisiones. Crear otra edición no reemplaza una selección explícita. Si se borra la activa, se vuelve al modo automático. La API pública mantiene su contrato y nunca muestra borradores. La migración solo crea la tabla; no se marca ninguna edición durante el despliegue.

## ADR-024 — Rutas persistentes y copias de la VM

- **Estado:** Propuesta operativa, pendiente de verificar en la VM.
- **Contexto:** los despliegues por Git y las compilaciones de Nitro no deben mezclar datos, configuración ni copias con el clon.
- **Decisión propuesta:** usar `/opt/el-puig` para código y compilación, `/var/lib/el-puig` para SQLite, `/etc/el-puig/app.env` para la configuración y `/var/backups/el-puig` para las copias. Hacer copias coherentes con `.backup` cada día y antes de cada migración de una base existente, con retención de 14 días. Conservar el par de commit y copia anterior para revertir.
- **Consecuencias:** systemd puede montar el código como solo lectura y dejar escribible el directorio de SQLite para WAL y SHM. La recuperación no depende de reconstruir una base desde ficheros sueltos. Véase [DEPLOYMENT.md](DEPLOYMENT.md).

## ADR-025 — Selección de torneo por visitante en la web pública

- **Estado:** Aceptada (2026-12-26)
- **Contexto:** un visitante puede querer consultar otra edición publicada sin cambiar el torneo actual que ve el resto del público ni la selección de administración.
- **Decisión:** la selección es solo del cliente y por navegador. Se resuelve entre las ediciones publicadas con esta precedencia: `?torneo=<id>` en la URL, después la selección guardada en `localStorage` (clave `public-tournament-id`) y por último el torneo actual de la API pública. Un `?torneo=` mal formado se ignora y se aplica la selección guardada; un id bien formado que no está publicado cae al torneo actual, igual que una selección guardada ausente o no publicada. Elegir el torneo actual no lo fija: se borra la selección guardada, se quita `?torneo=` de la URL y se vuelve a seguir el actual; solo las selecciones distintas del actual se guardan y se trasladan a los enlaces públicos como `?torneo=<id>`.
- **Alternativas:** guardar la selección en el servidor o cambiarla desde administración; añadir parámetros a la API pública; usar el estado de TV por servidor de ADR-020. Se descartan porque la API pública no debe cambiar y cada visitante debe poder consultar otra edición sin afectar al resto.
- **Consecuencias:** `/directo` (TV) queda excluido: no muestra el selector, ignora `?torneo=` y `localStorage` y siempre sigue el torneo actual. No hay cambios en la API ni polling de la selección. La selección solo vive en el navegador y los enlaces públicos la conservan; el estado de la pantalla de TV sigue en el servidor según ADR-020.

## ADR-026 — Enlaces de equipo según contexto

- **Estado:** Aceptada (2026-12-26)
- **Contexto:** en las pantallas públicas, el escudo y el nombre de un equipo pueden ser un atajo cómodo a su ficha en `/jugadores`; en administración, el escudo y el nombre del calendario y del cuadro de eliminatorias pueden llevar a la ficha editable del equipo; en cambio, en TV, diálogos, control en directo, arrastre de grupos, selectores de cruces y otras pantallas esos mismos componentes se reutilizan y no deben convertirse en enlaces ni añadir ruido de navegación.
- **Decisión:** el valor por defecto es **sin enlace**. `TeamLink` recibe un `to` opcional y, si falta, representa un `span` con las mismas clases y disposición; con `to` representa un `NuxtLink` con nombre accesible igual al nombre del equipo, escudo decorativo, realce del nombre al pasar el puntero y anillo de foco cian redondeado. `MatchCard`, `StandingsTable` y `TournamentFinal` aceptan un constructor `teamLink` opcional (por defecto ausente) y solo envuelven escudo y nombre cuando hay equipo y el constructor devuelve ruta; las etiquetas provisionales nunca enlazan y conservan su estilo atenuado; en `StandingsTable` la nota accesible de clasificado queda fuera del enlace. En público el destino es `/jugadores#equipo-<id>`, reutilizando el salto, foco y resaltado ya existentes de `/jugadores` (sin añadir `?equipo=`), y conserva `?torneo=<id>` cuando el visitante sigue una edición distinta de la actual según ADR-025. La portada usa un enlace estirado en la tarjeta de directo: el enlace a `/directo` cubre la tarjeta con `after:absolute after:inset-0` y nombre accesible «Ver marcador en directo», mientras cada bloque de equipo es un `TeamLink` independiente por encima (`relative z-10`), con foco visible en ambos y orden de tabulación lógico. El constructor público lee la selección compartida de `usePublicTournament` sin crear otra instancia de la lista ni pedir de nuevo `/api/tournaments`. En administración el destino es `/admin/equipos/<tournamentId>/<teamId>` (identificadores codificados con `adminTeamPath` de `utils/team-links`), implementado en las filas de partido del calendario (grupos y eliminatorias) y en las `MatchCard` del cuadro de eliminatorias, también en ediciones finalizadas; las etiquetas provisionales nunca enlazan y los controles de la fila («Editar hora») quedan fuera del enlace.
- **Alternativas:** un parámetro `?equipo=<id>` en `/jugadores` (duplicaría el estado de selección y obligaría a cambiar la página y su salto por hash); enlazar por defecto todos los equipos (crearía enlaces no deseados en TV, diálogos y administración); resolver el destino dentro de cada componente (mezclaría presentación con selección de torneo y duplicaría peticiones).
- **Consecuencias:** sin cambios en API, esquema ni dependencias. Las pantallas con enlaces públicos son portada (tarjeta de directo), `/clasificacion`, `/jornadas` (tarjetas de partido y final), `/grupos`, `/equipos` y la propia tarjeta de `/equipos`; en administración solo enlazan las filas de partido de Calendario (grupos y eliminatorias) y las tarjetas del cuadro de Eliminatorias, también en ediciones finalizadas. Quedan sin enlaces de equipo, por defecto, `app/components/tv/*` y `TvScreen`, el control en directo (`app/pages/admin/directo.vue` y `AdminTeamCounters`), la pantalla de arrastre de grupos y `AdminGroupCard`, los diálogos (`AdminDrawPreview`, `AdminTiebreakDialog`), los selectores de cruces (`AdminKnockoutPairings`) y `ui-kit`.

## ADR-027 — Podio derivado de los partidos

- **Estado:** Aceptada (2026-12-27)
- **Contexto:** la página pública `/clasificacion` puede mostrar campeón, subcampeón, tercero y cuarto, pero el estado del torneo es manual y puede retrasarse respecto a la final; además, ordenar a los perdedores de semifinales no debe depender de los criterios configurables de desempate ni de una pantalla de decisión manual.
- **Decisión:** el podio se deriva solo de los partidos y la clasificación de grupo cargada. Se muestra cuando la final está finalizada, con ambos equipos y marcador no empatado, y se pueden derivar el 3.º y el 4.º, con independencia de `tournaments.status`: si la final se reabre, el podio desaparece hasta que vuelva a estar finalizada. El ganador de la final es 1.º y su perdedor 2.º. Si existe un partido por el tercer puesto (exactamente uno), debe estar finalizado, con ambos equipos y marcador no empatado, y su ganador y su perdedor son 3.º y 4.º; si existe pero no es válido o está incompleto, se oculta todo el podio sin recurrir a las semifinales. Si no existe, debe haber exactamente dos semifinales finalizadas, con ambos equipos y marcador no empatado; sus perdedores se ordenan por una cadena fija: (a) mayor diferencia de goles en su semifinal, (b) más puntos en la fase de grupos, (c) mayor diferencia de goles en la fase de grupos, (d) más goles a favor en la fase de grupos, (e) menos faltas en la fase de grupos, (f) mejor (menor) posición en el grupo y (g) menor id de equipo. No se leen `tournament.tiebreakers` ni se añade pantalla de decisión manual. Los penaltis siguen guardándose y usando como marcador normal no empatado. Si el podio no se puede calcular (sin final, final o semifinales incompletas o inconsistentes, varias finales o terceros puestos, o partidos o clasificación sin cargar) no se muestra nada: ni marcador de posición ni error, y la página queda como estaba. Los campos manuales `champion_name` y `runner_up_name` solo se usan en ediciones sin final y nunca inventan un podio.
- **Alternativas:** depender de `tournaments.status` (puede quedar por detrás de la final jugada y ocultar el podio); mostrar un marcador de posición mientras faltan datos (ensucia la página); recurrir a los perdedores de semifinales cuando el partido por el tercer puesto no es válido (podría contradecir un partido ya jugado); usar `tiebreakers` configurables o una decisión manual para el 3.º y el 4.º (los perdedores vienen de semifinales distintas y el orden debe ser determinista).
- **Consecuencias:** `/clasificacion` carga también los partidos con `useRevisionMatches` (`GET /api/tournaments/:id/matches`, sin endpoint nuevo) y muestra la sección del podio solo si es calculable; un fallo de partidos no oculta ni rompe las tablas de grupo y solo añade la indicación «Sin conexión · reintentando». No hay cambios de esquema, API, servidor, datos semilla ni dependencias. La pantalla de TV (D2) queda fuera de esta decisión.

## ADR-028 — Duplicar torneo como plantilla

- **Estado:** Aceptada (2026-12-28)
- **Contexto:** cada nueva edición necesita heredar la configuración deportiva y los grupos de la edición anterior sin arrastrar equipos, jugadores, partidos, resultados ni ningún dato propio de la edición ya jugada.
- **Decisión:** `POST /api/admin/tournaments/:id/duplicate` crea una edición nueva en una única transacción SQLite `IMMEDIATE` con `duplicateTournament(db, sourceId, input)`. El cuerpo estricto (`tournamentDuplicateSchema`) solo admite `name` (obligatorio, recortado, 1–100 caracteres) y `date` opcional (fecha real `YYYY-MM-DD` o `null`; omitida equivale a `null`). La inserción usa una lista blanca explícita de columnas, sin propagar la fila origen ni llamar a `createTournament`: se copian exactamente `start_time`, `location`, `points_win`, `points_draw`, `points_loss`, `tiebreakers` (valor almacenado literal), `qualifiers_per_group`, `third_place_match`, `knockout_start`, las cinco duraciones por fase y `break_between_min`; también se copian los nombres y `sort_order` de los grupos como grupos vacíos con ids nuevos. La nueva edición nace siempre en `draft`, con `name` y `date` del cuerpo, `completeness` y `tv_display_state` por defecto, `edition_label`, `notes`, `cover_image_path`, `article_url`, `champion_name` y `runner_up_name` nulos y `revision` 0. El `year` se deriva de la fecha recibida y es nulo si no hay fecha; es el único punto de la aplicación donde se deriva el año a partir de la fecha. Nunca se copian equipos, jugadores, partidos, resultados, decisiones manuales de desempate, calendario, campeón, subcampeón, carátula, URL de noticia ni estado de la pantalla de TV. La operación nunca lee ni escribe `tournament_settings`: la selección explícita de torneo activo no cambia y, al ser la nueva edición un borrador, ni la lista pública ni el torneo actual público cambian. El origen y sus datos hijos no se modifican.
- **Alternativas:** copiar la fila completa con spread (arrastraría estado, revisión, carátula, notas y metadatos de la edición anterior); reutilizar `createTournament` (aplicaría valores por defecto en lugar de copiar la configuración y no copiaría los grupos); duplicar desde el cliente con varias llamadas (sin atomicidad y con riesgo de dejar borradores parciales); copiar también equipos o calendario (contradice la decisión del propietario de no arrastrar datos de edición).
- **Consecuencias:** no hay cambios de esquema ni migración; todas las columnas necesarias ya existen. El borrador resultante queda disponible en administración para completar la nueva edición. Cualquier fallo revierte la transacción completa y no deja datos parciales. El código de error y la validación siguen el orden guardia, id, cuerpo y existencia del origen; no hay `409` y sirven orígenes en borrador, en curso o terminados. En la interfaz, cada tarjeta de `/admin/torneos` ofrece la acción «Duplicar torneo» con un diálogo de nombre y fecha opcional y, al crear la edición, abre su configuración en `/admin/torneos/<id>` sin cambiar el torneo activo.

## ADR-029 — Pantalla de campeón en la TV elegida por el operador

- **Estado:** Aceptada (2026-12-28)
- **Contexto:** al terminar la final, el operador puede querer mostrar en la TV una pantalla de celebración con el campeón, pero no de forma automática: la televisión puede seguir mostrando el próximo partido o un marcador y el cambio debe llegar a todas las pantallas de TV a la vez. El campeón ya se deriva de los partidos en `/clasificacion` (ADR-027), sin depender de `tournaments.status` ni de los campos manuales, y esa misma regla debe servir en la TV.
- **Decisión:** se añade `champion` al enum `mode` del estado de la pantalla de TV de ADR-020 (`full` | `split` | `champion`), manteniendo `panel` y `showNextMatchPopup` obligatorios y sin cambiar el valor por defecto, el endpoint `GET`/`PUT /api/admin/tournaments/:id/display` ni la exposición en `/live`. El modo lo elige el operador; el servidor solo valida el esquema y no comprueba que exista un campeón. El campeón se deriva solo de la única final (`stage = 'final'`, `finished`, ambos equipos y marcador no empatado), con independencia de `tournaments.status` y de `champion_name`/`runner_up_name`, consistente con ADR-027. La TV selecciona la vista así: un partido en directo siempre tiene prioridad (con modo `champion` se ve como `full`); sin directo, con modo `champion` y campeón derivable, se muestra la pantalla de campeón; si no hay campeón derivable, cae a la espera o al próximo partido, nunca a una pantalla en blanco. La pantalla muestra solo trofeo, «CAMPEÓN», escudo y nombre; sin subcampeón, marcador ni 3.º y 4.º (esos datos siguen en `/clasificacion`). Reabrir la final oculta la pantalla y finalizarla de nuevo la recupera mientras el modo siga siendo `champion`. Todas las TV comparten el estado del servidor. Se permite el naranja corporativo (`--color-institute-accent`) solo en esta pantalla por decisión explícita del propietario; en el resto sigue reservado.
- **Alternativas:** opción A: mostrar la pantalla automáticamente al terminar la final o al cerrar el torneo; se descarta porque el operador debe decidir cuándo interrumpir la emisión, el estado manual del torneo puede retrasarse y reabrir o corregir la final dejaría el cambio fuera de control. Opción C: añadir un endpoint, un campo o un almacenamiento local independiente (o migrar el estado con un `CHECK`); se descarta porque ADR-020 ya guarda un estado único por torneo en JSON validado en la aplicación y compartido por el polling, de modo que ampliar el enum no necesita migración ni API nueva, y `localStorage` rompería la sincronización entre televisiones.
- **Consecuencias:** sin migración ni cambio de esquema (el JSON no tiene `CHECK` y el valor por defecto no cambia), sin endpoint nuevo y sin cambios en las reglas de revisión: un `PUT` distinto sube `tournaments.revision` y uno idéntico no. La derivación del campeón y la selección de vista viven en `app/utils/tv-view.ts` y se cubren con tests unitarios; no se usa `tournaments.status` ni los campos manuales de campeón. El naranja corporativo queda permitido solo en la pantalla de campeón de la TV (ADR-029) y sigue reservado en cualquier otra pantalla. Antes de volver a un despliegue anterior (como `despliegue-4`), que valida el enum antiguo sin `champion` y falla de forma cerrada ante un estado guardado con `champion` (500 en `/live` y `/display`), hay que devolver el modo de TV a `full` o `split`.

## ADR-030 — Escudos de equipo en SQLite con sharp

- **Estado:** Aceptada (2026-12-29)
- **Sustituida en parte por:** ADR-031: se retiran `public/escudos` y el respaldo automático por nombre; los valores heredados `/escudos/<slug>.webp` no cargan y muestran iniciales.
- **Contexto:** el torneo necesita que el administrador pueda subir, cambiar y quitar el escudo de un equipo, y que la web pública y la TV lo muestren sin depender de archivos colocados a mano. La idea anterior de guardar las subidas en `UPLOADS_DIR` y servirlas con nginx/Apache añadía un directorio persistente, permisos, configuración del servidor y una copia de seguridad distinta de la de SQLite; además, las copias de SQLite ya son el punto de recuperación probado de la aplicación. Los escudos son imágenes pequeñas, con una sola imagen vigente por equipo, y las ediciones no comparten equipos entre sí.
- **Decisión:** los escudos subidos se guardan en la tabla SQLite `team_crests` (migración `0003`): `team_id` como clave primaria, `tournament_id`, `content_hash` (los primeros 16 caracteres hexadecimales del SHA-256 de los bytes WebP almacenados), `data` BLOB con el WebP, `updated_at`, clave foránea compuesta `(tournament_id, team_id) → teams(tournament_id, id)` con `ON DELETE CASCADE` e índice por `tournament_id`. Cada equipo tiene un único escudo vigente, siempre de su torneo; no hay archivo por edición ni escudos compartidos entre ediciones, y duplicar un torneo no copia escudos (no copia equipos). Al subir se reprocesa la imagen en el servidor con `sharp@0.35.6` y se guarda el resultado WebP. La subida es un `PUT` de cuerpo binario sin `multipart`; se aceptan `image/png`, `image/jpeg` e `image/webp`, verificando el tipo real por bytes mágicos (SVG y GIF se rechazan), con máximo de 2 MiB de entrada (coincide con `LimitRequestBody 2097152` de Apache) y 4096 px por lado, sin imágenes animadas; se aplica la rotación EXIF, se ajusta la imagen sin ampliarla dentro de 768 × 768 y se recodifica a WebP calidad 85 sin metadatos. `sharp` se carga de forma diferida: si falta su binario nativo solo fallan las subidas (503 `crest_processing_unavailable`), no la aplicación. El escudo se publica en una URL inmutable con huella, `/api/tournaments/<tournamentId>/crests/<teamId>-<hash>.webp`, que se sirve desde Nitro con ETag derivado de la huella (soporte de `304`), `Cache-Control: public, max-age=31536000, immutable`, `X-Content-Type-Options: nosniff` y `Content-Security-Policy: default-src 'none'; sandbox`. `teams.badge_path` apunta a esa URL tras una subida y vuelve a `NULL` al quitar un escudo subido; los valores heredados `/escudos/<slug>.webp` y el respaldo automático por nombre (y, si no, las iniciales) siguen funcionando. Administración expone `PUT` y `DELETE /api/admin/tournaments/:id/teams/:teamId/crest` y la URL pública sirve también escudos de borradores y ediciones finalizadas.
- **Alternativas:** guardar archivos en `UPLOADS_DIR` y servirlos con nginx/Apache: se descarta porque obliga a otro directorio persistente, permisos, alias del servidor, una copia de seguridad separada de SQLite y una ruta de despliegue más que mantener, y las copias de SQLite no incluirían los escudos. Aceptar `multipart/form-data`: se descarta porque añade un analizador de formularios y límites propios frente a un cuerpo binario directo con `Content-Type`, `Content-Length` y el límite ya fijado en Apache. Guardar el archivo tal cual sin recodificar: se descarta porque permitiría SVG/formatos no previstos, conservaría metadatos y tamaños excesivos y haría impredecible el tipo servido; recodificar a WebP con límites fijos garantiza formato, tamaño y metadatos limpios en el servidor. Validar y recortar solo en el navegador con canvas: se descarta porque el cliente se puede saltar, los navegadores decodifican de forma distinta y una imagen grande o maliciosa seguiría llegando al servidor; el servidor es la autoridad y el cliente solo da feedback temprano.
- **Consecuencias:** las copias de SQLite (`sqlite3 .backup`) incluyen los escudos y su restauración los recupera con el resto de datos; no hay directorio de subidas, permiso, variable de entorno ni cambio de Apache nuevos. El despliegue aplica la migración `0003` después de la copia `before-migrate`; como el rastreador de Nitro puede dejar incompleta la carpeta `sharp/dist` de la salida compilada (por ejemplo, sin los archivos `.cjs` o sin `dist/`), `nuxt.config.ts` copia `sharp/dist` completa en la compilación de producción y hay que revisar esa particularidad al actualizar Nitro, Nuxt o sharp. El despliegue ejecuta `npm run verify:sharp` como aviso no fatal y hay que comprobar que termina sin advertencia y hacer una subida sintética tras el primer despliegue. La dependencia `sharp` es nativa y se carga de forma diferida; si falta el binario, las subidas devuelven 503 pero el resto de la aplicación sigue funcionando. No hay archivo histórico por edición: sustituir un escudo reemplaza la fila y cambia la URL, y la URL antigua deja de responder. Al revertir el código, la tabla queda sin usar y los equipos con escudo subido muestran iniciales (el código anterior no tiene ruta para las URL `/api/...`), mientras que los escudos heredados de `/escudos/` siguen funcionando; para una vuelta atrás completa hay que restaurar la copia de SQLite anterior. Véase [ARCHITECTURE.md](ARCHITECTURE.md) y [DEPLOYMENT.md](DEPLOYMENT.md).

## ADR-031 — Retirada de los escudos estáticos y del respaldo por nombre

- **Estado:** Aceptada (2026-12-30)
- **Contexto:** el propietario ya subió los escudos de los 16 equipos de producción mediante la administración (ADR-030) y se guardan en SQLite (`team_crests`) con `teams.badge_path` apuntando a `/api/tournaments/<tid>/crests/<teamId>-<hash>.webp`. La carpeta `public/escudos` y su respaldo por nombre (`teamCrestSlug` → `/escudos/<slug>.webp`) son legado obsoleto: los escudos son por torneo y por equipo, no se heredan entre ediciones por nombre, y dos fuentes de verdad (archivos estáticos y base de datos) pueden mostrar escudos distintos o reutilizar por accidente el de otro equipo con el mismo nombre.
- **Decisión:** se eliminan del repositorio la carpeta `public/escudos` con sus 16 `.webp`, `scripts/check-team-crests.ts` y el respaldo por nombre. `teamCrestSource` usa como origen de imagen solo `teams.badge_path` cuando no está vacío; si falta no hay imagen. `TeamBadge` sigue mostrando el escudo generado con iniciales y color de camiseta cuando no hay `badgePath` o cuando falla la URL (incluidos los valores heredados `/escudos/<slug>.webp`, que no se tratan de forma especial). El único origen de verdad de los escudos es la base de datos. La semilla de demostración y la importación CSV no generan escudos.
- **Alternativas:** mantener `public/escudos` como respaldo (dos orígenes, archivos estáticos ajenos al torneo y riesgo de heredar escudos por nombre entre ediciones); migrar automáticamente los archivos estáticos a `team_crests` (ya están subidos en producción y no procede para datos ficticios de demostración); borrar de la base los valores heredados `/escudos/` con una migración (no hace falta, no son dañinos y se perdería información; la interfaz ya cae a las iniciales).
- **Consecuencias:** los equipos sin escudo subido muestran las iniciales y el color de camiseta; los datos de demostración muestran iniciales; los valores heredados `/escudos/<slug>.webp` quedan inofensivos y no cargan. El historial de Git conserva los archivos eliminados. No hay nada que borrar a mano en la VM: la carpeta desaparece con `git pull` en el siguiente despliegue, que vuelve a compilar sin ella. No hay cambios de esquema, API ni dependencias, y los endpoints de subida y borrado de ADR-030 no cambian. Véanse [ARCHITECTURE.md](ARCHITECTURE.md), [BUSINESS_RULES.md](BUSINESS_RULES.md), [DATABASE.md](DATABASE.md), [UI_DESIGN.md](UI_DESIGN.md) y [DEPLOYMENT.md](DEPLOYMENT.md).

## ADR-032 — Mantenimiento de la auditoría, scripts de instalación y espera de Nitro

- **Estado:** Aceptada (2026-12-31)
- **Contexto:** la instantánea de `npm audit` del 2026-12-31 sobre el árbol de Nuxt 4.7.1 detectó avisos en dependencias de compilación y desarrollo. Después de refrescar solo `package-lock.json` (sin tocar `package.json`), se actualizaron `node-forge` 1.7.0, `glob` 14.0.9 y la copia raíz de `minimatch` 11.0.31. El resultado exacto tras el refresco es: `npm audit` informa de 16 vulnerabilidades (15 moderadas y 1 alta), con código de salida 1; `npm audit --omit=dev` informa de 12 vulnerabilidades (11 moderadas y 1 alta), también con código de salida 1. Además, npm 11 avisa de que los scripts de instalación están bloqueados por defecto y de que no están cubiertos por `allowScripts`; la compilación de Vite muestra el aviso de deprecación de `css.devSourcemap`; y el arranque de Nitro tras `systemctl restart` puede tardar más que un único `curl`.
- **Decisión:** se aceptan los riesgos residuales siguientes, todos de herramientas de compilación o desarrollo y ausentes de `.output/server/node_modules`: `tar` 7.x de severidad alta a través de `node-pre-gyp` de `@vercel/nft`; el aviso restante de `glob`; la copia anidada de `minimatch` 10.x bajo `readdir-glob`; y `esbuild` 0.18.20, solo de desarrollo, bajo `drizzle-kit`. `npm audit --omit=dev` sigue listándolos porque Nuxt es una dependencia de producción y la auditoría recorre todo su árbol, aunque esas herramientas no se cargan en la salida desplegada. Los scripts de instalación de npm quedan bloqueados y **no** se configura `allowScripts`: `better-sqlite3` y `sharp` usan binarios precompilados, y aprobar la reconstrucción sintética de `better-sqlite3` con `node-gyp` podría provocar una compilación desde código fuente en la VM de 1 vCPU. En el despliegue nunca se usan `--omit=optional`, `--allow-scripts` ni `dangerously-allow-all-scripts`. El aviso de deprecación de Vite sobre `css.devSourcemap` durante `npm run build` procede del constructor de Vite propio de Nuxt 4.7.1 y es ruido esperado de la dependencia. La comprobación de salud de `deploy/deploy.sh` reintenta `/api/health` y `/api/tournaments` hasta 30 veces, con 2 segundos entre intentos, `curl --noproxy '*' -fsS --max-time 5`, un mensaje de progreso en stderr por intento fallido («Esperando a Nitro (n/30)…») y un error con `return 1` solo tras el último intento.
- **Alternativas:** aplicar `npm audit fix --force` (rebajaría Nuxt a 4.1.3 y `drizzle-kit` a 0.18.1, con cambios incompatibles); aprobar scripts o configurar `allowScripts` solo para silenciar el aviso (arriesga compilar módulos nativos en la VM y amplía innecesariamente la superficie de ejecución); instalar con `--omit=optional` (rompería los binarios de plataforma de `better-sqlite3` y `sharp`); mantener una sola llamada a `curl` (falla si Nitro tarda en arrancar). Se descartan por esos motivos.
- **Consecuencias:** no hay cambios en `package.json`, `nuxt.config.ts` ni en el esquema; la decisión es de mantenimiento y afecta a la auditoría, a la documentación de despliegue y al script de despliegue. Hay que revisar estos riesgos residuales al actualizar Nuxt, Nitro, `@vercel/nft`, `archiver`, `drizzle-kit` o npm, y antes de desplegar si aparece un aviso nuevo de severidad alta o crítica en una dependencia de ejecución. En la VM hay que comprobar que no queda configuración ajena de npm con `npm config get allow-scripts dangerously-allow-all-scripts strict-allow-scripts ignore-scripts`. Véanse [DEPLOYMENT.md](DEPLOYMENT.md) y [DEVELOPMENT.md](DEVELOPMENT.md).
