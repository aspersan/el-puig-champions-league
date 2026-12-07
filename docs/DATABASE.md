# DATABASE.md — Modelo de datos

> **Estado:** modelo conceptual **aprobado** por el propietario el 2026-12-01.
> Los nombres de tablas y columnas están en inglés; la explicación, en español.
> Este documento es la fuente de verdad. El esquema Drizzle (`server/database/schema.ts`) debe reflejarlo, y cualquier cambio pasa antes por aquí.

## 1. Principios

1. **El torneo (`tournaments`) es la raíz.** Equipos, jugadores, grupos y partidos pertenecen a un único torneo y se borran en cascada con él.
2. **No existe relación de equipos entre ediciones.** Un equipo es siempre "el equipo de este torneo". Así, editar un torneo nunca altera otro, y el histórico se conserva por construcción.
3. **La clasificación no se guarda.** Se calcula a partir de los partidos y de la configuración del torneo.
4. **Goles y faltas son contadores por equipo** en el partido, sin jugador ni minuto.
5. **No hay cronómetro de partido.** El árbitro decide la duración real; la duración configurada solo sirve para estimar el horario.
6. **Un torneo terminado sigue siendo editable** (para corregir datos). `status = finished` no bloquea nada.

## 2. Configuración de SQLite

Se aplica en cada conexión:

- `PRAGMA foreign_keys = ON;`
- `PRAGMA journal_mode = WAL;`
- `PRAGMA busy_timeout = 5000;`
- `PRAGMA synchronous = NORMAL;`

La ruta del archivo viene de la variable de entorno `DATABASE_PATH`, fuera del directorio de despliegue y fuera de Git.

Fechas y horas: texto ISO 8601. `tournaments.date` (`YYYY-MM-DD`) y `tournaments.start_time` (`HH:MM`) son hora local de pared y se interpretan en la zona `TOURNAMENT_TIMEZONE` (por defecto `Europe/Madrid`). `scheduled_at`, `started_at`, `finished_at`, `created_at` y `updated_at` son instantes UTC completos (`...Z`).

`created_at` y `updated_at` los genera la aplicación al insertar; la migración no define `DEFAULT` SQL para esas columnas y `updated_at` no se actualiza automáticamente.

## 3. Tablas

### 3.1 `tournaments`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK | |
| `name` | TEXT NOT NULL | |
| `edition_label` | TEXT | p. ej. "IX Edición" |
| `year` | INTEGER | |
| `date` | TEXT | `YYYY-MM-DD` |
| `start_time` | TEXT | `HH:MM` |
| `location` | TEXT | |
| `notes` | TEXT | |
| `cover_image_path` | TEXT | ruta relativa en el almacén de subidas |
| `article_url` | TEXT | noticia en la web del instituto |
| `status` | TEXT NOT NULL | CHECK `draft` \| `in_progress` \| `finished`; por defecto `draft` |
| `completeness` | TEXT NOT NULL | CHECK `complete` \| `partial` \| `basic`; por defecto `complete` |
| `champion_name`, `runner_up_name` | TEXT | solo para ediciones sin final registrada; si existe la final, se deducen de ella |
| `points_win` / `points_draw` / `points_loss` | INTEGER NOT NULL | por defecto 3 / 1 / 0 |
| `tiebreakers` | TEXT NOT NULL | lista JSON ordenada de criterios (ver §5), validada en el servidor |
| `qualifiers_per_group` | INTEGER NOT NULL | por defecto 1 |
| `third_place_match` | INTEGER NOT NULL | CHECK 0/1, por defecto 0 |
| `knockout_start` | TEXT NOT NULL | CHECK `quarterfinal` \| `semifinal`; primera ronda eliminatoria, por defecto `semifinal` |
| `duration_group_min`, `duration_quarterfinal_min`, `duration_semifinal_min`, `duration_third_place_min`, `duration_final_min` | INTEGER | minutos orientativos; las de cuartos y tercer puesto solo se usan si esas fases existen |
| `break_between_min` | INTEGER NOT NULL | pausa entre partidos, por defecto 0 |
| `revision` | INTEGER NOT NULL | contador de invalidación del polling; solo sube en las escrituras de §6 |
| `tv_display_state` | TEXT NOT NULL | JSON del estado de la pantalla de TV; por defecto `{"mode":"full","panel":"standings","showNextMatchPopup":false}`; se valida con Zod al leerlo |
| `created_at`, `updated_at` | TEXT NOT NULL | |

### 3.2 `groups`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK | |
| `tournament_id` | INTEGER NOT NULL | FK → `tournaments.id` **ON DELETE CASCADE** |
| `name` | TEXT NOT NULL | |
| `sort_order` | INTEGER NOT NULL | |

Restricciones: `UNIQUE (tournament_id, name)`, `UNIQUE (tournament_id, id)` (necesaria para las claves foráneas compuestas). La aplicación comprueba la unicidad del nombre sin distinguir mayúsculas ni espacios repetidos, aunque la `UNIQUE` de SQLite sea case-sensitive.

### 3.3 `teams`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK | |
| `tournament_id` | INTEGER NOT NULL | FK → `tournaments.id` **ON DELETE CASCADE** |
| `name` | TEXT NOT NULL | |
| `shirt_color` | TEXT | hexadecimal `#RRGGBB` de la lista cerrada de 14 colores de §9, guardado en mayúsculas |
| `cycle` | TEXT | ciclo formativo al que pertenece |
| `badge_path` | TEXT | ruta relativa del escudo |
| `captain_email` | TEXT | **nunca** se expone en la API pública |
| `group_id` | INTEGER NULL | NULL = sin grupo asignado |
| `tiebreak_override` | INTEGER NULL | secuencia de decisión manual (1, 2, 3…); solo se usa como último criterio (ver §5) |

Restricciones: `UNIQUE (tournament_id, name)`, `UNIQUE (tournament_id, id)`, FK compuesta `(tournament_id, group_id) → groups (tournament_id, id)`, con `group_id` nulo permitido. La aplicación comprueba la unicidad del nombre sin distinguir mayúsculas, aunque la `UNIQUE` de SQLite sea case-sensitive.

### 3.4 `players`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK | |
| `team_id` | INTEGER NOT NULL | FK → `teams.id` **ON DELETE CASCADE** |
| `name` | TEXT NOT NULL | solo nombre de pila o pseudónimo |
| `is_captain` | INTEGER NOT NULL | CHECK 0/1 |
| `sort_order` | INTEGER NOT NULL | el capitán se guarda con `0` y el resto desde `1` |

Restricciones: índice único parcial `UNIQUE (team_id) WHERE is_captain = 1` (un solo capitán por equipo). El máximo de 12 jugadores por equipo (incluido el capitán) y los nombres duplicados se validan en la aplicación.

### 3.5 `matches`

| Columna | Tipo | Notas |
|---|---|---|
| `id` | INTEGER PK | |
| `tournament_id` | INTEGER NOT NULL | FK → `tournaments.id` **ON DELETE CASCADE** |
| `stage` | TEXT NOT NULL | CHECK `group` \| `quarterfinal` \| `semifinal` \| `third_place` \| `final` |
| `group_id` | INTEGER NULL | solo fase de grupos |
| `round_number` | INTEGER NULL | jornada, solo fase de grupos |
| `match_order` | INTEGER NOT NULL | orden global en el calendario |
| `home_team_id`, `away_team_id` | INTEGER NULL | nulos hasta conocerse (eliminatorias) |
| `home_label`, `away_label` | TEXT NULL | etiqueta provisional, p. ej. "1.º Grupo A" |
| `scheduled_at`, `started_at`, `finished_at` | TEXT NULL | |
| `status` | TEXT NOT NULL | CHECK `scheduled` \| `live` \| `finished`; por defecto `scheduled` |
| `home_goals`, `away_goals`, `home_fouls`, `away_fouls` | INTEGER NOT NULL | por defecto 0; cada uno con CHECK `>= 0` |

Restricciones:

- `UNIQUE (tournament_id, match_order)`.
- CHECK: `home_team_id` y `away_team_id` no pueden ser iguales.
- FK compuestas `(tournament_id, home_team_id)`, `(tournament_id, away_team_id)` → `teams (tournament_id, id)`, y `(tournament_id, group_id)` → `groups (tournament_id, id)`.
- Índice único parcial `UNIQUE (tournament_id) WHERE status = 'live'`: un solo partido en directo por torneo.

## 4. Comportamiento de borrado

- Borrar un **torneo** borra en cascada grupos, equipos, jugadores y partidos. La interfaz exige escribir el nombre del torneo para confirmar.
- Borrar un **equipo** con partidos asociados se rechaza hasta eliminar o reasignar esos partidos. Esas claves foráneas usan `NO ACTION` (no `RESTRICT`) para que el borrado en cascada de un torneo completo no falle por el orden de borrado.
- Borrar un **grupo**: la aplicación desasigna primero sus equipos (`group_id = NULL`) dentro de una transacción. Se rechaza si hay partidos de ese grupo.
- Borrar un **jugador** no afecta a nada más.

## 5. Datos derivados (no se almacenan)

### Clasificación

Función pura del servidor, con tests exhaustivos:

```
standings(tournamentConfig, teamsOfGroup, finishedMatches, liveMatch?) → filas ordenadas
```

Columnas: PJ, PG, PE, PP, GF, GC, DG, PTS y faltas. El modo **provisional** incluye el partido en directo con su marcador actual, sin guardar nada.

Criterios disponibles para `tiebreakers` (en el orden configurado): `points`, `head_to_head`, `goal_difference`, `goals_for`, `fair_play` (menos faltas) y `manual` (usa `tiebreak_override`). Orden por defecto confirmado: puntos → enfrentamiento directo → diferencia de goles → goles a favor → fair play → manual.

Si el empate afecta a más de dos equipos, el enfrentamiento directo se calcula entre los equipos empatados.

`teams.tiebreak_override` no es una posición absoluta sino una **secuencia de decisión**. Gana el valor más bajo, `NULL` queda detrás de cualquier valor y dos valores iguales siguen empatados. Al elegir un ganador para un empate, el servidor le asigna el mayor `tiebreak_override` de los equipos del grupo que están fuera del empate + 1 (o 1 si ninguno tiene valor); en empates de tres o más, la siguiente elección usa el siguiente número. Borrar las decisiones de un grupo las deja a `NULL`. Una decisión obsoleta es inerte mientras no se alcance el criterio `manual` y no se limpia automáticamente.

### Campeón y subcampeón

Se deducen de la final registrada. `champion_name` y `runner_up_name` solo se usan en ediciones sin final.

## 6. Reglas de negocio aplicadas en el servidor

- Los goles y faltas cambian con sumas atómicas (`UPDATE ... SET home_goals = home_goals + 1`); el decremento no baja de 0. Solo un cambio real incrementa `tournaments.revision` en la misma transacción: un decremento sobre un contador ya en 0 responde correctamente con `changed: false` y no sube la revisión.
- El control en directo permite iniciar (solo `scheduled` con ambos equipos y sin otro `live`), finalizar (solo `live`; sin empate en eliminatorias, incluido el tercer puesto), reabrir (`finished` → `live`, conservando el marcador) y deshacer el inicio (`live` → `scheduled`, reseteando los cuatro contadores y las marcas de tiempo).
- Un partido de eliminatoria **no puede finalizarse con empate**. Los penaltis se anotan como resultado normal.
- Un partido de fase de grupos debe tener `group_id` y ambos equipos pertenecer a ese grupo.
- Un equipo con partidos de fase de grupos no puede cambiar de grupo ni quedar sin grupo; solo se permite mantener el mismo grupo. Un sorteo completo solo se aplica si no hay partidos de fase de grupos en el torneo y debe incluir exactamente una vez a todos los equipos del torneo. Los grupos omitidos en el sorteo quedan vacíos.
- El calendario de fase de grupos se genera por el método de rotación (round-robin) dentro de cada grupo y se entrelaza por jornada en el orden de `groups.sort_order` e `id`, con los equipos de cada grupo ordenados por `id`. Los partidos de grupo reciben `match_order` 1..N en ese orden global, sin huecos.
- Generar el calendario exige que existan grupos, que todos los equipos del torneo tengan grupo y que cada grupo tenga al menos dos equipos. Se rechaza si algún partido de grupo no está `scheduled` o si existe cualquier partido de eliminatoria (`knockout_matches_exist`); en ese caso no se renumeran los partidos existentes.
- Generar o regenerar sustituye todos los partidos de grupo en una transacción y sube `tournaments.revision` una vez. Borrar el calendario de grupo solo elimina partidos de grupo, no toca las eliminatorias y no sube la revisión si no había ninguno.
- Las horas estimadas se calculan desde `date`, `start_time`, `duration_group_min` y `break_between_min`; la fecha y la hora se interpretan en `TOURNAMENT_TIMEZONE` y `scheduled_at` se guarda en UTC. Son orientativas y editables: un retraso real no recalcula el resto.
- La edición manual solo modifica partidos `scheduled`; un partido `live` o `finished` se corrige con las herramientas de partido en directo de la fase 9.
- En un partido de grupo ambos equipos deben existir y pertenecer al grupo del partido; en eliminatorias los equipos pueden ser nulos y local y visitante nunca pueden coincidir.
- Reordenar exige el conjunto completo de ids de los partidos del torneo y mantiene en su `match_order` los partidos no `scheduled`; los `scheduled` se renumeran 1..N de forma atómica.
- Desplazar horas suma un delta entero de minutos a los partidos `scheduled` con hora no nula desde un partido pivote (incluido), omitiendo los partidos ya iniciados y los que no tienen hora.
- Si ningún partido está `live`, la pantalla de TV muestra el próximo partido programado. Cuando hay un partido siguiente, un botón o imagen revela un overlay con ese partido al pasar el ratón por encima, y se oculta al retirarlo (en pantallas táctiles, al tocar). Se detallará en `UI_DESIGN.md`.

### Regla de revisión

`tournaments.revision` invalida las respuestas del polling. Cada subida se hace en la misma transacción que la escritura y actualiza también `updated_at`.

| Escritura | ¿Sube `revision`? |
|---|---|
| Control en directo: iniciar, finalizar, reabrir y deshacer inicio | Sí, siempre que la operación sea correcta |
| Contadores de goles y faltas | Solo si el valor cambia; el decremento en 0 no |
| Decisión manual de empate (elegir ganador) | Sí |
| Borrar las decisiones de un grupo | Solo si había alguna (`count > 0`) |
| `PUT` del estado de la pantalla de TV | Solo si el estado es distinto |
| Generar o regenerar el calendario | Sí |
| Borrar el calendario de grupo | Solo si había partidos |
| Edición manual de partidos de la fase 8 | Sí, siempre, aunque el resultado sea idéntico (diferencia deliberada) |
| `PATCH` del torneo | Solo si cambia de forma efectiva `pointsWin`, `pointsDraw`, `pointsLoss`, `tiebreakers` o `qualifiersPerGroup`; los tiebreakers se comparan como listas parseadas |
| Equipos, jugadores, grupos, asignaciones y sorteo | No |
| Crear o borrar un torneo | No aplica: la fila nace con revisión 0 y deja de existir |

El `PATCH` no sube la revisión por `name`, `editionLabel`, `year`, `date`, `startTime`, `location`, `notes`, `articleUrl`, `status`, `completeness`, `championName`, `runnerUpName`, `thirdPlaceMatch`, `knockoutStart`, duraciones ni `breakBetweenMin`: no alteran la clasificación calculada ni el estado en directo. `updated_at` sí cambia en cualquier `PATCH` real.

## 7. Índices

- `groups (tournament_id)`
- `teams (tournament_id)`, `teams (group_id)`
- `players (team_id)`
- `matches (tournament_id, stage, round_number)`
- Los índices únicos de §3.

## 8. Migraciones

- Se generan con `drizzle-kit generate` y los archivos SQL se guardan en Git.
- Nunca se edita una migración ya aplicada: se crea otra nueva.
- Se aplican con un script de migración en el despliegue, **después de copiar la base de datos** (copia de seguridad previa).
- Ninguna migración destructiva sin aprobación del propietario.
- `0001_dear_owl.sql` es aditiva y no destructiva: `ALTER TABLE tournaments ADD tv_display_state ... NOT NULL DEFAULT ...`. No reconstruye la tabla y las filas existentes reciben el valor por defecto.

## 9. Importación desde Google Sheets (CSV)

Por defecto los datos se introducen a mano; la importación es una mejora para cargar el CSV exportado de la hoja del Google Forms.

Columnas del formulario: nombre del equipo, email del capitán, color de camiseta, ciclo, imagen, **nombre del capitán** y 11 campos para el resto de jugadores (máximo 12 por equipo contando al capitán).

Reglas propuestas:

- El capitán se importa como primer jugador (`is_captain = 1`); los campos de jugador vacíos se ignoran.
- Si un jugador coincide con el nombre del capitán (sin distinguir mayúsculas ni espacios), se descarta como duplicado.
- Máximo 12 jugadores por equipo.
- El color de camiseta se elige en el formulario de una **lista cerrada**; la importación traduce el nombre exacto al hexadecimal de `teams.shirt_color`:

| Nombre | Hex | Nombre | Hex |
|---|---|---|---|
| Rojo | `#DC2626` | Azul | `#2563EB` |
| Granate | `#7F1D1D` | Azul marino | `#1E3A8A` |
| Naranja | `#F97316` | Morado | `#7C3AED` |
| Amarillo | `#FACC15` | Rosa | `#EC4899` |
| Verde | `#16A34A` | Blanco | `#FFFFFF` |
| Turquesa | `#14B8A6` | Gris | `#6B7280` |
| Celeste | `#38BDF8` | Negro | `#111827` |
- Los escudos se suben aparte (vienen de Drive) y se asocian por nombre de archivo.
- La importación muestra una vista previa y no escribe nada hasta confirmar.

## 10. Pendiente de confirmar

- ¿Son públicas las notas del torneo (`notes`)? Mientras tanto la API pública no las expone.
