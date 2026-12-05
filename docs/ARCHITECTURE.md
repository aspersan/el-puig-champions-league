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
  services/       # standings, fixtures, draw, torneos y equipos (lógica de negocio)
  utils/          # auth, validación HTTP, subida de archivos
  validation/     # esquemas Zod de las entradas de la API
shared/           # tipos compartidos entre cliente y servidor
tests/            # unitarios e integración
docs/
```

## 3. API

**Pública (solo lectura)**, siempre limitada al torneo visible y sin datos privados. Las respuestas llevan `Cache-Control: no-store`.

| Ruta | Contenido | Códigos |
|---|---|---|
| `GET /api/tournaments` | `{ current, tournaments }`; solo torneos `in_progress` y `finished` | `200` |
| `GET /api/tournaments/:id` | `PublicTournamentDto`; un borrador responde igual que un torneo inexistente | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/teams` | `{ teams }` con `TeamSummaryDto`; un borrador o un torneo inexistente responde igual | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/teams/:teamId` | `PublicTeamDto` con la plantilla; sin correo del capitán ni `tiebreakOverride` | `200`, `400 invalid_id`, `404 not_found` |
| `GET /api/tournaments/:id/groups` | Grupos con sus equipos | Pendiente |
| `GET /api/tournaments/:id/matches` | Partidos por jornada y fase | Pendiente |
| `GET /api/tournaments/:id/standings` | Clasificaciones por grupo, calculadas | Pendiente |
| `GET /api/tournaments/:id/live` | Partido en directo, clasificación provisional y próximo partido, con `revision` | Pendiente |

**Administración**, todo bajo `/api/admin/**`, protegido por middleware de servidor. La guardia aplica `Cache-Control: no-store`, responde `401 unauthorized` sin sesión y exige `Origin` válido en los métodos que modifican datos (`403 forbidden_origin`). Endpoints de torneos y equipos implementados:

| Método y ruta | Comportamiento | Códigos |
|---|---|---|
| `GET /api/admin/tournaments` | Lista todos los torneos, incluidos borradores y `notes` | `200` |
| `POST /api/admin/tournaments` | Valida con `tournamentCreateSchema` | `201`, `400 invalid_request` |
| `GET /api/admin/tournaments/:id` | Detalle de administración | `200`, `400 invalid_id`, `404 not_found` |
| `PATCH /api/admin/tournaments/:id` | Valida con `tournamentUpdateSchema`; permite editar torneos `finished` | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `DELETE /api/admin/tournaments/:id` | Cuerpo `{ confirmName }`; si el nombre no coincide no se borra nada | `200 { ok: true }`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 name_mismatch` |
| `GET /api/admin/tournaments/:id/teams` | Lista de equipos (`TeamSummaryDto`, sin correo del capitán ni `tiebreakOverride`) | `200`, `400 invalid_id`, `404 not_found` |
| `POST /api/admin/tournaments/:id/teams` | Valida con `teamCreateWithRosterSchema`; `roster` opcional y atómico | `201`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name` |
| `GET /api/admin/tournaments/:id/teams/:teamId` | Detalle (`TeamDto`, con `captainEmail` y `tiebreakOverride`) | `200`, `400 invalid_id`, `404 not_found` |
| `PATCH /api/admin/tournaments/:id/teams/:teamId` | Valida con `teamUpdateSchema`; actualización parcial | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found`, `409 duplicate_name` |
| `PUT /api/admin/tournaments/:id/teams/:teamId/roster` | Valida con `rosterSchema`; reemplazo completo de la plantilla | `200`, `400 invalid_id`, `400 invalid_request`, `404 not_found` |
| `DELETE /api/admin/tournaments/:id/teams/:teamId` | Borra el equipo y su plantilla; si tiene partidos no se borra | `200 { ok: true }`, `400 invalid_id`, `404 not_found`, `409 team_has_matches` |

Los equipos y las plantillas ya están implementados; no hay endpoints individuales de jugadores, la plantilla se gestiona completa con `PUT .../roster`. El resto de operaciones de administración (grupos, partidos, sorteo, generación de calendario, definición de cruces, subida de escudos, importación CSV y control en directo con `start`, `finish`, `goals` y `fouls` con `delta` de +1/−1) se implementarán en sus fases correspondientes. Los endpoints de autenticación se describen en §4.

**Formato de error.** Los errores son JSON `{ error: '<código>' }`; los de validación añaden `issues` como `[{ path, code, message }]`, con la ruta separada por puntos (por ejemplo, `tiebreakers.0`). Los issues no incluyen los valores recibidos y ningún error expone detalles internos ni rutas de archivo.

```json
{ "error": "invalid_request", "issues": [{ "path": "tiebreakers.0", "code": "invalid_value", "message": "..." }] }
```

Validación de entradas con un esquema Zod por endpoint. El servidor nunca confía en la validación del cliente.

### Límites de validación de torneos

Los campos de la API usan camelCase, igual que las propiedades de `server/database/schema.ts`. Los esquemas Zod son estrictos y rechazan claves desconocidas: `id`, `revision`, `createdAt`, `updatedAt` y `coverImagePath` no se pueden establecer desde la API. Límites:

- `name`: obligatorio, recortado, 1–100 caracteres.
- `editionLabel`, `location`, `championName` y `runnerUpName`: hasta 100 caracteres; `notes`: hasta 2000. Son opcionales y anulables; una cadena vacía o solo espacios se guarda como `NULL`.
- `year`: entero 1900–2200; `date`: `YYYY-MM-DD` con fecha real; `startTime`: `HH:MM` entre `00:00` y `23:59`; `articleUrl`: URL `http` o `https` de hasta 500 caracteres.
- `pointsWin`, `pointsDraw` y `pointsLoss`: enteros 0–20 (por defecto 3, 1 y 0).
- `tiebreakers`: lista no vacía, sin repetidos, con los criterios de `DATABASE.md` §5 (por defecto la lista completa en su orden).
- `qualifiersPerGroup`: entero 1–16 (por defecto 1); `thirdPlaceMatch`: booleano (por defecto `false`); `knockoutStart`: `quarterfinal` o `semifinal` (por defecto `semifinal`).
- Duraciones por fase: enteros 1–240 minutos o `NULL`; `breakBetweenMin`: entero 0–120 (por defecto 0).

### Límites de validación de equipos y jugadores

Se añaden `server/validation/shirt-colors.ts`, `server/validation/team.ts` y `server/services/teams.ts`. Los esquemas son estrictos y rechazan claves desconocidas:

- `name`: obligatorio, recortado, 1–60 caracteres.
- `shirtColor`: `NULL` o uno de los 14 hexadecimales `#RRGGBB` de la lista cerrada de `DATABASE.md` §9; se normaliza a mayúsculas y una cadena vacía se guarda como `NULL`.
- `cycle`: hasta 80 caracteres; `captainEmail`: hasta 254 caracteres y email válido. Ambos son opcionales y anulables; una cadena vacía o solo espacios se guarda como `NULL`.
- Plantilla: máximo 12 jugadores contando al capitán; nombres de 1–60 caracteres, sin duplicados ignorando mayúsculas y espacios repetidos. El capitán se guarda primero (`sort_order = 0`) y el resto desde `1`.
- La actualización es parcial y exige al menos un campo.
- `groupId`, `badgePath` y `tiebreakOverride` no se aceptan en esta fase.
- `captainEmail` solo aparece en los DTOs de administración; los DTOs públicos lo omiten junto con `tiebreakOverride`.
- `createTeam` con plantilla es atómico: si falla la inserción de los jugadores, no queda el equipo.

### Equipos y plantillas

- DTOs: `TeamSummaryDto` para las listas (`id`, `tournamentId`, `name`, `shirtColor`, `cycle`, `badgePath`, `groupId` y `playerCount`), `TeamDto` para el detalle de administración (equipo completo con `captainEmail`, `tiebreakOverride` y `players`) y `PublicTeamDto`, que omite `captainEmail` y `tiebreakOverride`. `TeamPlayerDto` contiene `id`, `name`, `isCaptain` y `sortOrder`.
- Privacidad: `captainEmail` y `tiebreakOverride` solo aparecen en las respuestas de administración. Las listas públicas y de administración devuelven `{ teams }`.
- `POST /api/admin/tournaments/:id/teams` acepta un `roster` opcional (`{ captain, players }`); si se envía, el equipo y su plantilla se crean en la misma transacción. Omitir `roster` equivale a "sin plantilla"; `roster: null` es inválido.
- `PUT /api/admin/tournaments/:id/teams/:teamId/roster` sustituye la plantilla completa. El capitán se guarda primero (`sortOrder = 0`) y el resto desde `1`; el máximo es 12 jugadores contando al capitán. `{ "captain": null, "players": [] }` vacía la plantilla.
- Errores: `not_found` → `404 not_found`; `duplicate_name` → `409 duplicate_name`; `has_matches` → `409 team_has_matches`; validación → `400 invalid_request`. El orden es ids, cuerpo y existencia del recurso: un id inválido responde `invalid_id` aunque el cuerpo también sea inválido, y un cuerpo inválido responde `invalid_request` aunque el equipo o el torneo no existan.
- `DELETE /api/admin/tournaments/:id/teams/:teamId` responde `200 { ok: true }` y borra en cascada la plantilla; no permite borrar un equipo con partidos.

## 4. Autenticación (ver ADR-014)

- Una contraseña única. Se guarda solo su **hash** (scrypt de `node:crypto`, sin dependencias) en la variable `ADMIN_PASSWORD_HASH`, con el formato `scrypt:N:r:p:<salHex>:<hashHex>` (sin el carácter `$`). Parámetros: N=32768, r=8, p=1, clave de 64 bytes y sal aleatoria de 16 bytes.
- Sesión en cookie firmada y cifrada (`useSession` de h3) con `SESSION_SECRET` (mínimo 32 caracteres), de 12 horas de duración; cookie `HttpOnly`, `Secure` en producción y `SameSite=Lax`.
- La guardia valida la cookie existente con `unsealSession`, sin crear sesiones; `useSession` se usa solo para crear la sesión (login) y borrarla (logout).
- Comprobación del encabezado `Origin` en peticiones que modifican datos (protección CSRF), y API solo con JSON.
- Límite de 20 intentos de login fallidos por IP cada 5 minutos, en memoria (un solo proceso). Un login correcto reinicia el contador.
- `TRUST_PROXY=true` solo cuando la aplicación esté detrás de un proxy inverso de confianza; permite usar `X-Forwarded-For` para identificar la IP del cliente. Por defecto es `false`.
- El proxy inverso (nginx) debe reenviar el encabezado `Host` original para que la comprobación de `Origin` funcione.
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

- Polling HTTP. Pantalla de directo y panel de administración: cada ~2 s. Resto de pantallas públicas: cada 10-15 s.
- `GET /live` devuelve `revision` (de `tournaments.revision`). El cliente envía `?since=<revision>`; si no hay cambios, el servidor responde con un cuerpo mínimo `{ changed: false }`.
- Cada escritura de partido incrementa `tournaments.revision` en la misma transacción.
- La interfaz **conserva los últimos datos** si falla una petición, muestra un indicador discreto de "sin conexión" y reintenta (con espera creciente hasta un máximo). Una pantalla de TV nunca debe quedar en blanco por un fallo puntual.

## 6. Clasificación y reglas

La lógica vive en `server/services` como **funciones puras** (entran datos, salen resultados) para poder probarlas sin base de datos. Las reglas están en `BUSINESS_RULES.md`.

## 7. Archivos subidos (escudos)

- Se guardan en `UPLOADS_DIR`, **fuera del repositorio y del directorio de despliegue**.
- Solo PNG, JPEG y WebP (no SVG), con límite de tamaño (*propuesta: 2 MB*), nombre aleatorio y comprobación del tipo real del archivo.
- La base de datos guarda solo la ruta relativa. En producción puede servirlos nginx directamente.

## 8. Variables de entorno

| Variable | Uso |
|---|---|
| `DATABASE_PATH` | Ruta del archivo SQLite |
| `UPLOADS_DIR` | Carpeta de archivos subidos |
| `ADMIN_PASSWORD_HASH` | Hash scrypt de la contraseña de administración |
| `SESSION_SECRET` | Secreto de la cookie de sesión (mínimo 32 caracteres) |
| `TRUST_PROXY` | Confiar en las cabeceras del proxy inverso (`X-Forwarded-For`); `true` o `false` (por defecto) |

Se documentan en `.env.example` (sin valores reales). `.env` nunca se sube a Git.

## 9. Pantallas

La estructura de rutas y los componentes se definirán en `docs/UI_DESIGN.md` tras revisar el Figma. Propuesta de partida: las páginas públicas muestran el torneo actual y el selector de edición añade `?edicion=<id>` a la URL.
