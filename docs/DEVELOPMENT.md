# DEVELOPMENT.md — Entorno y convenciones

## 1. Entorno local

- Windows 11, PowerShell. Node 26, npm, Git 2.56+, OpenCode.
- Repositorio: `C:\proyectos\el-puig-champions-league` (fuera de OneDrive).
- No hace falta servidor web ni de base de datos: `npm run dev` arranca la aplicación en `http://localhost:3000` y SQLite es un archivo local.

## 2. Versiones (propuesta, ver ADR-016)

Nuxt 4.7.1 · Drizzle ORM 0.45.4 + drizzle-kit 0.31.x · better-sqlite3 13.x · Tailwind 4 · Vitest. Se fijan en `package.json`, y la versión de Node en `engines` y `.nvmrc`.

## 3. Comandos

Disponibles desde la Fase 1:

| Comando | Función |
|---|---|
| `npm run dev` | Servidor de desarrollo en `http://localhost:3000` |
| `npm run build` / `npm run preview` | Compilar y probar la versión de producción |
| `npm run test` | Ejecutar tests con Vitest |
| `npm run typecheck` | Comprobar los tipos con `nuxt typecheck` |
| `npm run db:generate` | Generar una migración a partir del esquema |
| `npm run db:migrate` | Aplicar las migraciones pendientes |
| `npm run auth:hash` | Generar `ADMIN_PASSWORD_HASH` (pide la contraseña sin mostrarla) |
| `npm run auth:secret` | Generar `SESSION_SECRET` (64 caracteres hexadecimales) |

### Autenticación en local

Genera el hash y el secreto y pégalos en `.env` (nunca se commitea):

1. `npm run auth:secret` imprime una línea `SESSION_SECRET=<64 caracteres hex>`.
2. `npm run auth:hash` pide la contraseña dos veces sin mostrar los caracteres e imprime una línea `ADMIN_PASSWORD_HASH=scrypt:...`. Exige un mínimo de 12 caracteres; usa una frase larga.
3. Copia ambas líneas en `.env`. En local deja `TRUST_PROXY=false`; en producción, detrás de nginx, usa `TRUST_PROXY=true` y asegúrate de que nginx reenvía el encabezado `Host`.
4. Arranca `npm run dev` y abre `http://localhost:3000/admin/login` para entrar en el panel. Si ya hay una sesión activa, `/admin/login` redirige a `/admin`.

El login permite 20 fallos por IP cada 5 minutos. En una red con NAT compartida, varios usuarios comparten ese límite; el contador está en memoria, así que reiniciar el servicio lo vacía.

`.env.example` contiene las claves vacías y los comentarios, sin valores reales.

## 4. Base de datos en local

La ruta del archivo SQLite se configura con `DATABASE_PATH`; su valor por defecto es `./data/puig.db`, una carpeta ignorada por Git. Se recrea con las migraciones y un script de datos de ejemplo (a definir en las fases 2 y 5).

Las migraciones se guardan en `server/database/migrations`. `npm run db:migrate` necesita que el journal `server/database/migrations/meta/_journal.json` esté commiteado, aunque todavía esté vacío; drizzle-kit lo usa para localizar y aplicar las migraciones generadas.

Flujo de migraciones:

1. Editar `server/database/schema.ts`.
2. Generar la migración con `npm run db:generate`.
3. Revisar el SQL generado en `server/database/migrations`.
4. Aplicar las migraciones pendientes con `npm run db:migrate`.

Los archivos SQL y la carpeta `meta/` (journal y snapshot) se commitean. Nunca se edita una migración ya commiteada: los cambios se hacen en una migración nueva.

## 5. Git

- `main` siempre debe compilar y pasar los tests.
- Cada fase se desarrolla en una rama `fase-N-nombre` y se integra en `main` cuando cumple sus criterios de aceptación.
- Commits pequeños en inglés (`feat:`, `fix:`, `docs:`, `test:`). `.gitattributes` fuerza finales de línea LF.
- Nunca se suben: `.env`, la base de datos, archivos subidos, `node_modules`.

## 6. Pruebas

- **Unitarias (obligatorias):** clasificación, desempates, calendario, sorteo y validaciones.
- **Integración:** operaciones críticas de base de datos y API (restricciones, cascadas, sumas atómicas, un solo partido en directo).
- Antes del torneo: ensayo completo con datos simulados de 16 equipos.
