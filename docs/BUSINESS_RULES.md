# BUSINESS_RULES.md — Reglas del torneo

> Las reglas marcadas **(configurable)** se guardan por torneo (ver `DATABASE.md`). Los valores por defecto están confirmados por el propietario.

## 1. Visibilidad de torneos

- `draft`: solo visible en administración.
- `in_progress` y `finished`: visibles en la web pública.
- **Torneo actual** de la web pública: el `in_progress` (si hay varios, el de fecha más reciente); si no hay ninguno, el `finished` más reciente. Las demás ediciones se consultan desde el histórico.
- Un torneo `finished` no se juega más, pero **sigue siendo editable** para corregir datos.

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

## 4. Partidos

- Estados: `scheduled` → `live` → `finished`. Solo un partido `live` por torneo.
- Goles y faltas: contadores por equipo, no negativos, sin jugador ni minuto.
- No hay cronómetro. La duración configurada solo sirve para estimar el horario.
- Un partido `finished` puede reabrirse o corregirse desde administración.
- **Eliminatorias:** no se puede finalizar con empate. Si hay empate, se resuelve a penaltis y se anota el resultado final como marcador normal.

## 5. Fases del torneo

- Fase de grupos: todos contra todos dentro de cada grupo.
- Clasifican `qualifiers_per_group` equipos por grupo **(configurable, por defecto 1)**.
- La primera ronda eliminatoria es `quarterfinal` o `semifinal` **(configurable, por defecto semifinal)**, seguida de la final. El partido por el tercer puesto es opcional **(configurable)**.
- Los cruces de cada ronda eliminatoria se definen de tres formas: **manual** (el administrador elige los equipos de cada partido), **aleatoria** (sorteo entre los equipos clasificados, con vista previa y repetible hasta confirmar) o **por clasificación** (botón que rellena los cruces según la tabla, cuando los grupos han terminado). Se pueden corregir mientras el partido no esté en directo.

## 6. Asignación de equipos a grupos

- Manual (tras el sorteo presencial): asignar, quitar y mover equipos.
- Aleatoria: reparte los equipos de forma equilibrada (tamaños de grupo que difieren como máximo en 1), con vista previa y repetible hasta confirmar. Usa un generador aleatorio criptográfico y barajado Fisher–Yates.

## 7. Calendario de fase de grupos

- Para cada grupo, método de rotación (round-robin): con n equipos, n−1 jornadas (n par). Con n impar, un equipo descansa cada jornada.
- **Orden global:** dentro de cada jornada se entrelazan los grupos (A1, B1, C1, D1, A2, B2, C2, D2…), de modo que todos los grupos avancen a la vez.
- **Horas estimadas:** a partir de `start_time`, sumando la duración de cada partido (`duration_group_min`) más `break_between_min`. El resultado es una estimación editable; los retrasos reales no recalculan el resto automáticamente.
- El administrador puede editar a mano horas, orden y equipos mientras el partido esté `scheduled` (la corrección de un retraso del día se hace con la operación de desplazamiento), y la corrección de un partido `live` o `finished` se hace con las herramientas de partido en directo de la fase 9.

## 8. Pendiente de confirmar

- Si las jornadas deben empezar a horas fijas (el Figma muestra una por hora) o seguidas.
