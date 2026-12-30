# ARCHITECTURE.md — Arquitectura técnica

> Estado: **propuesta de estructura** basada en las decisiones aceptadas de `DECISIONS.md`. Los puntos marcados como *propuesta* se confirman al implementarlos.

## 1. Visión general

Una sola aplicación Nuxt 4 en modo cliente (`ssr: false`): el navegador muestra las páginas y consulta la API de Nitro (rutas de servidor de Nuxt). Los datos viven en un archivo SQLite accedido con Drizzle ORM.

```
Navegador (TV / escritorio / móvil)
        │  HTTP (polling)
        ▼
   Nitro (rutas /api)  ──►  servicios (clasificación, calendario, sorteo)
        │                          │
        ▼                          ▼
   Drizzle ORM  ───────►  SQLite (archivo, WAL)
```

## 2. Estructura de carpetas (propuesta)

```
app/
  pages/          # páginas públicas y admin/
  components/     # componentes reutilizables (tabla de clasificación, tarjeta de partido…)
  composables/    # usePolling, useTournament, useAdminSession…
  layouts/        # público, tv, admin
server/
  api/            # rutas públicas y admin/
  database/       # schema.ts, conexión y migrations/
  services/       # standings, fixtures, grupos, calendario, torneos y equipos (lógica de negocio)
  utils/          # auth, validación HTTP, escudos, sorteo y calendario puros
  validation/     # esquemas Zod de las entradas de la API
shared/           # tipos compartidos entre cliente y servidor
tests/            # unitarios e integración
docs/
```

## 3. API

**Pública (solo lectura)**, siempre limitada al torneo visible y sin datos privados. Las respuestas llevan `Cache-Control: no-store`, salvo la ruta de escudos por URL inmutable (ver §7 y ADR-030), que sirve también escudos de borradores y ediciones finalizadas.

| Ruta | Contenido | Códigos |
|---|---|---|
| `GET /api/tournaments` | `{ current, tournaments }`; solo torneos `in_progress` y `finished`. `current` es un id de la lista o `null`; ver `BUSINESS_RULES.md` §1 | `200` |
| `GET /api/tournaments/:id` | `PublicTournamentDto`; un borrador responde igual que un torneo inexistente | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/teams` | `{ teams }` con `TeamSummaryDto`; un borrador o un torneo inexistente responde igual | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/teams/:teamId` | `PublicTeamDto` con la plantilla; sin correo del capitán ni `tiebreakOverride` | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/groups` | `{ groups, unassignedTeams }` con `GroupDto` y `GroupTeamDto`; un borrador responde igual que un torneo inexistente | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/matches` | `{ matches }` con `MatchDto` ordenados por `matchOrder` e `id`; un borrador responde igual que un torneo inexistente | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/standings` | `TournamentStandingsDto` calculado; `?provisional=true` añade el partido `live` (por defecto `false`). Un borrador responde igual que un torneo inexistente. Sin `captainEmail`, `tiebreakOverride` ni `notes` | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `GET /api/tournaments/:id/live` | `{ revision, liveMatch, upcomingMatches, display }`; con `?since=<revision>` igual a la revisión actual responde `{ changed: false }`. Un borrador responde igual que un torneo inexistente | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `GET /api/tournaments/:id/crests/:file` | Sirve el WebP vigente del equipo si `:file` cumple `^([1-9]\d*)-([0-9a-f]{16})\.webp$` y la huella coincide con `team_crests.content_hash`. `Content-Type: image/webp`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: public, max-age=31536000, immutable` y `ETag` de la huella (responde `304` con `If-None-Match`). Sirve también escudos de borradores. Los errores y las respuestas no encontradas llevan `no-store` | `200`, `304`, `400 invalid_id`, `404 not_found` |

**Administración**, todo bajo `/api/admin/**`, protegido por middleware de servidor. La guardia aplica `Cache-Control: no-store`, responde `401 unauthorized` sin sesión y exige `Origin` válido en los métodos que modifican datos (`403 forbidden_origin`). Endpoints implementados: torneos, equipos, grupos, sorteo, calendario, edición manual de partidos, control en directo, clasificación, decisiones manuales de empate, pantalla de TV y eliminatorias:

| Método y ruta | Comportamiento | Códigos |
|---|---|---|
| `GET /api/admin/tournaments` | `{ tournaments, defaultTournamentId, publicCurrentId }`; incluye borradores y `notes`. Cada edición añade `isActive` (solo la selección explícita), `teamCount` y `groupCount` | `200` |
| `PUT /api/admin/tournaments/active` | Cuerpo estricto `{ tournamentId }` con un entero positivo seguro o `null` para volver al modo automático. Responde `{ activeTournamentId }` con la selección explícita guardada | `200`, `400 invalid_request`, `404 not_found` |
| `POST /api/admin/tournaments` | Valida con `tournamentCreateSchema` | `201`, `400 invalid_request` |
| `POST /api/admin/tournaments/:id/duplicate` | Valida con `tournamentDuplicateSchema`; copia solo la configuración y los grupos vacíos en una transacción `IMMEDIATE`; la nueva edición nace en borrador | `201` (`TournamentDto`), `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `GET /api/admin/tournaments/:id` | Detalle de administración | `200`, `400 invalid_id`, `404 not_found` |
| `PATCH /api/admin/tournaments/:id` | Valida con `tournamentUpdateSchema`; permite editar torneos `finished`; no valida transiciones de estado (cualquier valor del enum se acepta desde cualquier estado); rechaza cambios efectivos de la configuración de eliminatorias si hay cuadro. Un cambio de `status` no sube la revisión ni se notifica por el polling público de `/live` | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 knockout_matches_exist` |
| `DELETE /api/admin/tournaments/:id` | Cuerpo `{ confirmName }`; si el nombre no coincide no se borra nada | `200 { ok: true }`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 name_mismatch` |
| `GET /api/admin/tournaments/:id/teams` | Lista de equipos (`TeamSummaryDto`, sin correo del capitán ni `tiebreakOverride`) | `200`, `400 invalid_id`, `404 not_found` |
| `POST /api/admin/tournaments/:id/teams` | Valida con `teamCreateWithRosterSchema`; `roster` opcional y atómico | `201`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name` |
| `POST /api/admin/tournaments/:id/teams/import/preview` | Vista previa CSV sin escrituras; recuentos, equipos, errores, avisos y cambios. No devuelve correos | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `413 import_too_large`, `503 import_busy`, `500 import_failed` |
| `POST /api/admin/tournaments/:id/teams/import` | Valida de nuevo y guarda todo el lote en una transacción; devuelve `{ importedTeamCount, importedPlayerCount }` | `201`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name`, `413 import_too_large`, `422 import_validation_failed` o `invalid_encoding`, `503 import_busy`, `500 import_failed` |
| `GET /api/admin/tournaments/:id/teams/:teamId` | Detalle (`TeamDto`, con `captainEmail` y `tiebreakOverride`) | `200`, `400 invalid_id`, `404 not_found` |
| `PATCH /api/admin/tournaments/:id/teams/:teamId` | Valida con `teamUpdateSchema`; actualización parcial | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name` |
| `PUT /api/admin/tournaments/:id/teams/:teamId/roster` | Valida con `rosterSchema`; reemplazo completo de la plantilla | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `DELETE /api/admin/tournaments/:id/teams/:teamId` | Borra el equipo y su plantilla; si tiene partidos no se borra | `200 { ok: true }`, `400 invalid_id`, `404 not_found`, `409 team_has_matches` |
| `PUT /api/admin/tournaments/:id/teams/:teamId/crest` | Cuerpo binario crudo (sin `multipart`); `Content-Type` `image/png`, `image/jpeg` o `image/webp` verificado por bytes mágicos y `Content-Length` obligatorio hasta 2 MiB. Reprocesa con `sharp` y guarda el WebP en `team_crests`; actualiza `teams.badge_path` a la URL inmutable y devuelve `TeamDto`. Un equipo de otro torneo responde `404 not_found` | `200` (`TeamDto`), `400 invalid_id`, `400 invalid_image`, `404 not_found`, `413 image_too_large`, `415 unsupported_image_type`, `503 crest_processing_unavailable` |
| `DELETE /api/admin/tournaments/:id/teams/:teamId/crest` | Borra el escudo subido del equipo; si `badge_path` era una URL subida lo deja en `NULL` (un valor heredado no se toca). Devuelve `TeamDto`. Un equipo de otro torneo responde `404 not_found` | `200` (`TeamDto`), `400 invalid_id`, `404 not_found` |
| `GET /api/admin/tournaments/:id/groups` | Lista de grupos y equipos sin grupo (`GroupListDto`), incluidos los borradores | `200`, `400 invalid_id`, `404 not_found` |
| `POST /api/admin/tournaments/:id/groups` | Valida con `groupCreateSchema`; nombre único sin distinguir mayúsculas ni espacios | `201`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name` |
| `PATCH /api/admin/tournaments/:id/groups/:groupId` | Valida con `groupUpdateSchema`; solo cambia el nombre | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name` |
| `DELETE /api/admin/tournaments/:id/groups/:groupId` | Desasigna sus equipos y borra el grupo; si tiene partidos no se borra | `200 { ok: true }`, `400 invalid_id`, `404 not_found`, `409 group_has_matches` |
| `PUT /api/admin/tournaments/:id/teams/:teamId/group` | Valida con `teamGroupAssignmentSchema`; `groupId` nulo desasigna | `200 { ok: true }`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `404 team_not_found`, `404 group_not_found`, `409 team_has_group_matches` |
| `POST /api/admin/tournaments/:id/groups/draw/preview` | Vista previa del sorteo sobre todos los equipos y grupos; no persiste nada | `200`, `400 invalid_id`, `404 not_found`, `409 no_groups`, `409 no_teams`, `409 matches_exist` |
| `POST /api/admin/tournaments/:id/groups/draw` | Valida con `drawApplySchema` y aplica el reparto completo de forma atómica | `200 { ok: true }`, `400 invalid_id`, `400 invalid_request`, `400 group_not_found`, `400 team_not_found`, `400 group_repeated`, `400 team_repeated`, `404 not_found`, `409 teams_missing`, `409 matches_exist` |
| `GET /api/admin/tournaments/:id/matches` | Lista todos los partidos, incluidos los de torneos en borrador | `200`, `400 invalid_id`, `404 not_found` |
| `PATCH /api/admin/tournaments/:id/matches/:matchId` | Edición manual de un partido `scheduled`: hora, equipos y etiquetas | `200` (`MatchDto`), `400 invalid_id`, `400 invalid_request`, `400 team_not_found`, `400 team_not_in_group`, `400 same_team`, `400 teams_required`, `404 not_found`, `409 match_not_editable` |
| `PUT /api/admin/tournaments/:id/matches/order` | Reordena todos los partidos con la lista completa de ids; los partidos no `scheduled` conservan su posición | `200 { ok: true }`, `400 invalid_id`, `400 invalid_request`, `400 ids_mismatch`, `404 not_found`, `409 started_match_moved` |
| `POST /api/admin/tournaments/:id/matches/shift` | Desplaza un número entero de minutos los partidos `scheduled` desde un partido de referencia | `200 { ok: true, shiftedCount }`, `400 invalid_id`, `400 invalid_request`, `400 match_not_found`, `404 not_found` |
| `POST /api/admin/tournaments/:id/calendar/generate` | No lee el cuerpo; genera o sustituye el calendario de la fase de grupos | `200 { ok: true, matchCount }`, `400 invalid_id`, `404 not_found`, `409 no_groups`, `409 unassigned_teams`, `409 group_too_small`, `409 matches_started`, `409 knockout_matches_exist` |
| `DELETE /api/admin/tournaments/:id/calendar` | Borra los partidos de la fase de grupos; las eliminatorias no se tocan | `200 { ok: true, count }`, `400 invalid_id`, `404 not_found`, `409 matches_started` |
| `GET /api/admin/tournaments/:id/calendar/recalculate` | Vista previa del recálculo de horas sin escribir; no sube la revisión | `200 { matchCount, scheduledCount, changedCount, clearedCount, revision }`, `400 invalid_id`, `404 not_found`, `409 no_calendar`, `409 timing_incomplete` |
| `POST /api/admin/tournaments/:id/calendar/recalculate` | No lee el cuerpo; recalcula solo las horas de los partidos `scheduled` | `200 { ok: true, matchCount, scheduledCount, changedCount, clearedCount, revision }`, `400 invalid_id`, `404 not_found`, `409 no_calendar`, `409 timing_incomplete` |
| `POST /api/admin/tournaments/:id/knockout/generate` | No lee el cuerpo; genera o sustituye el cuadro | `200 { ok: true, matchCount, revision }`, `400 invalid_id`, `404 not_found`, `409 no_groups`, `409 groups_incomplete`, `409 unresolved_tie`, `409 qualifier_count_mismatch`, `409 matches_started` |
| `PUT /api/admin/tournaments/:id/knockout/pairings` | Cuerpo `{ mode: 'classification' }` o `{ mode: 'manual', pairings: [{ matchId, homeTeamId, awayTeamId }] }`; asigna la primera ronda | `200 { ok: true, revision }`, `400 invalid_id`, `400 invalid_request`, `400 pairings_mismatch`, `400 match_not_first_round`, `400 team_repeated`, `400 same_team`, `404 not_found`, `404 match_not_found`, `404 team_not_found`, `409 no_knockout_matches`, `409 bracket_incomplete`, `409 groups_incomplete`, `409 unresolved_tie`, `409 qualifier_count_mismatch`, `409 matches_started`, `409 team_not_qualified`, `409 dependent_match_started` |
| `POST /api/admin/tournaments/:id/knockout/advance` | No lee el cuerpo; rellena las rondas siguientes con los resultados `finished` | `200 { ok: true, filledCount, revision }`, `400 invalid_id`, `404 not_found`, `409 no_knockout_matches`, `409 bracket_incomplete`, `409 round_incomplete`, `409 dependent_match_started` |
| `DELETE /api/admin/tournaments/:id/knockout` | No lee el cuerpo; borra solo los partidos de eliminatoria | `200 { ok: true, count }`, `400 invalid_id`, `404 not_found`, `409 matches_started` |
| `GET /api/admin/tournaments/:id/standings` | `TournamentStandingsDto` calculado, incluidos los borradores; `?provisional=true` añade el partido `live` | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `POST /api/admin/tournaments/:id/matches/:matchId/start` | Sin cuerpo; inicia un partido `scheduled` con ambos equipos y sin otro `live` | `200 { match, revision }`, `400 invalid_id`, `404 not_found`, `409 match_not_scheduled`, `409 teams_missing`, `409 another_match_live` |
| `POST /api/admin/tournaments/:id/matches/:matchId/finish` | Sin cuerpo; finaliza un partido `live`; rechaza el empate en eliminatorias, incluido el tercer puesto | `200 { match, revision }`, `400 invalid_id`, `404 not_found`, `409 match_not_live`, `409 knockout_draw` |
| `POST /api/admin/tournaments/:id/matches/:matchId/reopen` | Sin cuerpo; reabre un partido `finished` como `live` conservando marcador y `started_at`; exige que no haya otro `live` | `200 { match, revision }`, `400 invalid_id`, `404 not_found`, `409 match_not_finished`, `409 another_match_live` |
| `POST /api/admin/tournaments/:id/matches/:matchId/unstart` | Sin cuerpo; vuelve de `live` a `scheduled` y resetea los contadores y las marcas de tiempo | `200 { match, revision }`, `400 invalid_id`, `404 not_found`, `409 match_not_live` |
| `POST /api/admin/tournaments/:id/matches/:matchId/counters` | Cuerpo `{ counter, side, delta }` con `counter` `goals`/`fouls`, `side` `home`/`away` y `delta` `1`/`-1`; solo partido `live`; un decremento en 0 es un no-op correcto | `200 { match, revision, changed }`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 match_not_live` |
| `POST /api/admin/tournaments/:id/groups/:groupId/tiebreak` | Cuerpo `{ teamId }`; elige el ganador de un empate sin resolver de un grupo completo con `manual` como último criterio | `200 { ok: true, tiebreakOverride, revision }`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `404 group_not_found`, `404 team_not_found`, `409 team_not_in_group`, `409 group_not_complete`, `409 no_unresolved_tie`, `409 manual_tiebreak_not_configured` |
| `DELETE /api/admin/tournaments/:id/groups/:groupId/tiebreak` | Sin cuerpo; borra las decisiones manuales de ese grupo | `200 { ok: true, count, revision }`, `400 invalid_id`, `404 not_found`, `404 group_not_found` |
| `GET /api/admin/tournaments/:id/display` | Estado actual de la pantalla de TV | `200 { display, revision }`, `400 invalid_id`, `404 not_found` |
| `PUT /api/admin/tournaments/:id/display` | Cuerpo `{ mode, panel, showNextMatchPopup }` con `mode` `full` \| `split` \| `champion`; reemplazo completo; no hay endpoint nuevo; el servidor solo valida el esquema (no exige que exista un campeón); un `PUT` idéntico no sube la revisión | `200 { display, revision }`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |

Los equipos, las plantillas, los escudos, los grupos, el sorteo, el listado de partidos, la generación, borrado y recálculo de horas del calendario, la edición manual de partidos, el control en directo, la clasificación, las decisiones manuales de empate, el estado de la pantalla de TV y las eliminatorias (generación, cruces por clasificación o manuales, avance y borrado) también están implementados en el servidor. Queda pendiente el sorteo aleatorio de eliminatorias. Los endpoints de autenticación se describen en §4.

**Formato de error.** Los errores son JSON `{ error: '<código>' }`; los de validación añaden `issues` como `[{ path, code, message }]`, con la ruta separada por puntos (por ejemplo, `tiebreakers.0`). Los issues no incluyen los valores recibidos y ningún error expone detalles internos ni rutas de archivo.

```json
{ "error": "invalid_request", "issues": [{ "path": "tiebreakers.0", "code": "invalid_value", "message": "..." }] }
```

Validación de entradas con un esquema Zod por endpoint. El servidor nunca confía en la validación del cliente.

### Selección del torneo

- Los listados público y de administración comparten la regla de `BUSINESS_RULES.md` §1 y leen selección y ediciones en la misma transacción de lectura. Se conserva el orden del listado por fecha del torneo (`NULL` al final) e `id` descendente. `defaultTournamentId` y `publicCurrentId` pueden ser `null`; el segundo coincide con `current` para el mismo estado de la base. Los campos de administración no se añaden al detalle ni a los DTOs públicos.
- Los recuentos se agrupan por torneo, sin consultas por tarjeta. Incluyen equipos sin grupo y grupos vacíos, y devuelven cero cuando no hay filas.
- El `PUT` reemplaza la selección explícita en una transacción `IMMEDIATE`. Comprueba la existencia del destino antes de escribir; si no existe devuelve `404 not_found` y conserva la selección. Repetir el mismo valor no escribe. Ante peticiones simultáneas, prevalece la última escritura confirmada. La guardia aplica `403 forbidden_origin` y `401 unauthorized` según §4. El cambio no publica una edición ni sube su revisión.
- `/admin/directo` resuelve `defaultTournamentId` del listado autenticado al entrar y consulta de nuevo el predeterminado una sola vez si el torneo devuelve un 404 definitivo. La pantalla permite consultar borradores en modo de solo lectura. Las páginas públicas ya no usan solo `current` de `GET /api/tournaments`: `usePublicTournament` resuelve por visitante entre las ediciones publicadas de `{ current, tournaments }` con la precedencia de `BUSINESS_RULES.md` §1 (`?torneo=`, `localStorage` y `current`), aplica la regla de no fijar `current` y valida la selección solo cuando llega la lista. La API pública no cambia; `/directo` mantiene `useCurrentTournament` y sigue siempre `current`, y no se añade polling de la selección.
- Se conservan los códigos de error JSON habituales. Mensajes de interfaz previstos: «Selecciona un torneo válido.» (`invalid_request`), «El torneo ya no está disponible.» (`not_found`), «La sesión ha caducado. Vuelve a iniciar sesión.» (`unauthorized`) y «No se pudo confirmar el cambio. Actualiza la lista antes de volver a intentarlo.» (`forbidden_origin` o fallo sin confirmar).

### Límites de validación de torneos

Los campos de la API usan camelCase, igual que las propiedades de `server/database/schema.ts`. Los esquemas Zod son estrictos y rechazan claves desconocidas: `id`, `revision`, `createdAt`, `updatedAt` y `coverImagePath` no se pueden establecer desde la API. Límites:

- `name`: obligatorio, recortado, 1–100 caracteres.
- `editionLabel`, `location`, `championName` y `runnerUpName`: hasta 100 caracteres; `notes`: hasta 2000. Son opcionales y anulables; una cadena vacía o solo espacios se guarda como `NULL`.
- `year`: entero 1900–2200; `date`: `YYYY-MM-DD` con fecha real; `startTime`: `HH:MM` entre `00:00` y `23:59`; `articleUrl`: URL `http` o `https` de hasta 500 caracteres.
- `pointsWin`, `pointsDraw` y `pointsLoss`: enteros 0–20 (por defecto 3, 1 y 0).
- `tiebreakers`: lista no vacía, sin repetidos, con los criterios de `DATABASE.md` §5 y `manual` como último elemento (obligatorio en create/update; por defecto la lista completa en su orden). Las listas guardadas antiguas sin `manual` siguen siendo legibles.
- `qualifiersPerGroup`: entero 1–16 (por defecto 1); `thirdPlaceMatch`: booleano (por defecto `false`); `knockoutStart`: `quarterfinal` o `semifinal` (por defecto `semifinal`).
- Duraciones por fase: enteros 1–240 minutos o `NULL`; `breakBetweenMin`: entero 0–120 (por defecto 0).

### Duplicar torneo como plantilla

- `POST /api/admin/tournaments/:id/duplicate` crea una edición nueva a partir de otra existente. La guardia de administración aplica `Cache-Control: no-store`, `403 forbidden_origin` y `401 unauthorized`. El orden de comprobación es: guardia, id (`400 invalid_id`), cuerpo (`400 invalid_request` con `issues`) y existencia del torneo origen (`404 not_found`). Cualquier estado del origen (`draft`, `in_progress` o `finished`) es válido; no hay `409`. Responde `201` con el `TournamentDto` de la nueva edición.
- Cuerpo estricto con `tournamentDuplicateSchema`: `{ name, date? }`. `name` es obligatorio, se recorta y admite 1–100 caracteres; `date` es opcional, fecha real `YYYY-MM-DD` o `null` (omitirlo equivale a `null`). Rechaza claves desconocidas: no se pueden enviar `status`, campos de configuración, `id`, grupos ni ninguna otra propiedad.
- `duplicateTournament(db, sourceId, input)` en `server/services/tournaments.ts` ejecuta en una única transacción SQLite `IMMEDIATE` la lectura del origen, la inserción de la nueva edición y la de sus grupos; cualquier fallo revierte todo. La inserción usa una lista blanca explícita de columnas (sin propagar la fila origen ni llamar a `createTournament`). Copia hora de inicio, lugar, puntuación, `tiebreakers` con su valor almacenado literal, clasificados por grupo, partido por el tercer puesto, primera ronda de eliminatorias, las cinco duraciones y la pausa entre partidos. El nombre y la fecha salen del cuerpo; la nueva edición siempre es `draft`, con `completeness` por defecto, `edition_label`, `notes`, `cover_image_path`, `article_url`, `champion_name` y `runner_up_name` nulos, estado de la pantalla de TV por defecto y `revision` 0. El `year` se deriva de la fecha recibida (nulo si no hay fecha) y este es el único lugar donde el año se deriva de la fecha. Los grupos se leen ordenados por `sort_order` e `id` y se insertan vacíos con el mismo nombre y `sort_order` y un id nuevo.
- Nunca se copian equipos, jugadores, partidos, resultados, decisiones manuales de desempate, calendario, campeón, subcampeón, carátula, URL de noticia ni estado de la pantalla de TV. Nunca se lee ni escribe `tournament_settings`; la selección explícita no cambia y la nueva edición, al ser borrador, no aparece en la lista pública ni en el torneo actual público. El torneo origen, su revisión, grupos, equipos, jugadores y partidos no se modifican.
- Sin cambios de esquema ni migración: todas las columnas necesarias ya existen.

### Límites de validación de equipos y jugadores

Se añaden `server/validation/shirt-colors.ts`, `server/validation/team.ts` y `server/services/teams.ts`. Los esquemas son estrictos y rechazan claves desconocidas:

- `name`: obligatorio, recortado, 1–60 caracteres.
- `shirtColor`: `NULL` o uno de los 14 hexadecimales `#RRGGBB` de la lista cerrada de `DATABASE.md` §9; se normaliza a mayúsculas y una cadena vacía se guarda como `NULL`.
- `cycle`: hasta 80 caracteres; `captainEmail`: hasta 254 caracteres y email válido. Ambos son opcionales y anulables; una cadena vacía o solo espacios se guarda como `NULL`.
- Plantilla: máximo 12 jugadores contando al capitán; nombres de 1–60 caracteres, sin duplicados ignorando mayúsculas y espacios repetidos. El capitán se guarda primero (`sort_order = 0`) y el resto desde `1`.
- La actualización es parcial y exige al menos un campo.
- `groupId`, `badgePath` y `tiebreakOverride` no se aceptan en el alta ni en la edición del equipo; `badgePath` solo lo modifican los endpoints de escudo.
- `captainEmail` solo aparece en los DTOs de administración; los DTOs públicos lo omiten junto con `tiebreakOverride`.
- `createTeam` con plantilla es atómico: si falla la inserción de los jugadores, no queda el equipo.

### Equipos y plantillas

- DTOs: `TeamSummaryDto` para las listas (`id`, `tournamentId`, `name`, `shirtColor`, `cycle`, `badgePath`, `groupId` y `playerCount`), `TeamDto` para el detalle de administración (equipo completo con `captainEmail`, `tiebreakOverride` y `players`) y `PublicTeamDto`, que omite `captainEmail` y `tiebreakOverride`. `TeamPlayerDto` contiene `id`, `name`, `isCaptain` y `sortOrder`.
- Privacidad: `captainEmail` y `tiebreakOverride` solo aparecen en las respuestas de administración. Las listas públicas y de administración devuelven `{ teams }`.
- `POST /api/admin/tournaments/:id/teams` acepta un `roster` opcional (`{ captain, players }`); si se envía, el equipo y su plantilla se crean en la misma transacción. Omitir `roster` equivale a "sin plantilla"; `roster: null` es inválido.
- `PUT /api/admin/tournaments/:id/teams/:teamId/roster` sustituye la plantilla completa. El capitán se guarda primero (`sortOrder = 0`) y el resto desde `1`; el máximo es 12 jugadores contando al capitán. `{ "captain": null, "players": [] }` vacía la plantilla.
- Errores: `not_found` → `404 not_found`; `duplicate_name` → `409 duplicate_name`; `has_matches` → `409 team_has_matches`; validación → `400 invalid_request`. El orden es ids, cuerpo y existencia del recurso: un id inválido responde `invalid_id` aunque el cuerpo también sea inválido, y un cuerpo inválido responde `invalid_request` aunque el equipo o el torneo no existan.
- `DELETE /api/admin/tournaments/:id/teams/:teamId` responde `200 { ok: true }` y borra en cascada la plantilla; no permite borrar un equipo con partidos.

### Escudos de equipo (ADR-030, ADR-031)

Se añaden `server/services/team-crests.ts`, `server/utils/crest-image.ts`, `server/utils/team-crest.ts`, `server/utils/team-crest-http.ts` y los endpoints de administración y público. El escudo pertenece a un equipo de un único torneo: no se comparte entre ediciones y duplicar un torneo no copia escudos porque no copia equipos.

- **Almacenamiento:** tabla `team_crests` (migración `0003`): `team_id` es la clave primaria (un solo escudo vigente por equipo), `tournament_id`, `content_hash` (primeros 16 caracteres hexadecimales del SHA-256 de los bytes WebP almacenados), `data` BLOB con el WebP, `updated_at`; FK compuesta `(tournament_id, team_id) → teams(tournament_id, id)` con `ON DELETE CASCADE` e índice por `tournament_id`. Las copias de SQLite incluyen los escudos; no hay archivos de escudos subidos fuera de la base ni directorio `UPLOADS_DIR`.
- **Ámbito y acceso:** el torneo y el equipo deben existir y pertenecer el uno al otro; un equipo de otro torneo responde `404 not_found`. Administración aplica la guardia habitual (`403 forbidden_origin` antes de `401 unauthorized`, `Cache-Control: no-store`). Los endpoints funcionan en cualquier estado del torneo, también en borradores y ediciones finalizadas. La ruta pública sirve también escudos de borradores mediante la URL con huella.
- **Subida (`PUT .../crest`):** cuerpo binario crudo, sin `multipart`. Exige `Content-Length` numérico (si falta o se supera el límite responde `413 image_too_large`) y `Content-Type` `image/png`, `image/jpeg` o `image/webp`; el tipo real se verifica por bytes mágicos y debe coincidir con el declarado (SVG, GIF y demás se rechazan con `415 unsupported_image_type`). Límite de entrada de 2 MiB y 4096 px por lado. `sharp@0.35.6` se carga de forma diferida; se rechazan imágenes animadas, se aplica la rotación EXIF, se ajusta la imagen sin ampliarla dentro de 768 × 768 y se recodifica a WebP calidad 85 sin metadatos. Un fallo de decodificación o unas dimensiones no válidas responden `400 invalid_image`; si falta `sharp` o su binario nativo, `503 crest_processing_unavailable` sin afectar al resto de la aplicación.
- **Resultado y revisión:** tras una subida o sustitución real se guarda la fila, se fija `teams.badge_path` a `/api/tournaments/<tournamentId>/crests/<teamId>-<hash>.webp` y se sube `tournaments.revision` una vez en la misma transacción `IMMEDIATE`. Una resubida idéntica (misma huella y mismo `badgePath`) es un no-op y no sube la revisión. `DELETE` borra la fila; si `badge_path` era una URL subida la pone a `NULL`, pero un valor heredado `/escudos/<slug>.webp` no se toca (ya no resuelve a imagen y muestra iniciales, ADR-031). Quitar sin escudo subido es un no-op sin subida de revisión. Ambos endpoints devuelven el `TeamDto` resultante.
- **URL inmutable y caché:** el nombre público debe cumplir `^([1-9]\d*)-([0-9a-f]{16})\.webp$` y coincidir con el torneo, el equipo y la huella vigente. Se sirve con `Content-Type: image/webp`, `X-Content-Type-Options: nosniff`, `Content-Security-Policy: default-src 'none'; sandbox`, `Cache-Control: public, max-age=31536000, immutable` y `ETag` `"<hash>"`, con `304` si `If-None-Match` coincide. Un archivo inexistente o con huella antigua responde `404 not_found` con `no-store`. Sustituir el escudo cambia la URL.
- **`badgePath` y respaldo:** `TeamBadge` usa como imagen solo `badgePath` si no está vacío (la URL inmutable de un escudo subido; un valor heredado `/escudos/<slug>.webp` se pasa tal cual y, al no existir, falla la carga). Si falta `badgePath` no hay imagen y, igual que cuando falla la URL, se muestran las iniciales con el color de camiseta. No hay carpeta estática `public/escudos` ni respaldo por nombre (ADR-031). Las pantallas públicas y de TV no necesitan cambios: leen `badgePath`.

### Importación CSV de equipos

- Ambos `POST` reciben JSON estricto `{ csv: string, firstWordOnly: boolean }`, requieren sesión y `Origin` válido y responden con `Cache-Control: no-store`. Admiten torneos en borrador. El CSV usa comas y UTF-8 (BOM opcional), con un máximo de 256 KiB y 100 equipos. No se aceptan caracteres de sustitución (`U+FFFD`).
- El servidor exige `Content-Length` en la petición JSON para comprobar el límite de 2 MiB antes de leer el cuerpo. Apache debe reenviar la petición con una longitud conocida hacia Nitro. Antes del primer uso con datos reales hay que ensayar detrás de Apache con datos ficticios y comprobar que no se guardan cuerpos ni vistas previas en disco ni se registran en logs o sistemas de monitorización.
- La vista previa devuelve `{ counts, teams, errors, warnings, changes }`. Los problemas de validación del CSV se incluyen en el `200`; los errores HTTP devuelven un código, y el endpoint añade un mensaje fijo en español. Los errores de la guardia conservan `{ error }`. Las ubicaciones de la vista previa usan fila física, equipo y columna cuando proceden; no se devuelven correos ni se interpolan datos de la petición en errores HTTP.
- Cada aplicación vuelve a validar el archivo y los nombres existentes dentro de una transacción SQLite `IMMEDIATE`; no guarda una sesión de vista previa. Nunca sobrescribe equipos ni plantillas existentes. No hay ficheros temporales, subida persistente ni copia automática por importación web (ADR-022).

### Límites de validación de grupos y sorteo

Se añaden `server/validation/group.ts`, `server/services/groups.ts` y el algoritmo puro `server/utils/draw.ts`, que no accede a la base de datos. Los esquemas son estrictos y rechazan claves desconocidas:

- `name`: obligatorio, recortado y con los espacios internos colapsados; 1–40 caracteres.
- `groupId`: entero positivo seguro o `null` para desasignar un equipo.
- `drawApplySchema`: lista `assignments` de `{ groupId, teamIds }`. Cada `groupId` aparece como máximo una vez y cada `teamId` como máximo una vez dentro de un grupo o entre grupos. `teamIds` puede estar vacío y `assignments: []` se acepta estructuralmente; `applyDraw` decide si es válido para el estado del torneo.
- Los mensajes de validación no interpolan los valores recibidos.

### Grupos y sorteo

- DTOs: `GroupTeamDto` (`id`, `name`, `shirtColor`, `badgePath`), `GroupDto` (`id`, `tournamentId`, `name`, `sortOrder`, `teams`) y `GroupListDto` (`groups`, `unassignedTeams`).
- `listGroups` ordena los grupos por `sortOrder` e `id`, los equipos por nombre e `id`, y devuelve aparte los equipos sin grupo.
- El nombre de grupo es único por torneo sin distinguir mayúsculas ni espacios repetidos. La comprobación se hace en la aplicación; además se captura la `UNIQUE` de SQLite.
- `createGroup` usa `max(sort_order) + 1`; los huecos que deja un borrado no se reutilizan. `renameGroup` solo cambia el nombre.
- `deleteGroup` desasigna sus equipos y borra el grupo en una transacción; si hay partidos de ese grupo responde `has_matches` sin tocar nada.
- `assignTeamToGroup` distingue `team_not_found` y `group_not_found`; si el equipo tiene partidos de fase de grupos, solo permite mantener el mismo grupo. Asignar el mismo grupo es idempotente.
- `applyDraw` aplica un reparto completo en una transacción: valida que todos los grupos y equipos pertenecen al torneo, que cada equipo aparece exactamente una vez y que no hay partidos de fase de grupos (`matches_exist`). Los grupos omitidos quedan vacíos. Es todo o nada.
- `drawGroups` reparte los equipos con tamaños que difieren como máximo en 1 (los grupos con un equipo más son los primeros de `groupIds`), con Fisher–Yates y `crypto.randomInt` por defecto. No muta las entradas. Sin equipos o sin grupos lanza un error claro. El sorteo no guarda nada: solo calcula la vista previa; guardar es `applyDraw` con lo que el cliente confirme.
- Endpoints: `GET /api/tournaments/:id/groups` es público y devuelve `GroupListDto`; los borradores se ocultan con el mismo `404 not_found` que un torneo inexistente. En administración, `GET`/`POST /api/admin/tournaments/:id/groups`, `PATCH`/`DELETE .../groups/:groupId` y `PUT .../teams/:teamId/group` gestionan grupos y asignaciones sin restricciones por estado del torneo. El orden de comprobación es ids, cuerpo y existencia del recurso: un id inválido responde `invalid_id` aunque el cuerpo también sea inválido, y un cuerpo inválido responde `invalid_request` aunque el torneo, el grupo o el equipo no existan. La asignación comprueba el torneo después de validar el cuerpo y distingue `team_not_found` y `group_not_found` (ambos `404`).
- Sorteo: `POST .../groups/draw/preview` no lee el cuerpo, comprueba los ids, el torneo (`404 not_found`), los grupos (`409 no_groups`), los equipos (`409 no_teams`) y los partidos de fase de grupos (`409 matches_exist`), y reparte todos los equipos del torneo (en el orden de `listTeams`) entre todos los grupos (en el orden de `listGroups`) sin persistir nada. `POST .../groups/draw` valida `drawApplySchema` y aplica el reparto completo en una transacción: todos los equipos del torneo deben aparecer exactamente una vez (si falta alguno, `409 teams_missing`), los grupos omitidos quedan vacíos y no se permite si hay partidos de fase de grupos (`409 matches_exist`). Un grupo o equipo ajeno o inexistente responde `400 group_not_found` o `400 team_not_found`; los repetidos, `400 group_repeated` o `400 team_repeated`.
- Ningún endpoint de grupos modifica `tournaments.revision` ni aplica bloqueo optimista entre la vista previa y la aplicación.
- Sin cambios de esquema: todas las columnas y restricciones necesarias ya existen.

### Calendario de fase de grupos

Se añaden `server/utils/round-robin.ts` y `server/utils/schedule-times.ts` como utilidades puras, y `server/services/calendar.ts` para el acceso a datos. Los endpoints públicos y de administración exponen el listado de partidos y la generación y borrado del calendario de grupo.

- `generateRoundRobinRounds(teamIds)` usa el método de rotación (círculo) y conserva el orden de los equipos recibido. Con un número impar de equipos añade un descanso por jornada. Lanza un error claro con menos de dos equipos o con ids repetidos.
- El local/visitante se decide de forma determinista orientando las aristas del grafo completo con un circuito euleriano de Hierholzer (empezando por el índice 0 y tomando siempre el vecino menor sin usar). Con un número impar de equipos todos acaban con el mismo número de partidos como local y como visitante; con un número par la diferencia es como máximo uno.
- `interleaveGroupRounds` entrelaza las jornadas de los grupos ya ordenados: para cada jornada y cada "slot" de partido recorre los grupos en orden. Así todos los grupos avanzan a la vez (`A1, B1, C1, D1, A2, B2, C2, D2…`). `generateGroupStageSchedule` es el envoltorio que calcula las rondas de cada grupo y las entrelaza.
- `generateGroupCalendar(db, tournamentId)` comprueba las precondiciones en este orden: `tournament_not_found`, `no_groups`, `unassigned_teams` (algún equipo del torneo sin grupo), `group_too_small` (algún grupo, incluido uno vacío, con menos de dos equipos), `matches_started` (algún partido de grupo no está `scheduled`) y `knockout_matches_exist` (existe cualquier partido que no sea de grupo). Los equipos de cada grupo se ordenan por `id` ascendente.
- La regla `knockout_matches_exist` rechaza la generación si ya hay eliminatorias, en lugar de renumerar sus `match_order`. El calendario de grupo se calcula y se estiman las horas antes de borrar nada. Después se sustituyen todos los partidos de grupo del torneo en una única transacción, se insertan en bloques de 100 con `stage = 'group'`, `groupId`, `roundNumber`, `matchOrder` correlativo desde 1, equipos, etiquetas nulas, `scheduledAt` estimado y `status = 'scheduled'`, y se sube `tournaments.revision` una sola vez junto con `updated_at`. Regenerar es la misma operación.
- `deleteGroupCalendar(db, tournamentId)` solo borra partidos de grupo y no toca las eliminatorias. Devuelve `tournament_not_found` o `matches_started` si algún partido de grupo no está `scheduled`, y `deleted` con el número de partidos. Solo sube la revisión si el número es mayor que cero.
- `listMatches(db, tournamentId)` devuelve todos los partidos ordenados por `match_order` e `id`. Carga los equipos implicados en una sola consulta con solo `id`, `name`, `shirtColor` y `badgePath`. Un torneo inexistente devuelve `[]`.
- `MatchDto` contiene `id`, `tournamentId`, `stage`, `groupId`, `roundNumber`, `matchOrder`, `homeTeam`, `awayTeam`, `homeLabel`, `awayLabel`, `scheduledAt`, `status`, `homeGoals`, `awayGoals`, `homeFouls` y `awayFouls`. `homeTeam` y `awayTeam` son `MatchTeamDto` (`id`, `name`, `shirtColor`, `badgePath`) o `null`. Todavía no incluye `startedAt` ni `finishedAt`.
- Las horas estimadas son orientativas y editables. Se calculan desde `date`, `start_time`, `duration_group_min` y `break_between_min`, interpretando la fecha y la hora como hora local de pared en la zona `TOURNAMENT_TIMEZONE` (por defecto `Europe/Madrid`, leída en cada generación) y guardando `scheduled_at` como instante UTC. Un retraso real no recalcula automáticamente el resto.
- Resultados de generación: `generated` con `matchCount`, `tournament_not_found`, `no_groups`, `unassigned_teams`, `group_too_small`, `matches_started` y `knockout_matches_exist`. Resultados de borrado: `deleted` con `count`, `tournament_not_found` y `matches_started`.
- `GET /api/tournaments/:id/matches` es público y devuelve `{ matches: MatchDto[] }`; un torneo inexistente o en borrador responde `404 not_found` con el mismo cuerpo. `GET /api/admin/tournaments/:id/matches` devuelve la misma lista sin restricciones por estado, incluidos los borradores, y `404 not_found` si el torneo no existe.
- `POST /api/admin/tournaments/:id/calendar/generate` no lee el cuerpo: cualquier cuerpo se ignora. Comprueba el id (`400 invalid_id`), la existencia del torneo (`404 not_found`) y después las precondiciones del servicio en el orden indicado, que responden `409` con el nombre del estado (`no_groups`, `unassigned_teams`, `group_too_small`, `matches_started`, `knockout_matches_exist`). Si genera o sustituye el calendario responde `200 { ok: true, matchCount }`.
- `DELETE /api/admin/tournaments/:id/calendar` borra solo los partidos de grupo. Comprueba el id (`400 invalid_id`), la existencia del torneo (`404 not_found`) y responde `409 matches_started` si algún partido de grupo no está `scheduled`; si no, `200 { ok: true, count }` (también con `count: 0`). Ninguno de los dos endpoints de calendario restringe el estado del torneo.
- El orden de comprobación general es ids, cuerpo y existencia del recurso. Estos endpoints no leen cuerpo, así que un id inválido responde `invalid_id` antes de comprobar si el torneo existe.
- `scheduledAt` es un instante ISO en UTC (`YYYY-MM-DDTHH:mm:ss.sssZ`). La interfaz debe mostrarlo en la zona horaria del torneo (`TOURNAMENT_TIMEZONE`, por defecto `Europe/Madrid`), no en la del navegador. Las horas son estimadas y editables: un retraso real no recalcula automáticamente el resto del calendario.

### Recálculo de horas sin regenerar el calendario

Se añade `planScheduledTimeRecalculation(matches, timing)` en `server/utils/schedule-times.ts` como utilidad pura, y `previewScheduledTimeRecalculation` / `recalculateScheduledTimes` en `server/services/calendar.ts`. No hay cambio de esquema ni migración, y «Regenerar calendario» conserva exactamente su comportamiento: sigue sustituyendo los partidos de grupo según las reglas anteriores.

- El plan ordena los partidos por `match_order` e `id`. Calcula las horas de la fase de grupos con `estimateScheduledTimes`, reutilizando la misma interpretación de zona horaria y DST que la generación. Los partidos de grupo `live` o `finished` conservan su `scheduled_at`; el ancla de las eliminatorias es el máximo instante efectivo de la fase de grupos (hora nueva de los `scheduled`, hora existente de los iniciados) más `duration_group_min + break_between_min`, como en `generateKnockoutBracket`. Después aplica `estimateSequentialScheduledTimes` con la duración configurada de cada fase (`quarterfinal`, `semifinal`, `third_place`, `final`) y la pausa entre partidos.
- Solo se reescriben horas de partidos `scheduled`. Los ids, emparejamientos, `match_order`, equipos, etiquetas, resultados y estados no cambian; los partidos `live` y `finished` conservan su hora. Las ediciones manuales de hora de un partido `scheduled` se sobrescriben. El estado del torneo no cambia.
- Si falta `date`, `start_time` o `duration_group_min`, tanto la vista previa como la aplicación responden `409 timing_incomplete` sin escribir nada: un horario base incompleto no vacía todas las horas. Si falta la duración de una fase, esa hora y las siguientes quedan `NULL`, igual que en la generación. Un `scheduled_at` conservado inválido de un partido iniciado deja el ancla nula y las horas de eliminatoria quedan `NULL`.
- `previewScheduledTimeRecalculation` no escribe ni sube la revisión. `recalculateScheduledTimes` lee el plan dentro de una transacción SQLite `IMMEDIATE`, actualiza fila a fila solo los partidos `scheduled` cuya hora cambia y llama a `bumpTournamentRevision` una sola vez si `changedCount > 0`; si no hay cambios, conserva la revisión y `updated_at`.
- Recuentos: `matchCount` incluye todos los partidos; `scheduledCount`, los `scheduled`; `changedCount`, los `scheduled` cuya hora nueva difiere; `clearedCount`, los `scheduled` que tenían hora y pasan a `NULL`.
- `GET /api/admin/tournaments/:id/calendar/recalculate` devuelve la vista previa. `POST` no lee el cuerpo (ignora cualquier cuerpo, incluso JSON inválido) y aplica el recálculo. Ambos comprueban el id (`400 invalid_id`), la existencia del torneo (`404 not_found`), la presencia de partidos (`409 no_calendar`, antes de mirar el horario) y el horario base (`409 timing_incomplete`). No existe `matches_started` y el estado del torneo no restringe la operación. La guardia de administración añade `Cache-Control: no-store`, `401 unauthorized` sin sesión y `403 forbidden_origin` en el `POST`.

| Resultado del servicio | HTTP | Código |
|---|---|---|
| `previewed` | `200` | `{ matchCount, scheduledCount, changedCount, clearedCount, revision }` |
| `recalculated` | `200` | `{ ok: true, matchCount, scheduledCount, changedCount, clearedCount, revision }` |
| `tournament_not_found` | `404` | `not_found` |
| `no_calendar` / `timing_incomplete` | `409` | el mismo nombre |

### Eliminatorias

Se añaden `server/utils/knockout.ts` (utilidades puras) y `server/services/knockout.ts` (acceso a datos). **No hay endpoints de lectura nuevos:** `GET /api/tournaments/:id/matches` ya devuelve los partidos de eliminatoria con `stage`, `homeLabel`, `awayLabel` y `homeTeam`/`awayTeam` nulos mientras no se conozcan; `/live` también los incluye en `upcomingMatches`.

- `server/utils/knockout.ts` construye la forma del cuadro (`buildKnockoutBracket`), ordena las cabezas de serie por posición y grupo (`buildKnockoutSeedOrder`), empareja 1-N / 2-(N-1)… (`pairKnockoutSeeds`), formatea las etiquetas y planifica el avance (`planBracketAdvance`). La topología usa `stage` + `id` ascendente; `match_order` es solo presentación. `server/services/knockout.ts` lee la clasificación definitiva, genera, aplica cruces, avanza y borra, siempre en una transacción. `hasKnockoutMatches(db, tournamentId)` indica si existe al menos un partido que no sea de grupo.
- Forma: con `knockout_start = 'quarterfinal'` hay 4 cuartos, 2 semifinales, tercer puesto opcional y final; con `'semifinal'`, 2 semifinales, tercer puesto opcional y final. El cuadro exige exactamente 4 u 8 clasificados; cualquier otro total es `qualifier_count_mismatch`. Los partidos de eliminatoria reciben `round_number = NULL` y `match_order` a continuación del máximo de la fase de grupos.
- Orden de cabezas de serie: por posición y después por grupo. Con 4 grupos × 2 clasificados: A1, B1, C1, D1, A2, B2, C2, D2; los cruces por clasificación son QF1 A1-D2, QF2 B1-C2, QF3 C1-B2, QF4 D1-A2, y las semifinales SF1 A1-B2, SF2 B1-A2. Con 2 grupos × 2 clasificados: SF1 A1-B2, SF2 B1-A2.
- `POST .../knockout/generate` no lee el cuerpo. Comprueba el id (`400 invalid_id`) y después el servicio: `tournament_not_found` (`404 not_found`), `no_groups`, `groups_incomplete`, `unresolved_tie`, `qualifier_count_mismatch` y `matches_started` (`409` con el nombre del estado). Genera o sustituye el cuadro completo y responde `200 { ok: true, matchCount, revision }`. Un empate que cruza el corte bloquea; uno íntegramente dentro o fuera del corte no.
- `PUT .../knockout/pairings` valida primero el id y después el cuerpo con `knockoutPairingsSchema`: `{ mode: 'classification' }` o `{ mode: 'manual', pairings: [{ matchId, homeTeamId, awayTeamId }] }`. Los objetos son estrictos y los ids enteros positivos; la validación exige partidos y equipos no repetidos y local y visitante distintos. Un id inválido responde `invalid_id` aunque el cuerpo también sea inválido; un cuerpo inválido responde `invalid_request` aunque el torneo no exista. El servicio comprueba, en orden: torneo, existencia de cuadro, estructura completa, grupos completos, empate que cruce el corte, número de clasificados, primera ronda `scheduled`, validaciones del modo manual y partidos dependientes. Aplica la primera ronda y deja las etiquetas de las rondas siguientes en una transacción; responde `200 { ok: true, revision }` y sube la revisión siempre que aplica, aunque los equipos sean los mismos.
- `POST .../knockout/advance` no lee el cuerpo. Rellena las rondas siguientes con ganadores/perdedores de los partidos `finished`; es idempotente y responde `200 { ok: true, filledCount, revision }` (con `filledCount: 0` y sin subir revisión si no hay nada que rellenar). No hay cascada automática: reabrir o corregir un partido anterior no toca a los dependientes; un avance posterior repara los `scheduled` y responde `dependent_match_started` si el dependiente ya está `live` o `finished`.
- `DELETE .../knockout` no lee el cuerpo. Borra solo los partidos que no son de grupo, exige que ninguno esté `live` o `finished` y responde `200 { ok: true, count }`; sube la revisión solo si `count > 0`.
- `PATCH /api/admin/tournaments/:id` comprueba el id, el cuerpo y la existencia del torneo y, antes de escribir, si el parche cambia de forma efectiva `knockoutStart`, `thirdPlaceMatch` o `qualifiersPerGroup` y existe al menos un partido de eliminatoria: responde `409 knockout_matches_exist` sin escribir nada. Enviar el mismo valor o cambiar otros campos sigue el comportamiento normal, incluida la regla de revisión de la fase 9. Tampoco valida transiciones de `status`: acepta cualquier valor del enum desde cualquier estado sin comprobar la final ni los partidos pendientes; un cambio de estado no sube la revisión ni llega al polling público de `/live`, que ve el nuevo estado en la siguiente carga del listado.
- `POST .../calendar/generate` mantiene la regla existente: si hay partidos de grupo no `scheduled` responde `matches_started`; solo si no los hay comprueba `knockout_matches_exist`. Es decir, `matches_started` tiene prioridad. El cuadro también se rechaza con `matches_started` si algún partido de eliminatoria ya no está `scheduled`.

En los cuatro endpoints, un id inválido responde `400 invalid_id` antes de leer el cuerpo o llamar al servicio. `PUT .../pairings` añade `400 invalid_request` si el cuerpo no pasa `knockoutPairingsSchema`. Las tablas siguientes recogen el resto de resultados.

**Generar el cuadro**

| Resultado del servicio | HTTP | Código |
|---|---|---|
| `generated` | `200` | `{ ok: true, matchCount, revision }` |
| `tournament_not_found` | `404` | `not_found` |
| `no_groups` / `groups_incomplete` / `unresolved_tie` / `qualifier_count_mismatch` / `matches_started` | `409` | el mismo nombre |

**Aplicar cruces**

| Resultado del servicio | HTTP | Código |
|---|---|---|
| `applied` | `200` | `{ ok: true, revision }` |
| `tournament_not_found` | `404` | `not_found` |
| `match_not_found` / `team_not_found` | `404` | el mismo nombre |
| `pairings_mismatch` / `match_not_first_round` | `400` | el mismo nombre |
| `team_repeated` / `same_team` | `400` | el mismo nombre (defensivo: la validación ya los rechaza como `invalid_request`) |
| `no_knockout_matches` / `bracket_incomplete` / `groups_incomplete` / `unresolved_tie` / `qualifier_count_mismatch` / `matches_started` / `team_not_qualified` / `dependent_match_started` | `409` | el mismo nombre |

**Avanzar el cuadro**

| Resultado del servicio | HTTP | Código |
|---|---|---|
| `advanced` | `200` | `{ ok: true, filledCount, revision }` |
| `tournament_not_found` | `404` | `not_found` |
| `no_knockout_matches` / `bracket_incomplete` / `round_incomplete` / `dependent_match_started` | `409` | el mismo nombre |

**Borrar el cuadro**

| Resultado del servicio | HTTP | Código |
|---|---|---|
| `deleted` | `200` | `{ ok: true, count }` |
| `tournament_not_found` | `404` | `not_found` |
| `matches_started` | `409` | `matches_started` |

### Límites de validación de la edición manual

Se añade `server/validation/match.ts` con esquemas estrictos que rechazan claves desconocidas. Los mensajes de validación no interpolan los valores recibidos.

- `scheduledAt`: instante ISO en UTC canónico con milisegundos (`YYYY-MM-DDTHH:mm:ss.sssZ`) o `null` para dejarlo sin hora.
- `homeTeamId` y `awayTeamId`: enteros positivos o `null`; el cuerpo debe incluir al menos un campo.
- `homeLabel` y `awayLabel`: 1–40 caracteres tras recortar y colapsar los espacios internos; una cadena vacía o solo espacios se guarda como `null`.
- `matchIds`: lista no vacía, sin ids repetidos y con enteros positivos.
- `deltaMinutes`: entero distinto de cero entre −720 y 720.

### Edición manual de partidos

Se añade `server/services/match-editing.ts` para editar partidos ya generados. Solo se pueden editar partidos `scheduled`; un partido `live` o `finished` responde `match_not_editable` y se corrige con las herramientas de directo de la fase 9.

- `updateMatch(db, tournamentId, matchId, input)` actualiza de forma parcial `scheduledAt`, `homeTeamId`, `awayTeamId`, `homeLabel` y `awayLabel`. Devuelve `updated` con el `MatchDto` resultante, `tournament_not_found`, `match_not_found`, `match_not_editable`, `team_not_found`, `team_not_in_group`, `same_team` o `teams_required`.
- En partidos de grupo ambos equipos deben existir, ser distintos y pertenecer al grupo del partido; no se puede dejar un partido de grupo sin alguno de sus equipos (`teams_required`). En eliminatorias los equipos pueden ser `null` y no se exige que pertenezcan a un grupo; local y visitante nunca pueden coincidir (`same_team`). Un equipo de otro torneo responde `team_not_found`.
- `reorderMatches(db, tournamentId, input)` recibe la lista completa de `matchIds` del torneo en el orden deseado. Si falta, sobra o no pertenece al torneo algún id, responde `ids_mismatch`; si un partido `live` o `finished` cambia de posición, responde `started_match_moved`. Los partidos no `scheduled` conservan su `match_order` y los `scheduled` se renumeran 1..N. La actualización es atómica en dos fases (desplaza todos los órdenes y luego asigna 1..N) para no violar `UNIQUE (tournament_id, match_order)`. Devuelve `reordered`, `tournament_not_found`, `ids_mismatch` o `started_match_moved`.
- `shiftScheduledTimes(db, tournamentId, input)` toma `fromMatchId` como pivote y suma `deltaMinutes` a `scheduled_at` de los partidos `scheduled` con hora no nula cuyo `match_order` es mayor o igual que el del pivote. Los partidos `live`/`finished` y los que tienen `scheduled_at = NULL` se omiten y no cuentan en `shiftedCount`; el pivote puede ser un partido sin hora. Devuelve `shifted` con `shiftedCount`, `tournament_not_found` o `match_not_found`.
- Cada operación correcta sube `tournaments.revision` exactamente una vez y actualiza `updated_at`, también cuando el resultado no cambia nada (mismo orden, cero partidos desplazados o un `PATCH` con los mismos valores). Los errores no modifican nada.

| Resultado del servicio | HTTP |
|---|---|
| `updated` | `200` con `MatchDto` |
| `reordered` / `shifted` | `200 { ok: true }` / `200 { ok: true, shiftedCount }` |
| `tournament_not_found` / `match_not_found` en `updateMatch` | `404 not_found` |
| `match_not_found` en `shiftScheduledTimes` (pivote del cuerpo) | `400 match_not_found` |
| `match_not_editable` | `409 match_not_editable` |
| `team_not_found` / `team_not_in_group` / `same_team` / `teams_required` | `400` con el mismo nombre |
| `ids_mismatch` | `400 ids_mismatch` |
| `started_match_moved` | `409 started_match_moved` |

El orden de comprobación es ids de ruta, cuerpo y existencia del recurso. `PATCH` valida primero `:id` y `:matchId`, después el cuerpo con `matchUpdateSchema` y solo entonces llama al servicio. `PUT .../order` y `POST .../shift` validan `:id` y el cuerpo antes de comprobar el torneo o el pivote, de modo que un cuerpo inválido responde `invalid_request` aunque el torneo no exista. Las rutas estáticas `order` y `shift` tienen prioridad sobre `:matchId`; por eso `PATCH /matches/order` y `PATCH /matches/shift` responden `invalid_id` (los atiende el handler de `:matchId`), mientras que `PUT /matches/order` y `POST /matches/shift` llegan a sus handlers.

### Límites de validación del directo

Se añaden `server/validation/match-live.ts`, `server/validation/tiebreak.ts`, `server/validation/tv-display.ts` y `server/validation/query.ts`. Los cuerpos son estrictos y rechazan claves desconocidas; la query no es estricta y descarta los parámetros que no usa. Los mensajes de validación no repiten los valores inválidos, salvo la clave desconocida de un cuerpo estricto, que se repite truncada.

- Contadores (`matchCounterAdjustmentSchema`): `counter` es `goals` o `fouls`, `side` es `home` o `away` y `delta` es exactamente `1` o `-1`.
- Decisión manual (`tiebreakDecisionSchema`): `teamId` es un entero positivo.
- Pantalla de TV (`tvDisplayStateSchema`): objeto estricto con `mode` (`full`, `split` o `champion`), `panel` (`standings` o `upcoming`) y `showNextMatchPopup` (booleano). Los tres campos son obligatorios porque el `PUT` es un reemplazo completo. El servidor no comprueba que exista un campeón derivable al aceptar `champion`.
- Query de `GET /api/tournaments/:id/live`: `since` opcional, cadena de dígitos sin signo ni ceros a la izquierda que quepa en un entero seguro (se convierte a número). Ausente, menor o mayor que la revisión devuelve el estado completo; igual devuelve `{ changed: false }`; un valor inválido o repetido (`?since=1&since=2`) responde `400 invalid_request`.
- Query de `GET .../standings` (pública y de administración): `provisional` opcional, exactamente `true` o `false`; ausente equivale a `false`. Cualquier otro valor responde `400 invalid_request`.

### Control en directo

Se añade `server/services/match-live.ts`. El estado del partido avanza `scheduled → live → finished`, con estas operaciones sin cuerpo (cualquier cuerpo se ignora):

- `start`: exige partido `scheduled`, ambos equipos presentes y que no haya otro partido `live` en el torneo. Marca `started_at`, limpia `finished_at` y no toca los contadores.
- `finish`: exige partido `live`. En cualquier eliminatoria (`quarterfinal`, `semifinal`, `third_place` o `final`) rechaza el empate; los penaltis se anotan como marcador normal no empatado. Marca `finished_at`.
- `unstart`: exige partido `live`; vuelve a `scheduled` y resetea los cuatro contadores y `started_at`/`finished_at`.
- `reopen`: exige partido `finished` y que no haya otro `live`; vuelve a `live` conservando marcador y `started_at`, y limpia `finished_at`.
- `counters`: exige partido `live`. Aplica `delta` de forma atómica y nunca baja de 0. Si un decremento se aplica sobre un contador ya en 0, la operación es correcta pero no escribe ni sube la revisión: responde `changed: false` con el partido sin cambios.
- `start` y `reopen` también capturan la `UNIQUE` parcial de SQLite que impide dos partidos `live`, de modo que una carrera entre dos peticiones devuelve `another_match_live`.

Todas las respuestas correctas incluyen `match` (`MatchDto`) y la `revision` del torneo recargada después de la escritura; los contadores añaden `changed`. Solo hay un partido `live` por torneo (índice único parcial de `DATABASE.md` §3.5).

| Resultado del servicio | HTTP | Código |
|---|---|---|
| `started` / `finished` / `reopened` / `unstarted` | `200` | `{ match, revision }` |
| `adjusted` | `200` | `{ match, revision, changed }` |
| `tournament_not_found` / `match_not_found` | `404` | `not_found` |
| `match_not_scheduled` (`start`) | `409` | `match_not_scheduled` |
| `teams_missing` (`start`) | `409` | `teams_missing` |
| `another_match_live` (`start`/`reopen`) | `409` | `another_match_live` |
| `match_not_live` (`finish`/`counters`/`unstart`) | `409` | `match_not_live` |
| `match_not_finished` (`reopen`) | `409` | `match_not_finished` |
| `knockout_draw` (`finish`) | `409` | `knockout_draw` |

### Protocolo de polling

- `GET /api/tournaments/:id/live` devuelve el estado completo: `revision`, `liveMatch` (`MatchDto` o `null`), `upcomingMatches` (hasta dos partidos `scheduled` en orden de `match_order` e `id`) y `display`.
- Si `since` coincide con la revisión actual, responde `{ changed: false }` sin recalcular el estado. Ausente, menor o mayor que la revisión devuelve el estado completo.
- Un borrador se oculta con el mismo `404 not_found` que un torneo inexistente; el polling no recibe `{ changed: false }` en ese caso.
- El cliente debe conservar los últimos datos ante cualquier fallo (400, 404, 5xx o red), mostrar un indicador discreto de "sin conexión" y reintentar tras 6, 12, 24 y luego 30 s entre fallos consecutivos. Toda respuesta correcta restablece los 3 s. El polling se pausa mientras la pestaña está oculta. Una pantalla de TV nunca queda en blanco.
- La comprobación de `since` ocurre después de validar el id y la query y de ocultar los borradores.

### Clasificación

`getTournamentStandings(db, tournamentId, { provisional })` lee el torneo, sus grupos, equipos y partidos de grupo, y calcula la tabla con `computeStandingsWithTies`. No guarda nada. DTO:

- `TournamentStandingsDto`: `{ revision, groups }`.
- `GroupStandingsDto`: `id`, `name`, `rows`, `unresolvedTies` (`{ teamIds }[]`), `complete` y `needsManualDecision`.
- `StandingsRowDto`: `position`, `team` (`id`, `name`, `shirtColor`, `badgePath`), `played`, `won`, `drawn`, `lost`, `goalsFor`, `goalsAgainst`, `goalDifference`, `points`, `fouls`, `qualifies` y `unresolvedTie`.

Reglas del DTO:

- **Provisional vs definitiva:** la definitiva cuenta solo partidos `finished`; `provisional=true` añade además el partido `live` con su marcador actual. Los partidos de eliminatoria nunca cuentan.
- **`complete`:** el grupo tiene al menos un partido de grupo y todos están `finished`. Un grupo sin partidos no es completo.
- **`needsManualDecision`:** `complete` y algún empate sin resolver cruza el corte de clasificación (hay equipos del empate dentro y fuera de los `qualifiersPerGroup` primeros puestos). No significa que la API exija decidir ese empate: el servicio acepta cualquier empate sin resolver de un grupo completo.
- **`qualifies` es posicional:** `position <= qualifiersPerGroup`. Las posiciones son 1..N aunque el empate siga sin resolver; dentro de un empate el orden de presentación es por `team_id`. Por eso el aviso de decisión manual se basa en el corte, no en `qualifies` de un equipo concreto.
- **`unresolvedTies`:** solo incluye empates en los que al menos un equipo ha jugado algún partido contado; al inicio, con 0 partidos, no se marcan. En provisional, el partido `live` ya cuenta como jugado.
- Los grupos se ordenan por `sort_order` e `id`.
- **Privacidad:** el DTO de equipo solo tiene `id`, `name`, `shirtColor` y `badgePath`; nunca incluye `captainEmail`, `tiebreakOverride` ni `notes`. La clasificación pública oculta los borradores con `404 not_found`; la de administración los incluye.

### Estado de la pantalla de TV

- Se guarda en `tournaments.tv_display_state` (TEXT NOT NULL) como JSON y se valida al leer con `tvDisplayStateSchema`.
- Forma: `{ mode: 'full' | 'split' | 'champion', panel: 'standings' | 'upcoming', showNextMatchPopup: boolean }`. Por defecto: `{ "mode": "full", "panel": "standings", "showNextMatchPopup": false }`. El modo `champion` se acepta mediante la validación de la aplicación (ADR-029), sin migración, sin `CHECK` en la base de datos y sin cambiar el valor por defecto.
- `GET /api/admin/tournaments/:id/display` devuelve `{ display, revision }`.
- `PUT /api/admin/tournaments/:id/display` reemplaza el estado completo (los tres campos son obligatorios, con `mode` en el enum de arriba) y devuelve `{ display, revision }`. No hay endpoint nuevo: el cuerpo solo se valida con `tvDisplayStateSchema` y no se comprueba en el servidor que exista un campeón derivable. Si el estado enviado es idéntico al guardado no escribe ni sube la revisión; la respuesta sigue siendo `200` con la revisión actual. Las reglas de revisión no cambian con `champion`: solo un cambio real del estado sube `tournaments.revision`.
- El estado es único por torneo y lo comparten todas las pestañas de TV y el panel de administración. La respuesta pública `GET /api/tournaments/:id/live` lo expone como `display`, así que un cambio llega a todas las pantallas por el polling normal.
- La selección de vista vive en `app/utils/tv-view.ts` (`selectTvView`): si hay un partido `live`, ese partido siempre tiene prioridad y con modo `champion` se muestra como `full`; sin partido en directo y con modo `champion` y un campeón derivable, se muestra la vista `champion`; sin campeón derivable (o con otro modo) se cae a la vista de espera o al próximo partido, nunca a una pantalla en blanco.
- El campeón de la TV se deriva solo de la única final (`stage = 'final'`, `finished`, ambos equipos presentes y marcador no empatado) con `deriveTvChampion`, con independencia de `tournaments.status` y de los campos manuales `championName`/`runnerUpName`, consistente con ADR-027 y ADR-029. Reabrir la final oculta la pantalla; finalizarla de nuevo la recupera mientras el modo siga en `champion`.

### Revisión del torneo

`tournaments.revision` invalida las respuestas cacheadas del polling. Cada subida ocurre en la misma transacción que la escritura y actualiza también `updated_at`.

Suben la revisión:

- Control en directo: `start`, `finish`, `reopen`, `unstart` y cualquier cambio real de contador.
- Decisiones manuales de empate: elegir un ganador; borrar las decisiones de un grupo solo si había alguna (`count > 0`).
- Estado de la pantalla de TV: solo si el estado cambia.
- Calendario: generar o regenerar siempre; borrar el calendario de grupo solo si había partidos.
- Eliminatorias: generar o regenerar el cuadro siempre que la operación sea correcta; aplicar cruces siempre que se aplican, aunque los equipos sean los mismos; avanzar solo si rellena algún partido (`filledCount > 0`); borrar el cuadro solo si había partidos (`count > 0`).
- Edición manual de partidos de la fase 8: toda operación correcta, aunque no cambie nada (mismo orden, cero desplazamientos o un `PATCH` con los mismos valores). Es una diferencia deliberada con el display.
- Escudos: una subida real, una sustitución o un borrado con escudo subido, una vez en la misma transacción. Una resubida idéntica y un borrado sin escudo subido son no-ops y no suben la revisión.
- `PATCH /api/admin/tournaments/:id`: solo si cambia de forma efectiva `pointsWin`, `pointsDraw`, `pointsLoss`, `tiebreakers` o `qualifiersPerGroup`. Los tiebreakers se comparan como listas ya parseadas, no como texto JSON. Si hay cuadro y el parche cambia de forma efectiva `knockoutStart`, `thirdPlaceMatch` o `qualifiersPerGroup`, se rechaza con `knockout_matches_exist` y no sube nada.

Nunca la suben:

- El resto de campos del torneo: `name`, `editionLabel`, `year`, `date`, `startTime`, `location`, `notes`, `articleUrl`, `status`, `completeness`, `championName`, `runnerUpName`, `thirdPlaceMatch`, `knockoutStart`, duraciones y `breakBetweenMin`. No afectan a la clasificación ni al estado en directo; `updatedAt` sí cambia en cualquier `PATCH` real que no sea rechazado por el cuadro.
- Un `PATCH` rechazado por el cuadro: no escribe nada, así que no cambia `updatedAt` ni la revisión.
- La gestión de equipos, jugadores, grupos, asignaciones y sorteo (los escudos se rigen por la regla anterior).
- Crear o borrar un torneo (la fila nace con revisión 0 y deja de existir).

## 4. Autenticación (ver ADR-014)

- Una contraseña única. Se guarda solo su **hash** (scrypt de `node:crypto`, sin dependencias) en la variable `ADMIN_PASSWORD_HASH`, con el formato `scrypt:N:r:p:<salHex>:<hashHex>` (sin el carácter `$`). Parámetros: N=32768, r=8, p=1, clave de 64 bytes y sal aleatoria de 16 bytes.
- Sesión en cookie firmada y cifrada (`useSession` de h3) con `SESSION_SECRET` (mínimo 32 caracteres), de 12 horas de duración; cookie `HttpOnly`, `Secure` en producción y `SameSite=Lax`.
- La guardia valida la cookie existente con `unsealSession`, sin crear sesiones; `useSession` se usa solo para crear la sesión (login) y borrarla (logout).
- Comprobación del encabezado `Origin` en peticiones que modifican datos (protección CSRF), y API solo con JSON.
- Límite de 20 intentos de login fallidos por IP cada 5 minutos, en memoria (un solo proceso). Un login correcto reinicia el contador.
- `TRUST_PROXY=true` solo cuando la aplicación esté detrás de un proxy inverso de confianza; permite usar `X-Forwarded-For` para identificar la IP del cliente. Por defecto es `false`.
- El proxy inverso Apache debe reenviar el encabezado `Host` original para que la comprobación de `Origin` funcione.
- Middleware de servidor que protege `/api/admin/**` y middleware de ruta para las páginas de administración. El middleware de ruta es solo comodidad de interfaz; la protección real está en la API. La guardia normaliza el pathname (decodificación iterativa, barras, segmentos `.` y `..` y mayúsculas) y falla cerrada ante codificaciones sospechosas. Ocultar el menú **no** cuenta como protección.

### Endpoints de autenticación

| Método y ruta | Comportamiento |
|---|---|
| `POST /api/admin/login` | Cuerpo `{ password }`; valida con Zod, limita los intentos y crea la sesión. Responde `{ ok: true }` con la cookie `puig_admin_session` (12 h), o `400 invalid_request`, `401 invalid_credentials`, `429 too_many_attempts` (con `Retry-After`) o `500 server_misconfigured`. |
| `POST /api/admin/logout` | Borra la cookie de sesión y responde `{ ok: true }`. |
| `GET /api/admin/session` | Responde `{ authenticated: true }`; la guardia ya exige una sesión válida. |

La guardia de `/api` aplica este orden:

1. En métodos que modifican datos (`POST`, `PUT`, `PATCH`, `DELETE`) y rutas cuyo pathname crudo o normalizado empieza por `/api/`, exige que `Origin` coincida con `Host`; si no, responde `403 { error: 'forbidden_origin' }`. Esto incluye el login.
2. En rutas cuyo pathname crudo o normalizado es `/api/admin` o `/api/admin/**` exige una sesión válida, salvo cuando el pathname crudo y todas las versiones decodificadas son exactamente `/api/admin/login`; si no, responde `401 { error: 'unauthorized' }`. Las variantes con varias capas de codificación, barras invertidas, barra final, doble barra, mayúsculas o segmentos extra quedan protegidas. Si la decodificación falla o quedan capas por resolver, la ruta se trata como sospechosa y se protege.
3. Toda respuesta bajo `/api/admin` lleva `Cache-Control: no-store`.

**Limitaciones conocidas:**

- La sesión es una cookie sin estado en el servidor, así que cerrar sesión solo borra la cookie en ese navegador; una cookie robada seguiría valiendo hasta que caduque (12 h).
- El límite de intentos es por IP. En una red con NAT compartida (por ejemplo, el instituto), un tercero puede bloquear el login durante un máximo de 5 minutos. El contador está en memoria, así que reiniciar el servicio lo vacía.

## 5. Actualización en directo

- Polling HTTP. Pantalla pública de directo: cada 3 s sin fallos. Panel de administración: cada ~2 s. Resto de pantallas públicas: cada 10-15 s.
- `GET /live` devuelve `revision` (de `tournaments.revision`). El cliente envía `?since=<revision>`; si no hay cambios, el servidor responde con un cuerpo mínimo `{ changed: false }`. El protocolo completo está en §3.
- Cada escritura de partido (control en directo y edición manual), cada decisión manual de empate y cada cambio real del estado de la pantalla de TV incrementan `tournaments.revision` en la misma transacción. Los no-ops (decremento en 0, borrar decisiones con `count: 0`, `PUT` de display idéntico) no suben la revisión. La regla completa está en §3.
- La interfaz **conserva los últimos datos** si falla una petición, muestra un indicador discreto de "sin conexión" y reintenta (con espera creciente hasta un máximo). Una pantalla de TV nunca debe quedar en blanco por un fallo puntual.

## 6. Clasificación y reglas

La lógica vive en `server/services` como **funciones puras** (entran datos, salen resultados) para poder probarlas sin base de datos. Las reglas están en `BUSINESS_RULES.md`.

## 7. Escudos de equipo (ADR-030, ADR-031)

- Los escudos subidos viven en la tabla SQLite `team_crests` (migración `0003`) como BLOB WebP, uno vigente por equipo y torneo; no hay archivos de subida, directorio `UPLOADS_DIR` ni carpeta estática `public/escudos` que servir con nginx/Apache. Las copias de SQLite incluyen los escudos.
- El `PUT` de administración recibe el cuerpo binario crudo (sin `multipart`) con `Content-Type` `image/png`, `image/jpeg` o `image/webp` verificado por bytes mágicos, hasta 2 MiB y 4096 px por lado; rechaza imágenes animadas, aplica la rotación EXIF, ajusta sin ampliar dentro de 768 × 768 y recodifica a WebP calidad 85 sin metadatos con `sharp@0.35.6`, cargado de forma diferida.
- La URL pública inmutable es `/api/tournaments/<tournamentId>/crests/<teamId>-<hash>.webp`, con `<hash>` igual a los primeros 16 caracteres hexadecimales del SHA-256 del WebP almacenado. Nitro la sirve con `Content-Type: image/webp`, ETag de la huella, `Cache-Control: public, max-age=31536000, immutable`, `nosniff`, CSP `default-src 'none'; sandbox` y soporte de `304`; las respuestas de error llevan `no-store`. Sirve también escudos de borradores y ediciones finalizadas. La tabla, el pipeline, los endpoints y el uso de `badgePath` se detallan en §3.
- `teams.badge_path` guarda la URL subida tras subir o cambiar el escudo y vuelve a `NULL` al quitarlo si era una URL subida; los valores heredados `/escudos/<slug>.webp` no se tocan. Si no hay `badge_path` o la URL falla, se muestran las iniciales; no hay búsqueda en `public/escudos` ni respaldo por nombre (ADR-031). Las pantallas públicas y de TV leen `badgePath` sin cambios.

## 8. Variables de entorno

| Variable | Uso |
|---|---|
| `DATABASE_PATH` | Ruta del archivo SQLite |
| `ADMIN_PASSWORD_HASH` | Hash scrypt de la contraseña de administración |
| `SESSION_SECRET` | Secreto de la cookie de sesión (mínimo 32 caracteres) |
| `TRUST_PROXY` | Confiar en las cabeceras del proxy inverso (`X-Forwarded-For`); `true` o `false` (por defecto) |
| `TOURNAMENT_TIMEZONE` | Zona horaria IANA para interpretar `tournaments.date` y `start_time` al estimar el calendario; por defecto `Europe/Madrid` |

Se documentan en `.env.example` (sin valores reales). `.env` nunca se sube a Git.

## 9. Pantallas

La estructura de rutas y los componentes se definirán en `docs/UI_DESIGN.md` tras revisar el Figma. Propuesta de partida: las páginas públicas muestran por defecto el torneo actual y el selector de edición usa `?torneo=<id>` (ver §3 y `BUSINESS_RULES.md` §1).
