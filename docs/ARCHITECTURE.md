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
  services/       # standings, fixtures, draw (lógica de negocio pura)
  utils/          # auth, validación, subida de archivos
shared/           # tipos compartidos entre cliente y servidor
tests/            # unitarios e integración
docs/
```

## 3. API

**Pública (solo lectura)**, siempre limitada al torneo visible y sin datos privados:

| Ruta | Contenido |
|---|---|
| `GET /api/tournaments` | Lista de torneos visibles y el actual |
| `GET /api/tournaments/:id` | Detalle y configuración pública |
| `GET /api/tournaments/:id/teams` · `/teams/:teamId` | Equipos y detalle con jugadores (sin correo del capitán) |
| `GET /api/tournaments/:id/groups` | Grupos con sus equipos |
| `GET /api/tournaments/:id/matches` | Partidos por jornada y fase |
| `GET /api/tournaments/:id/standings` | Clasificaciones por grupo, calculadas |
| `GET /api/tournaments/:id/live` | Partido en directo, clasificación provisional y próximo partido, con `revision` |

**Administración**, todo bajo `/api/admin/**`, protegido por middleware de servidor: login/logout, CRUD de torneos, equipos, jugadores, grupos, partidos, sorteo, generación de calendario, definición de cruces (manual, aleatoria o por clasificación), subida de escudos, importación CSV, y control en directo (`start`, `finish`, `goals`, `fouls` con `delta` de +1/−1).

Validación de entradas con un esquema por endpoint (*propuesta: Zod*). El servidor nunca confía en la validación del cliente.

## 4. Autenticación (ver ADR-014)

- Una contraseña única. Se guarda solo su **hash** (scrypt de `node:crypto`, sin dependencias) en la variable `ADMIN_PASSWORD_HASH`, con el formato `scrypt:N:r:p:<salHex>:<hashHex>` (sin el carácter `$`). Parámetros: N=32768, r=8, p=1, clave de 64 bytes y sal aleatoria de 16 bytes.
- Sesión en cookie firmada y cifrada (`useSession` de h3) con `SESSION_SECRET` (mínimo 32 caracteres), de 12 horas de duración; cookie `HttpOnly`, `Secure` en producción y `SameSite=Lax`.
- Comprobación del encabezado `Origin` en peticiones que modifican datos (protección CSRF), y API solo con JSON.
- Límite de 5 intentos de login fallidos por IP cada 15 minutos, en memoria (un solo proceso). Un login correcto reinicia el contador.
- `TRUST_PROXY=true` solo cuando la aplicación esté detrás de un proxy inverso de confianza; permite usar `X-Forwarded-For` para identificar la IP del cliente. Por defecto es `false`.
- El proxy inverso (nginx) debe reenviar el encabezado `Host` original para que la comprobación de `Origin` funcione.
- Middleware de servidor que protege `/api/admin/**` y middleware de ruta para las páginas de administración. Ocultar el menú **no** cuenta como protección.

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
