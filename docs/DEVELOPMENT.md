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
| `npm run verify:sharp` | Comprobar tras `npm run build` que `sharp` se carga y codifica WebP desde `.output` |
| `npm run test` | Ejecutar tests con Vitest |
| `npm run typecheck` | Comprobar los tipos con `nuxt typecheck` |
| `npm run db:generate` | Generar una migración a partir del esquema |
| `npm run db:migrate` | Aplicar las migraciones pendientes |
| `npm run auth:hash` | Generar `ADMIN_PASSWORD_HASH` (pide la contraseña sin mostrarla) |
| `npm run auth:secret` | Generar `SESSION_SECRET` (64 caracteres hexadecimales) |

`npm run build` puede mostrar un aviso de deprecación de Vite sobre `css.devSourcemap`. Procede del constructor de Vite propio de Nuxt 4.7.1 y es ruido esperado de la dependencia; no hace falta cambiar la configuración para ocultarlo.

### Autenticación en local

Genera el hash y el secreto y pégalos en `.env` (nunca se commitea):

1. `npm run auth:secret` imprime una línea `SESSION_SECRET=<64 caracteres hex>`.
2. `npm run auth:hash` pide la contraseña dos veces sin mostrar los caracteres e imprime una línea `ADMIN_PASSWORD_HASH=scrypt:...`. Exige un mínimo de 12 caracteres; usa una frase larga.
3. Copia ambas líneas en `.env`. En local deja `TRUST_PROXY=false`; en producción, detrás de Apache, usa `TRUST_PROXY=true` y asegúrate de que Apache reenvía el encabezado `Host`.
4. Arranca `npm run dev` y abre `http://localhost:3000/admin/login` para entrar en el panel. Si ya hay una sesión activa, `/admin/login` redirige a `/admin`.

El login permite 20 fallos por IP cada 5 minutos. En una red con NAT compartida, varios usuarios comparten ese límite; el contador está en memoria, así que reiniciar el servicio lo vacía.

`.env.example` contiene las claves vacías y los comentarios, sin valores reales.

## 4. Base de datos en local

La ruta del archivo SQLite se configura con `DATABASE_PATH`; su valor por defecto es `./data/puig.db`, una carpeta ignorada por Git. Se recrea con las migraciones y un script de datos de ejemplo (a definir en las fases 2 y 5). Los escudos subidos se guardan en la tabla `team_crests` dentro de ese mismo archivo SQLite (ADR-030); no se usa `UPLOADS_DIR` ni hace falta crear una carpeta de subidas. Los escudos estáticos `public/escudos` y el respaldo por nombre se retiraron (ADR-031): un equipo sin escudo subido muestra las iniciales.

Las migraciones se guardan en `server/database/migrations`. `npm run db:migrate` necesita que el journal `server/database/migrations/meta/_journal.json` esté commiteado, aunque todavía esté vacío; drizzle-kit lo usa para localizar y aplicar las migraciones generadas.

Flujo de migraciones:

1. Editar `server/database/schema.ts`.
2. Generar la migración con `npm run db:generate`.
3. Revisar el SQL generado en `server/database/migrations`.
4. Aplicar las migraciones pendientes con `npm run db:migrate`.

Los archivos SQL y la carpeta `meta/` (journal y snapshot) se commitean. Nunca se edita una migración ya commiteada: los cambios se hacen en una migración nueva.

**Despliegue en la VM:** sigue la [guía de despliegue](DEPLOYMENT.md) para systemd, Apache, copias y migraciones. Verifica que `DATABASE_PATH` señala al archivo persistente de la VM y aplica solo migraciones versionadas después de hacer una copia coherente. No ejecutes `db:generate` en la VM. La migración de P2 deja la selección en modo automático: antes del evento, marca explícitamente la edición real como activa y comprueba que es la edición publicada que devuelve `GET /api/tournaments` en `current`.

### Datos de demostración

`npm run db:seed:demo` recrea `data/demo.sqlite` (nunca la base habitual). Sin opciones prepara un partido de grupo en directo; acepta `--stage=semifinales`, `--stage=final` o `--stage=campeon` para dejar el cuadro en ese punto. Añade `--editions=2` (por ejemplo `npm run db:seed:demo -- --editions=2` o combinado con `--stage=final`) para crear además una edición anterior `finished` ya publicada, con cuatro equipos, un grupo, su calendario jugado y una final, y probar el selector público con `/?torneo=<id>`. La edición en curso sigue siendo la actual. Los equipos de demostración no tienen escudo subido y se muestran con las iniciales y el color de camiseta; no se generan escudos ni se usan archivos estáticos (ADR-031).

### Importar equipos y plantillas desde Google Forms

Guarda el CSV fuera del repositorio y expórtalo con comas, en UTF-8 (con o sin BOM). La vía habitual es **Administración → Equipos → torneo → Importar CSV**. Selecciona el archivo (máximo 256 KiB y 100 equipos), revisa los errores y avisos y, si usas «Solo el primer nombre», comprueba los cambios mostrados. Corrige los errores en el CSV y vuelve a seleccionarlo. Con una vista previa válida, confirma el torneo y los recuentos, y vuelve al listado para comprobar el resultado.

El servidor no guarda el archivo ni crea una copia de la base por cada importación web. Antes de usar datos reales, ensaya con datos ficticios en una base desechable y **detrás de Apache**: comprueba la vista previa, la importación y el rechazo de duplicados, que se conserva `Content-Length` hacia Nitro y que no quedan cuerpos ni vistas previas en ficheros temporales, registros o sistemas de monitorización. Comprueba también que la copia diaria configurada para SQLite se puede restaurar y haz una copia operativa antes de la primera importación real.

#### Alternativa sin la aplicación: comando local

Usa el id de un torneo existente y verifica que `DATABASE_PATH` apunta a la base correcta (por defecto, `./data/puig.db`; el comando también lee `.env`). Ejecuta primero la simulación:

```powershell
npm run db:import:teams -- --file "C:\fuera-del-repo\equipos.csv" --tournament 1
```

Revisa el resumen y corrige todos los errores. Añade `--first-word-only` a la simulación si quieres revisar qué nombres se reducirían a su primera palabra tras quitar los paréntesis. Un jugador duplicado es un error y bloquea todo el lote.

Detén la aplicación antes de importar. Repite el mismo comando, con las mismas opciones, y añade `--apply`:

```powershell
npm run db:import:teams -- --file "C:\fuera-del-repo\equipos.csv" --tournament 1 --apply
```

El comando muestra la ruta de la base y el torneo, guarda una copia de seguridad junto a la base (`<base>.bak-<fecha>`) y registra el lote en una sola transacción. Los mensajes se muestran solo en la consola; no incluyen la dirección de correo del capitán.

## 5. Git

- `main` siempre debe compilar y pasar los tests.
- Cada fase se desarrolla en una rama `fase-N-nombre` y se integra en `main` cuando cumple sus criterios de aceptación.
- Commits pequeños en inglés (`feat:`, `fix:`, `docs:`, `test:`). `.gitattributes` fuerza finales de línea LF.
- Nunca se suben: `.env`, la base de datos, `node_modules` ni archivos subidos; los escudos propios van dentro de la base SQLite.

## 6. Pruebas

- **Unitarias (obligatorias):** clasificación, desempates, calendario, sorteo y validaciones.
- **Integración:** operaciones críticas de base de datos y API (restricciones, cascadas, sumas atómicas, un solo partido en directo).
- Antes del torneo: ensayo completo con datos simulados de 16 equipos.

### Ensayo de Grupos y Calendario (bloque 7)

1. Con el servidor parado, utiliza una copia desechable de `data/demo.sqlite`. Si todavía no hay una base de demostración, créala con `npm run db:seed:demo`. Configura `DATABASE_PATH` con la ruta de la copia y `TOURNAMENT_TIMEZONE=Europe/Madrid` antes de iniciar `npm run dev`. La interfaz de Calendario y `/jornadas` muestran las horas de Madrid.
2. La edición estándar de la semilla ya tiene partidos. Para ensayar desde cero, crea **en la copia** otra edición con `POST /api/admin/tournaments` y el cuerpo `{"name":"Ensayo de calendario","status":"draft"}` mediante una sesión de administración. Desde `/admin/equipos`, elige ese borrador y da de alta siete equipos ficticios. Desde `/admin/grupos`, crea dos grupos y reparte los equipos 3/4 (o aplica el sorteo). Así se parte sin partidos y se conserva la edición estándar para comprobar los bloqueos.
3. En Calendario, guarda `2026-12-18`, `09:00`, 8 minutos de partido y 2 de pausa. Genera: deben aparecer tres jornadas y nueve partidos con diez minutos entre inicios. Regenera con confirmación; edita solo el primer partido a las `08:55` y comprueba que las demás horas se conservan. Puedes borrar el calendario y volver a generarlo; la asignación de equipos se conserva.
4. Comprueba que `/api/tournaments/{id}/matches` responde `404` mientras la edición está en borrador. Publícala con todos los partidos con hora y abre `/jornadas`. Para que `/jornadas` muestre esta edición, debe ser la edición pública actual: la web elige la edición en curso de fecha más reciente y, a igual fecha, la de mayor id. Inicia un partido de grupo y comprueba que no se puede regenerar ni borrar; finalízalo y comprueba que el bloqueo continúa.
5. Repite en tamaños de 1366 × 768 y 390 × 844. Detén el servidor y retira las variables de la sesión de PowerShell (`Remove-Item Env:DATABASE_PATH, Env:TOURNAMENT_TIMEZONE`) antes de volver a la base habitual.
