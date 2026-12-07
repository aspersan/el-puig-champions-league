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
| `--color-primary` | `#1768FF` | botones principales, activo en menú |
| `--color-accent` | `#47D7FF` | etiquetas, números, detalles |
| `--color-success` | `#61F0B0` | "En directo", guardado |
| `--color-danger` | rojo apagado (botón "Eliminar") | acciones destructivas |

- Títulos y marcadores: **Barlow Condensed Bold**, mayúsculas. Texto: **Inter**.
- Tarjetas de partido: borde izquierdo azul de 4 px, radio pequeño.
- Los valores de espaciado y radio se ajustan al implementar comparando con el Figma; no se definen más tokens de los necesarios.

## 3. Componentes

Cabecera pública con menú · tarjeta de partido (escudo, nombre, marcador, grupo, hora, estado) · tabla de clasificación · tarjeta de grupo · tarjeta de equipo/plantilla · pestañas de fase y jornada · botón primario/secundario/peligro · campo de formulario · barra lateral de administración · indicador "Guardado" · estado vacío · selector de color de camiseta (lista cerrada de 14).

## 4. Pantallas públicas

| Ruta | Contenido |
|---|---|
| `/` | Portada: nombre, edición, lugar, estadísticas (grupos, equipos, jugadores, campeón), botones "Ver jornadas" y "En directo". |
| `/equipos`, `/equipos/[id]` | Lista y ficha con plantilla (sin correo del capitán). |
| `/jugadores` | Lista de jugadores por equipo. |
| `/grupos` | Grupos con sus equipos. |
| `/jornadas` | Pestañas Fase de grupos / Semifinales / Final (y Cuartos / Tercer puesto si existen) y por jornada. |
| `/clasificacion` | Tabla por grupo. |
| `/directo` | Pantalla de TV: partido en directo con marcador y faltas; modo completo o dividido, panel lateral y overlay del próximo partido; polling ~2 s mediante `revision`. |
| `/historico` | Ediciones anteriores (fase 12, si hay tiempo). |

**Pantalla de TV sin partido en directo:** muestra el próximo partido programado. Si hay otro después, un botón o imagen revela un overlay con ese partido al pasar el ratón (al tocar en táctil) y se oculta al retirarlo (ver `DATABASE.md` §6).

**Modos de la pantalla de TV:** el estado se guarda en el servidor, por torneo, y lo comparten todas las pestañas de TV y el panel de administración. `mode` es `full` (marcador a pantalla completa) o `split` (marcador a la izquierda y panel derecho). En `split`, `panel` elige clasificación (`standings`) o próximos partidos (`upcoming`). `showNextMatchPopup` controla si se muestra el overlay del siguiente partido.

**Barra de administración en la TV:** al pasar el ratón por la pestaña de TV aparece una barra de acciones solo si hay sesión de administración; los espectadores no la ven. Permite alternar modo y panel y activar o desactivar el overlay. La pantalla hace polling ~2 s con `?since=<revision>` y conserva los últimos datos si falla una petición.

**Móvil:** el menú se pliega en hamburguesa; las tarjetas de partido pasan a una columna.

## 5. Pantallas de administración

Barra lateral: Equipos · Grupos · Calendario · Eliminatorias · Control en directo · (Torneos). Pie: nombre del torneo, "Volver al torneo", "Cerrar sesión".

Del Figma (se implementan): login, lista de equipos, crear/editar equipo (datos, escudo PNG/JPG/WebP ≤ 2 MB, color de camiseta, correo del capitán, plantilla con capitán primero, añadir/quitar jugador, máx. 12), grupos (tarjetas con equipos, crear, editar equipos, eliminar), control en directo.

**Pantallas que faltan en el Figma y se añaden:**

1. Lista y selector de torneos (crear, editar, borrar con confirmación escribiendo el nombre).
2. Configuración del torneo (puntos, criterios de desempate, clasificados por grupo, inicio de eliminatorias, tercer puesto, duraciones, pausa, hora de inicio).
3. Sorteo de grupos (manual y aleatorio con vista previa).
4. Calendario: generar, y editar a mano horas, orden y equipos.
5. Cruces de eliminatorias (manual, aleatorio con vista previa, por clasificación).
6. Resolución manual de empate (ver §6).
7. Estados vacíos y mensajes de error de todas las anteriores.

## 6. Reglas de interfaz

- **Empate sin resolver:** el diálogo de decisión manual solo aparece cuando el grupo ha terminado y el empate cruza el corte de clasificación. Antes, o si el empate no cruza el corte, la tabla muestra un aviso discreto sin diálogo. En empates de tres o más equipos la elección se repite entre los que siguen empatados. Cada grupo tiene un botón "Borrar decisiones".
- **Eliminatorias:** el botón de finalizar se bloquea con empate, también en el partido por el tercer puesto, y explica que los penaltis se anotan como marcador normal.
- **Control en directo:** botones grandes de +1/−1 para goles y faltas (el decremento no baja de 0), iniciar, finalizar, reabrir y deshacer el inicio. Solo un partido en directo; iniciar exige ambos equipos. Reabrir conserva el marcador y deshacer el inicio lo resetea.
- **Borrados:** confirmación explícita; borrar torneo exige escribir su nombre.
- Errores de API se muestran con el mensaje del servidor, nunca con datos internos.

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
| Una jornada por hora (09:00, 09:10…) | Horas estimadas por el calendario, editables (ver `BUSINESS_RULES.md` §8). |

## 8. Decisiones del propietario (2026-12-05)

- `notes` del torneo: **solo administración**. Si hace falta un aviso público, se añadirá un campo aparte (p. ej. `public_notice`).
- Las horas de los partidos son **orientativas**: se calculan desde la hora de inicio, la duración y la pausa, son editables y no se recalculan solas. La web pública las etiqueta como "hora estimada".
- Estado de la pantalla de TV (2026-12-07): se guarda en el servidor, por torneo, y lo comparten todas las pestañas de TV y el panel de administración. No se usa `localStorage` ni parámetros de URL por pestaña.

## 9. Pendiente

- Revisión de frames: Equipos, Jugadores, Semifinales, Final, móvil/tablet y prototipo.
