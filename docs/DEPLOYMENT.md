# Despliegue de El Puig Champions League

Guía para una VM Ubuntu con una instancia de Nuxt/Nitro detrás de Apache2. Un frontal gestionado por el centro termina HTTPS y reenvía HTTP a Apache en el puerto 80. Nitro escucha **solo en bucle local**. Los comandos se ejecutan como `champions` en la VM salvo donde se diga «desde el portátil». Ejecuta **un bloque cada vez** y comprueba el resultado antes de seguir. Las expresiones entre `<…>` son marcadores que debes sustituir en tu terminal; nunca subas los valores al repositorio. `champions.elpuig.xeill.net` es un ejemplo de dominio público.

## 1. Inspección inicial

| Estado | Hallazgo o comprobación |
|---|---|
| Verificado en el primer despliegue | Contenedor Ubuntu 26.04.1 LTS, 1 vCPU, 3,7 GiB de RAM y unos 148 GB libres; no admite swap. Node 26.x se instaló con NodeSource (`/usr/bin/node`); better-sqlite3 cargó y la compilación tardó unos 35 s con el límite de memoria documentado. |
| Verificado en el primer despliegue | Apache 2.4.66 en el puerto 80 con un vhost por nombre. El frontal termina HTTPS, conecta desde `<IP-PROXY-DELANTERO>`, conserva `Host` y envía la IP del cliente en `X-Forwarded-For`. Con datos ficticios funcionaron el login, la vista previa y la importación; Apache registró `Content-Length` y no se encontraron los nombres ficticios en sus logs. |
| Verificado en el primer despliegue | Copia manual correcta y cron de `champions` instalado para las 03:30, con salida en `/var/backups/el-puig/backup.log`. |
| Pendiente de verificar en la VM | Primera ejecución programada del cron, ensayo de restauración y arranque tras reiniciar. Comprobación desde móvil y portátil sin depender de la VPN del operador, incluidos vídeo y escudos. Comprobación de posibles temporales de petición que un grep posterior no detecta. |
| Pendiente de verificar con el administrador | Renovación TLS, redirección HTTP, aislamiento del origen, saneamiento de `X-Forwarded-For`, límites y esperas del frontal, almacenamiento temporal, registros y monitorización del frontal, política de actualizaciones y destino privado si se hacen copias externas. |

Desde el portátil:

```bash
ssh 'champions@<IP-DE-LA-VM>'
```

Comprueba la huella del servidor con el administrador por un canal conocido antes de aceptarla. Debes llegar al intérprete de la VM.

```bash
id
```

Comprueba que el usuario y el grupo previsto son `champions`.

```bash
sudo -v
```

Debe terminar sin error.

```bash
cat /etc/os-release
```

Comprueba que es Ubuntu; anota la versión.

```bash
uname -m
```

Anota la arquitectura: `x86_64` corresponde a `x64`; `aarch64`, a `arm64`.

```bash
nproc
```

El objetivo es `1`.

```bash
free -h
```

Comprueba la RAM total y la disponible antes de compilar; se esperan aproximadamente 4 GB de RAM total.

```bash
df -h /opt /var/lib /var/backups
```

Comprueba el espacio para el clon, la compilación, la base y 14 días de copias.

```bash
sudo ss -ltnp
```

Identifica los puertos de SSH y Apache (`80`; no se espera `443` en la VM). No debe haber un servicio ajeno en `3000`.

```bash
sudo systemctl is-active apache2
```

El servicio existente debería responder `active`.

```bash
sudo apache2ctl -M
```

Comprueba el estado de `proxy_module`, `proxy_http_module`, `headers_module`, `ssl_module` y `rewrite_module`. En §5 se habilitan los tres primeros. El frontal se ocupa de TLS y la redirección; este sitio no necesita cargar `ssl` ni `rewrite`.

```bash
ls -l /etc/apache2/sites-enabled
```

Anota qué ficheros están habilitados; no deshabilites ninguno por defecto.

```bash
sudo apache2ctl -S
```

Identifica el `VirtualHost` de origen en el puerto 80. Al principio solo estaba habilitado `000-default.conf`; tras el despliegue hay un vhost por nombre para el torneo. No crees uno duplicado.

```bash
sudo less '/etc/apache2/sites-available/<SITIO-EXISTENTE>.conf'
```

Lee el fichero que corresponda a la salida anterior, incluidos sus `Include`. Pulsa `q` para salir. **Adapta la configuración existente; no la sustituyas por la plantilla ni sobrescribas certificados, reglas de renovación o configuración de otros sitios.**

## 2. Herramientas y Node.js 26

En el primer despliegue se usó el repositorio APT de **NodeSource**, con Node 26.x en `/usr/bin/node`. Es el método que esperan las plantillas. El binario oficial de Node.js es una alternativa; elige solo uno.

```bash
sudo apt update
```

Debe actualizar los índices sin errores.

```bash
sudo apt install build-essential python3 git sqlite3 curl ca-certificates xz-utils openssl gpgv cron
```

Confirma que los paquetes se instalan. `build-essential` y `python3` (3.14.4 ya observado en Ubuntu 26.04) permiten compilar el módulo nativo si no hay binario precompilado.

```bash
sqlite3 --version
```

Debe mostrar la versión de SQLite, sin abrir ninguna base.

### NodeSource por APT (método usado)

Para una instalación nueva, guarda y revisa el script del repositorio de NodeSource antes de ejecutarlo como `root`. Si ya está configurado, comprueba el origen de `nodejs` con `apt-cache policy nodejs` sin volver a instalar el repositorio.

```bash
DESCARGA=$(mktemp -d)
```

Debe crear un directorio temporal fuera del clon.

```bash
curl -fsSLo "$DESCARGA/setup_26.x" https://deb.nodesource.com/setup_26.x
```

Debe guardar el script de la serie 26. Revísalo, por ejemplo con `less "$DESCARGA/setup_26.x"`, antes de continuar.

```bash
sudo bash "$DESCARGA/setup_26.x"
```

Debe configurar el repositorio APT de NodeSource para la serie 26.

```bash
apt-cache policy nodejs
```

Comprueba que la versión candidata es 26.x y que procede de NodeSource.

```bash
sudo apt install nodejs
```

Debe instalar Node y npm. Comprueba con `command -v node` que se usa `/usr/bin/node` y con `node --version` que es 26.x.

### Binario oficial de Linux (alternativa)

La [descarga oficial de Node.js](https://nodejs.org/en/download) y el [índice de la serie 26](https://nodejs.org/dist/latest-v26.x/) mostraban **v26.15.0 LTS** el 14 de diciembre de 2026. Confirma si hay un parche posterior y usa la misma versión en todas las rutas. Verifica las [sumas firmadas de Node.js](https://github.com/nodejs/node#verifying-binaries) antes de extraer el binario.

```bash
DESCARGA=$(mktemp -d)
```

Debe terminar sin error y dejar una ruta temporal en `DESCARGA`.

```bash
cd "$DESCARGA"
```

La descarga y su verificación se hacen fuera del repositorio.

```bash
VERSION=v26.15.0
```

Usa aquí la versión 26.x confirmada.

```bash
ARQUITECTURA=x64
```

Si `uname -m` devolvió `aarch64`, escribe `ARQUITECTURA=arm64` en su lugar. Si devolvió otra arquitectura, consulta los binarios oficiales antes de seguir.

```bash
curl -fsSLO "https://nodejs.org/dist/$VERSION/node-$VERSION-linux-$ARQUITECTURA.tar.xz"
```

Debe descargar el archivo sin error.

```bash
curl -fsSLO "https://nodejs.org/dist/$VERSION/SHASUMS256.txt.asc"
```

Debe descargar el manifiesto firmado de esa misma versión.

```bash
curl -fsSLo nodejs-keyring.kbx https://github.com/nodejs/release-keys/raw/HEAD/gpg/pubring.kbx
```

Debe descargar el llavero público del proyecto Node.js.

```bash
gpgv --keyring "$PWD/nodejs-keyring.kbx" --output SHASUMS256.txt SHASUMS256.txt.asc
```

Debe indicar una firma válida. Si falla, no instales el binario.

```bash
sha256sum --check --ignore-missing SHASUMS256.txt
```

El archivo de Linux descargado debe figurar como `OK`.

```bash
sudo mkdir "/opt/node-$VERSION"
```

El directorio debe ser nuevo y pertenecer a `root`. Si ya existe, comprueba la instalación anterior en vez de extraer encima.

```bash
sudo tar -xJf "node-$VERSION-linux-$ARQUITECTURA.tar.xz" -C "/opt/node-$VERSION" --strip-components=1 --no-same-owner
```

Debe extraer los binarios sin errores.

```bash
sudo ln -sT "/opt/node-$VERSION" /opt/node26
```

En una instalación nueva debe crear el enlace. Si ya existe, verifica su destino y acuerda el cambio de versión antes de reemplazarlo.

```bash
export PATH="/opt/node26/bin:$PATH"
```

Hazlo al empezar cada sesión de mantenimiento si elegiste el binario oficial. En ese caso, ajusta `ExecStart` de la unidad a `/opt/node26/bin/node`, `node_bin` de `deploy/deploy.sh` a `/opt/node26/bin` y la ruta del chequeo de autenticación de §3. La instalación por APT conserva `/usr/bin`.

```bash
node --version
```

Debe devolver la versión elegida, por ejemplo `v26.15.0`.

```bash
npm --version
```

Debe mostrar la versión de npm incluida en la descarga.

## 3. Directorios, clon y configuración

| Ruta | Uso |
|---|---|
| `/opt/el-puig` | Clon y compilación, accesibles por `champions`. |
| `/var/lib/el-puig/puig.sqlite` | Base persistente, propiedad de `champions`; el directorio debe permitir también el WAL y SHM. |
| `/etc/el-puig/app.env` | Configuración de systemd: `root:champions`, modo `0640`. |
| `/var/backups/el-puig` | Copias privadas de SQLite, propiedad de `champions`, fuera del clon. |

Los pasos de creación son para un primer despliegue. Si alguna de estas rutas ya existe, inspecciona el propietario y el uso antes de modificarla. No reclones ni pises una base o configuración que esté en uso. Los escudos subidos se guardan en la propia base SQLite (`team_crests`, ADR-030): no hay directorio de subidas que crear, servir con Apache ni copiar aparte, y las copias de `/var/lib/el-puig/puig.sqlite` los incluyen.

```bash
sudo install -d -o champions -g champions -m 0750 /opt/el-puig /var/lib/el-puig
```

Comprueba que ambos directorios son accesibles por `champions`.

```bash
sudo install -d -o champions -g champions -m 0700 /var/backups/el-puig
```

El directorio de copias debe quedar privado.

```bash
sudo install -d -o root -g champions -m 0750 /etc/el-puig
```

`champions` puede acceder al directorio; `root` lo administra.

```bash
git clone --branch main https://github.com/aspersan/el-puig-champions-league.git /opt/el-puig
```

El destino debe estar vacío. El repositorio público se clona por HTTPS sin credenciales de GitHub.

```bash
cd /opt/el-puig
```

Los comandos de compilación y migración parten de este directorio.

```bash
git status --short --branch
```

Debe indicar `main` con seguimiento de `origin/main` y sin cambios.

```bash
sudo install -o root -g champions -m 0640 deploy/app.env.example /etc/el-puig/app.env
```

Solo si el destino no existe. No copies valores reales al fichero de ejemplo.

```bash
npm run auth:hash
```

En la terminal interactiva, introduce y repite la contraseña de al menos 12 caracteres. Copia en privado solo el valor de `ADMIN_PASSWORD_HASH` (empieza por `scrypt:`). El script del proyecto no recibe la contraseña como argumento.

```bash
openssl rand -hex 32
```

Genera 64 caracteres hexadecimales para `SESSION_SECRET`. Alternativa equivalente del proyecto: `npm run auth:secret`.

```bash
sudoedit /etc/el-puig/app.env
```

Rellena `ADMIN_PASSWORD_HASH` y `SESSION_SECRET`, conservando las comillas simples. En el **primer despliegue**, para probar con datos ficticios detrás de Apache, cambia temporalmente la línea de la base a `DATABASE_PATH=/var/lib/el-puig/ensayo.sqlite`. En producción será exactamente `DATABASE_PATH=/var/lib/el-puig/puig.sqlite`, sin comillas ni espacios; `deploy.sh` comprueba esa línea.

- `TOURNAMENT_TIMEZONE=Europe/Madrid` interpreta la fecha y hora del calendario; no obliga a cambiar la zona horaria del sistema.
- `NODE_ENV=production` activa, entre otras cosas, la cookie de sesión `Secure`.
- `NITRO_HOST=127.0.0.1` y `NITRO_PORT=3000` son los nombres que usa el preset Node de esta versión del proyecto. [Nitro](https://nitro.build/deploy/runtimes/node) y [Nuxt](https://nuxt.com/docs/4.x/getting-started/deployment#nodejs-server) documentan también `HOST` y `PORT`; usa los nombres `NITRO_*` de la plantilla. No configures TLS en Nitro: termina en el frontal del centro.
- Mantén `TRUST_PROXY=false`. Esa variable solo afecta a la IP usada para el límite de intentos de login; con `false`, las peticiones de Apache comparten el mismo límite. Ver una IP de cliente en el log no prueba que sea imposible falsearla. Antes de habilitarla, valida con el administrador que solo el frontal de confianza alcanza el vhost, que el frontal reemplaza los valores de `X-Forwarded-For` aportados por el cliente y que el primer valor que recibe Nitro es la IP comprobada. Compruébalo con una cabecera de prueba enviada por el cliente en un ensayo controlado. No expongas `3000` al exterior.
- `EnvironmentFile` de systemd **no es un script de shell** y no expande `$` como Bash. El hash de este proyecto ni siquiera contiene `$`, aunque la contraseña escrita en el prompt sí puede tenerlo. No añadas barras para escapar `$`, no uses `source`, `export` ni interpolación para construir este fichero y no vuelques el entorno con `systemctl show`. Edita los valores literales entre comillas simples y no crees un `.env` con secretos dentro del clon.

```bash
stat -c '%U:%G %a %n' /etc/el-puig/app.env
```

Debe mostrar `root:champions 640`, sin imprimir el contenido.

```bash
sudo systemd-run --wait --pipe --collect --uid=champions --gid=champions --working-directory=/opt/el-puig --property=EnvironmentFile=/etc/el-puig/app.env /usr/bin/node --input-type=module -e 'import { isSupportedPasswordHash } from "./server/utils/password.ts"; if (!isSupportedPasswordHash(process.env.ADMIN_PASSWORD_HASH ?? "") || !/^[0-9a-f]{64}$/.test(process.env.SESSION_SECRET ?? "")) process.exit(1); console.log("Configuración de autenticación válida")'
```

Debe mostrar `Configuración de autenticación válida`, sin mostrar el hash ni el secreto. Confirma la contraseña con un login HTTPS en §5; el chequeo de formato no verifica la contraseña elegida.

## 4. Compilar, migrar y arrancar

### Memoria antes de compilar

La protección principal es compilar una sola vez, sin compilaciones concurrentes, con `NODE_OPTIONS=--max-old-space-size=2560`. En el contenedor (1 vCPU, 3,7 GiB de RAM) el build terminó en unos 35 s. `swapon` devolvió `Operation not permitted`: **no hay swap disponible en esa plataforma**. No crees un fichero de swap ni edites `fstab` en ese contenedor.

### Swap opcional, solo si la plataforma lo permite

En otra VM que sí permita swap, puedes preparar 2 GiB como margen si no hay suficiente. Confirma la política con el administrador. No sobrescribas un swap existente. Los pasos con `dd` son para un sistema de archivos local compatible (por ejemplo, ext4); si es Btrfs u otro sistema con reglas especiales, acuerda cómo crearlo antes de ejecutar estos pasos.

```bash
swapon --show
```

Si ya hay suficiente swap, no añadas otro fichero sin motivo.

```bash
findmnt -no FSTYPE -T /
```

Comprueba el sistema de archivos donde quedaría el fichero.

```bash
sudo test ! -e /swapfile-el-puig
```

Debe terminar sin salida y con código cero; si la ruta existe, no sigas.

```bash
sudo install -m 0600 /dev/null /swapfile-el-puig
```

El fichero vacío queda accesible solo por `root`.

```bash
sudo dd if=/dev/zero of=/swapfile-el-puig bs=1M count=2048 status=progress
```

Debe escribir 2 GiB en ese fichero concreto.

```bash
sudo mkswap /swapfile-el-puig
```

Debe reconocer el nuevo espacio de intercambio.

```bash
sudo swapon /swapfile-el-puig
```

Debe activarlo sin error. Si devuelve `Operation not permitted`, detente y no añadas la entrada a `fstab`.

```bash
sudoedit /etc/fstab
```

Añade una sola vez esta línea si quieres mantenerlo tras reiniciar:

```fstab
/swapfile-el-puig none swap sw 0 0
```

```bash
sudo findmnt --verify
```

Comprueba que no hay errores en `fstab`.

```bash
swapon --show
```

Debe listar el fichero con unos 2 GiB. Comprueba de nuevo tras el reinicio de prueba.

### Vigilar el consumo

En una segunda sesión SSH, mientras compila la primera:

```bash
vmstat 2
```

Vigila la memoria disponible con `free -h` y, donde haya swap, la actividad sostenida de intercambio (`si`/`so` en `vmstat`). Pulsa `Ctrl+C` para salir. El límite de 2560 MiB afecta al *heap* antiguo de cada proceso Node, no al consumo total. No compiles durante el torneo. Si falla por memoria, revisa `sudo journalctl -k -b` si el contenedor lo permite, o consulta al administrador por el límite de memoria. Conserva o recupera la salida anterior (§6); no migres ni uses una compilación parcial.

### Instalación y primera compilación

```bash
npm ci --include=dev
```

Debe instalar lo bloqueado en `package-lock.json`. Se incluyen dependencias de desarrollo para compilar y migrar en la VM. No uses `sudo npm` ni copies `node_modules` de Windows.

Con npm 11 los scripts de instalación están bloqueados por defecto y `npm ci --include=dev` muestra este aviso (no es un error del despliegue):

```text
4 packages have install scripts not yet covered by allowScripts:
  better-sqlite3@13.2.0 (install: node-gyp rebuild)
  esbuild@0.18.20 (postinstall: node install.js)
  esbuild@0.25.12 (postinstall: node install.js)
  esbuild@0.28.2 (postinstall: node install.js)

Run `npm install-scripts ls` to review, or `npm install-scripts approve <pkg>` to allow.
```

Es inocuo porque `better-sqlite3` y `sharp` usan binarios precompilados o paquetes opcionales de plataforma y la compilación se completó sin ejecutar esos scripts. **No apruebes scripts solo para silenciar el aviso**: aprobar la reconstrucción sintética de `better-sqlite3` con `node-gyp` podría lanzar una compilación desde código fuente en la VM de 1 vCPU. No uses `--allow-scripts`, `dangerously-allow-all-scripts`, `allowScripts` ni `--omit=optional` en el despliegue; comprueba el módulo y el resultado de la compilación.

En la VM, antes de desplegar, comprueba que no hay configuración ajena de npm que apruebe scripts:

```bash
npm config get allow-scripts dangerously-allow-all-scripts strict-allow-scripts ignore-scripts
```

`dangerously-allow-all-scripts`, `strict-allow-scripts` e `ignore-scripts` deben valer `false`, y `allow-scripts` no debe listar paquetes aprobados ni venir de un `.npmrc` o variable de entorno ajena. Si aparece algo distinto, averigua su origen y retíralo antes de continuar.

```bash
node --input-type=module -e 'import Database from "better-sqlite3"; const db = new Database(":memory:"); console.log(db.prepare("SELECT 1 AS ok").get()); db.close()'
```

Debe mostrar `{ ok: 1 }`. Comprueba si el módulo se carga en Linux sin acceder a la base del torneo. Si falla, revisa `node --version`, `python3 --version`, las herramientas de compilación y la salida de `npm ci`; no reutilices un binario de Windows.

```bash
install -m 0644 '<RUTA-DEL-VIDEO-MP4-AUTORIZADO>' public/brand/portada-lateral.mp4
```

Hazlo **antes de compilar**. El vídeo de terceros lo proporciona el centro; súbelo a una ruta privada si todavía no está en la VM. No se guarda en Git.

```bash
git check-ignore public/brand/portada-lateral.mp4
```

Debe devolver la ruta del vídeo como ignorada.

```bash
NODE_OPTIONS=--max-old-space-size=2560 NITRO_PRESET=node-server npm run build
```

Debe completarse con `.output/server/index.mjs`.

```bash
ls -lh .output/server/index.mjs .output/public/brand/portada-lateral.mp4
```

Comprueba que existen la entrada de Nitro y el vídeo copiado en la salida.

```bash
npm run verify:sharp
```

El comando carga `sharp` desde `.output` con `import()` (como los chunks compilados) y con `require()`, y comprueba que ambos codifican una imagen WebP de prueba; sale con error si alguno falla. No basta con que existan `.output/server/node_modules/sharp` y `@img/sharp-linux-x64`: el rastreador de Nitro puede dejar incompleta la carpeta `sharp/dist` de la salida (por ejemplo, sin los archivos `.cjs` o sin `dist/` completo), y entonces las subidas responderán `503 crest_processing_unavailable` aunque la aplicación arranque. Si el comando falla o `deploy.sh` muestra `ADVERTENCIA: sharp no se carga desde la salida compilada; las subidas de escudos fallarán`, revisa `npm ci` y la compilación y corrige la salida antes de dar el despliegue por bueno; no copies `node_modules` desde Windows ni instales solo el binario de Windows. Tras el primer arranque con una base de ensayo, haz una subida sintética desde el bloque «Escudo» de un equipo ficticio (un PNG o JPEG pequeño): debe responder `200` con `badgePath` `/api/tournaments/<id>/crests/<equipo>-<huella>.webp`, y esa URL debe servirse como `image/webp` con `Cache-Control: public, max-age=31536000, immutable`. Prueba también a cambiarlo y quitarlo. Si la subida devuelve `503`, detente y revisa los módulos anteriores.

```bash
umask 077
```

Los siguientes ficheros nuevos de la base quedan privados en esta sesión.

```bash
DATABASE_PATH=/var/lib/el-puig/ensayo.sqlite npm run db:migrate
```

Solo para la instalación inicial de ensayo, con el servicio parado y la misma ruta que en `app.env`. Debe aplicar las migraciones versionadas. Si se reusa una base de ensayo, haz antes una copia con `.backup`. El comando **requiere** `DATABASE_PATH` en su entorno; no lee el `EnvironmentFile` de systemd. **Nunca uses `db:generate` en la VM.** Para la base de producción sigue el paso de cambio de base al final de §5.

```bash
sudo install -o root -g root -m 0644 deploy/el-puig.service /etc/systemd/system/el-puig.service
```

Instala la [unidad](../deploy/el-puig.service) solo si no existe; ante una unidad existente, antes compárala y adapta las diferencias. El servicio reinicia tras fallo con una espera de 5 s; el endurecimiento deja escribible `/var/lib/el-puig`, sin hacer escribible el clon desde la unidad.

```bash
sudo systemd-analyze verify /etc/systemd/system/el-puig.service
```

Debe terminar sin errores de esta unidad.

```bash
sudo systemctl daemon-reload
```

El gestor carga la unidad.

```bash
sudo systemctl enable --now el-puig.service
```

Debe habilitar el arranque automático y arrancar el servicio.

```bash
sudo systemctl status el-puig.service --no-pager
```

Comprueba `active (running)`.

```bash
sudo ss -ltnp 'sport = :3000'
```

Nitro debe escuchar únicamente en `127.0.0.1:3000`.

```bash
curl --noproxy '*' -fsS http://127.0.0.1:3000/api/health
```

Debe responder `{"ok":true}`. Esta ruta comprueba el proceso, no la base.

```bash
curl --noproxy '*' -fsS http://127.0.0.1:3000/api/tournaments
```

Debe devolver JSON con `current` y `tournaments`; en una base vacía, `current` es `null`. Esto sí ejercita SQLite y las migraciones.

```bash
sudo journalctl -u el-puig.service -b -n 50 --no-pager
```

Comprueba que no hay fallos de arranque, permisos, migraciones o módulos nativos.

## 5. Apache, frontal HTTPS y prueba del CSV

### Topología del frontal

El frontal del centro termina TLS y reenvía las peticiones HTTP al vhost `champions.elpuig.xeill.net` de Apache en el puerto 80. En el primer despliegue se comprobó que la conexión vino de una única dirección (`<IP-PROXY-DELANTERO>`), que se conservó `Host` y que el frontal envió la IP del cliente en `X-Forwarded-For`.

**Pendiente de verificar con el administrador**:

- ¿Cómo se gestionan la renovación TLS, la redirección del HTTP público y el aislamiento del puerto 80 del origen?
- ¿El frontal sustituye `X-Forwarded-For` si el cliente ya lo envía? La comprobación de una petición normal no basta para activar `TRUST_PROXY`.
- ¿Qué límites de tamaño y tiempos aplica el frontal? El CSV de ensayo llegó con longitud conocida, pero falta confirmar el límite configurado y si se almacenan cuerpos transitoriamente.
- ¿Se registran cuerpos de petición o respuesta en logs, trazas, WAF o monitorización del frontal? La aplicación usa polling HTTP; no necesita WebSockets ni streaming.

La guardia de la aplicación usa **`Host`**, no `X-Forwarded-Host`, para compararlo con `Origin` (incluido el login). En h3, `getRequestProtocol` reconoce `X-Forwarded-Proto: https`; `getRequestHost` solo usa `X-Forwarded-Host` si se solicita explícitamente. Nitro escucha por HTTP detrás de Apache. La cookie `puig_admin_session` es `Secure` porque `NODE_ENV=production`, independientemente de esas cabeceras; es el navegador el que exige el **HTTPS público** para enviarla. Prueba `/admin/login` **solo** en `https://<DOMINIO>`, nunca por `http://<IP-DE-LA-VM>`. No uses una redirección HTTP→HTTPS en el origen: el frontal ya habla HTTP con el origen y podría provocar un bucle.

### Configurar únicamente el vhost necesario

Vuelve a revisar `sites-enabled`, `apache2ctl -M` y `apache2ctl -S` (§1) antes de editar. Si el único sitio es el `000-default.conf` inspeccionado, añade un vhost con nombre que coincida con el dominio; deja intacto el sitio por defecto. Si el administrador ya ha adaptado otro vhost para el torneo, usa ese fichero y no crees uno duplicado. La [plantilla](../deploy/apache-el-puig.conf.example) incluye comentada una restricción `Require ip` opcional para el frontal.

```bash
sudo a2enmod proxy proxy_http headers
```

Debe indicar que se habilitan los módulos necesarios; aún no se ha recargado Apache.

```bash
less deploy/apache-el-puig.conf.example
```

Lee el ejemplo desde `/opt/el-puig`. `ProxyPreserveHost On` conserva `Host` y `RequestHeader set X-Forwarded-Proto "https"` fija el esquema público al reenviar a Nitro. Apache no borra el `X-Forwarded-For` del frontal; con `TRUST_PROXY=false` la aplicación no lo usa para limitar el login. El tiempo de espera del proxy es de 60 s. El `LogFormat` registra `host=`, `xff=`, `xfp=` y `len=` sin guardar el cuerpo, cookies ni consultas. `xfp` muestra el valor **después de `mod_headers`**; no demuestra qué valor mandó el frontal.

```bash
sudoedit /etc/apache2/sites-available/el-puig.conf
```

Adapta el ejemplo. Antes de habilitar el `Require ip` opcional, confirma con el administrador cómo se restringe el acceso al origen y sustituye `<IP-PROXY-DELANTERO>` solo en la VM. Si has identificado un fichero existente para este dominio, edita ese en su lugar.

```bash
sudo a2ensite el-puig.conf
```

Solo si añadiste ese sitio nuevo. Debe quedarse habilitado junto al existente.

```bash
sudo apache2ctl configtest
```

Debe devolver `Syntax OK`. Si no, corrige el fichero antes de recargar.

```bash
sudo systemctl reload apache2
```

Debe recargar sin error.

```bash
sudo apache2ctl -S
```

Comprueba que el vhost del dominio apunta al fichero correcto en el puerto 80.

```bash
curl -sSI 'http://<DOMINIO>/'
```

Desde el portátil, si el frontal admite conexiones HTTP, debe redirigir a `https://<DOMINIO>/`; nunca debe servir la aplicación por HTTP público.

```bash
curl -fsS 'https://<DOMINIO>/api/health'
```

Debe devolver `{"ok":true}` sin `-k`, confirmando que el dominio llega a Nitro con un certificado válido.

```bash
curl -fsS 'https://<DOMINIO>/api/tournaments'
```

Debe devolver el listado de la aplicación. Abre `https://<DOMINIO>/admin/login`, inicia sesión e inspecciona el atributo `Secure` de la cookie en las herramientas del navegador sin copiar su valor. Si obtienes `403 forbidden_origin`, comprueba el `Host` original en todo el recorrido; un `500 server_misconfigured` indica un problema de hash o secreto.

### Ensayar el CSV a través del frontal y Apache

**Comprobado en el primer despliegue con datos ficticios:** el login por HTTPS público, la vista previa y la importación funcionaron. Las peticiones de importación mostraron `len=` con `Content-Length` en Apache. Una búsqueda de los nombres ficticios sin distinguir mayúsculas en `/var/log/apache2` no encontró coincidencias. Eso no demuestra que el frontal no registre cuerpos ni que ningún proxy haya creado temporales.

El puerto 80 de origen no sustituye este ensayo: prueba **navegador → frontal HTTPS → Apache → Nitro**. Usa solo `ensayo.sqlite` o una instancia de ensayo aislada y un torneo ficticio en borrador. Nunca ensayes sobre la base real. Un CSV de 256 KiB viaja en un JSON mayor: `LimitRequestBody 2097152` limita el JSON a 2 MiB y Nitro verifica además los 256 KiB del CSV decodificado. Ni el frontal ni Apache deben forzar `proxy-sendcl`, `proxy-sendchunked`, `force-proxy-request-1.0` o equivalentes, ni filtrar, reescribir, volcar o guardar cuerpos. Con una longitud conocida desde el cliente, debe llegar `Content-Length` a Nitro; no lo inventes como cabecera fija.

1. Verifica primero qué base tiene abierta Nitro. Después de consultar `/api/tournaments`, ejecuta:

   ```bash
   sudo ls -l "/proc/$(systemctl show -p MainPID --value el-puig.service)/fd"
   ```

   Debe aparecer `/var/lib/el-puig/ensayo.sqlite`. Si no, no hagas la prueba. Crea desde el panel un torneo ficticio en borrador.

2. Prepara un marcador nuevo en la VM y usa la misma terminal para buscarlo después:

   ```bash
   MARCA="PUIG-ENSAYO-$(date -u +%Y%m%dT%H%M%SZ)"
   ```

   Identifica el lote sin utilizar nombres ni correos reales.

   ```bash
   CSV=$(mktemp --suffix=.csv)
   ```

   El fichero se crea fuera del clon, solo accesible por el usuario.

   ```bash
   node -e 'const marca=process.argv[1]; const cabeceras=["Nombre del equipo","Curso","Color de la camiseta","Capitán (jugador 1)",...Array.from({length:11},(_,i)=>`Jugador ${i+2}`),"Correo del Capitán","Escudo"]; const fila=[marca,"Ensayo","Azul","Capitán Ficticio",...Array(11).fill(""),"",`${marca}-SOLO-CUERPO-${"x".repeat(250000)}`]; process.stdout.write(`${cabeceras.join(",")}\n${fila.join(",")}\n`)' "$MARCA" > "$CSV"
   ```

   El texto de relleno está en una columna ignorada y permite ensayar un cuerpo grande con un solo equipo.

   ```bash
   wc -c "$CSV"
   ```

   Debe medir unos 250 000 bytes, menos de 262 144.

   ```bash
   printf '%s\n' "$CSV"
   ```

   Anota la ruta. Desde el portátil, descarga únicamente este CSV ficticio:

   ```bash
   scp 'champions@<IP-DE-LA-VM>:<RUTA-DEL-CSV-SINTETICO>' .
   ```

   Debe copiar un único fichero local.

3. Antes de enviar el CSV, comprueba los logs y posibles temporales con el administrador. Usa el formato de acceso sin cuerpo, consultas ni cookies de la plantilla. Revisa también `ErrorLog`, syslog/journal, módulos de auditoría o volcado (`mod_dumpio`, WAF, filtros), destinos canalizados y monitorización de los **dos proxies**. No actives el registro de cuerpos para esta prueba.

   Para detectar ficheros transitorios (incluidos los que se borrarían antes de un `grep`), en una ventana de ensayo y con autorización, observa las operaciones de fichero de los procesos implicados. Si `strace` está disponible, desde otra terminal:

   ```bash
   sudo strace -f -e trace=%file -p '<PID-MAESTRO-APACHE>' -p '<PID-HIJO-APACHE>' -p '<PID-NITRO>' -o /root/el-puig-ensayo-archivos.trace
   ```

   Repite `-p` por cada trabajador de Apache que ya exista. El registro privado contiene solo operaciones y rutas de fichero, no buffers. Pide al administrador una comprobación equivalente en el frontal; su configuración y sus directorios de temporales están **Pendiente de verificar con el administrador**. Si no puedes observar transitorios en cualquiera de los saltos, la ausencia de spooling queda pendiente: un `grep` posterior no basta para declararla verificada.

4. En **Administración → Equipos → torneo ficticio → Importar CSV**, elige el fichero. En la pestaña **Red** del navegador comprueba solicitud y estado, sin guardar archivos HAR: vista previa `200` con un equipo y un jugador; importar `201`; al volver, el equipo debe aparecer una sola vez. Repite la vista previa y comprueba el error de duplicado. Un `400 invalid_request` con fichero válido puede indicar que se ha perdido `Content-Length`; el `200` de vista previa y el `201` de confirmación prueban que Nitro recibió longitud conocida. Un `413` en este fichero indica que algún límite de la cadena no coincide con lo previsto.

5. Comprueba en Apache las dos peticiones de importación. Adapta la ruta si el vhost usa otro fichero:

   ```bash
   sudo grep -E 'POST /api/admin/tournaments/[0-9]+/teams/import(/preview)? .*len=[1-9][0-9]*' /var/log/apache2/el-puig-access.log
   ```

   En las líneas de la hora del ensayo, comprueba los estados `200` y `201`, `host` con el dominio público y `len` con un valor numérico positivo. `len` acredita la longitud en Apache; la respuesta de Nitro valida el resto del recorrido. `xfp="https"` solo confirma que Apache aplicó su regla.

6. Si activaste la traza, detenla con `Ctrl+C`. Revisa aperturas, creaciones y borrados de temporales durante las peticiones. Busca el nombre ficticio (o el marcador usado como nombre) sin distinguir mayúsculas:

   ```bash
   sudo grep -rilaF -- "$MARCA" /var/log/apache2
   ```

   No debe mostrar ninguna coincidencia. Adapta las rutas a los destinos del sitio; usa el mismo `grep` sobre los temporales del ensayo que hayas identificado. El CSV sintético que creaste tú sí contiene el marcador; un archivo inesperado o la falta de acceso requieren investigación.

   ```bash
   sudo journalctl -u apache2 -u el-puig.service --since today --no-pager | grep -qF -- "$MARCA"
   ```

   El resultado esperado es código `1` (sin coincidencia), no un error de lectura. Pide al administrador que repita la búsqueda en logs, temporales y monitorización del frontal, incluidos registros rotados del intervalo si los hay. No busques en la base de ensayo ni sus copias: el nombre del equipo sí debe persistirse allí. No compartas la traza ni los logs.

7. Usa la base de ensayo también para probar la restauración y el reinicio (§§7–8). No uses CSV reales hasta confirmar la ausencia de cuerpos persistidos o registrados en toda la cadena.

### Cambiar de la base de ensayo a producción

```bash
sudo systemctl stop el-puig.service
```

Comprueba que el servicio está parado. Si ya hay una base de producción, no la sustituyas por la de ensayo: haz una copia previa con `bash deploy/backup-db.sh before-migrate` y conserva su ruta. Si la ruta de producción todavía no existe, no hay base previa que copiar.

```bash
sudoedit /etc/el-puig/app.env
```

Selecciona `DATABASE_PATH=/var/lib/el-puig/puig.sqlite` y conserva los permisos de §3.

```bash
DATABASE_PATH=/var/lib/el-puig/puig.sqlite npm run db:migrate
```

Desde `/opt/el-puig`, debe aplicar las migraciones a la base persistente.

```bash
stat -c '%U:%G %a %n' /var/lib/el-puig/puig.sqlite
```

Debe pertenecer a `champions` y no ser accesible por otros usuarios.

```bash
sudo systemctl start el-puig.service
```

Repite los dos chequeos de API y comprueba que Nitro abrió la base esperada. Conserva los datos ficticios separados de producción.

## 6. Actualizar y volver a una versión anterior

Reserva una ventana sin partidos y avisa al operador. Asegúrate de conservar una copia autorizada del vídeo fuera del clon. Arranca como `champions`: solo `systemctl` se ejecuta mediante `sudo`. Los scripts del clon se invocan con `bash`; así funcionan aunque al copiarlos desde Windows se pierda el permiso de ejecución. Para una copia operativa que se ejecuta directamente, usa `chmod +x` (§7).

```bash
cd /opt/el-puig
```

Debes estar en el clon de producción.

```bash
git status --short --branch
```

El clon debe estar limpio y sin commits locales pendientes de subir. Para los despliegues habituales debe seguir `origin/main`; si aún está en la rama anterior, haz primero el cambio indicado a continuación.

### Cambiar un clon existente a `main` (una sola vez)

Si la VM aún está en `fase-11-ui-base`, espera a que los cambios aprobados, incluido `branch=main` en `deploy/deploy.sh`, estén en `origin/main`. Desde `/opt/el-puig`, anota primero el commit de la versión desplegada para poder identificar la compilación anterior si hay que revertir:

```bash
git rev-parse HEAD
```

```bash
git fetch origin
```

```bash
git checkout main
```

Comprueba con `git status --short --branch` que `main` sigue a `origin/main`. Si la rama local ya existía y no tiene seguimiento, configúralo con `git branch --set-upstream-to=origin/main main`.

```bash
git pull --ff-only
```

Si falla, detente y revisa la divergencia antes de desplegar. Si termina correctamente, continúa con el script de abajo. En este primer despliegue tras el cambio, conserva el commit anotado antes del `checkout` junto con la copia previa: identifica la versión que se estaba ejecutando, aunque el script anote el commit de `main` ya actualizado.

### Ejecutar el despliegue

`deploy.sh` exige la rama `main`.

```bash
bash deploy/deploy.sh
```

El [script](../deploy/deploy.sh) detiene el servicio, hace y comprueba una copia previa, anota el commit anterior, ejecuta `git pull --ff-only`, `npm ci --include=dev`, compila, ejecuta `npm run verify:sharp` como aviso no fatal y ejecuta `npm run db:migrate`. Reinicia y consulta `/api/health` y `/api/tournaments` por bucle local con un máximo de 30 intentos separados por 2 segundos y `--max-time 5` por intento. Los mensajes `Esperando a Nitro (n/30)…` en stderr indican que Nitro todavía no respondía en el intento `n` y que se reintentará; si se agotan los 30 intentos, el script muestra un error y devuelve 1. Anota el **par commit anterior + copia previa** y la ruta de la compilación anterior guardada en `.cache/el-puig-anterior.*/.output`. Hay una interrupción durante el build, pero la compilación anterior sigue disponible para recuperarla. Comprueba después el acceso HTTPS (§8). Los cambios de las plantillas de Apache y systemd se revisan y aplican por separado. En el primer despliegue con la subida de escudos (migración `0003`), comprueba que `npm run verify:sharp` termina sin advertencia y repite la subida sintética de §4 antes de dar el despliegue por bueno; la migración se aplica después de la copia `before-migrate` y no modifica tablas existentes.

### Reversión

Lee primero en qué etapa falló el despliegue. Si falló **antes** de migrar, con la compilación anterior puedes recuperar el servicio sin restaurar la base. Si llegó a migrar, revierte aplicación y datos como un par. **Restaurar una copia descarta cambios posteriores**: acuerda con el operador qué resultados se tendrán que reintroducir.

```bash
exec 9>>/var/lib/el-puig/deploy.lock
```

Abre el mismo bloqueo que usa `deploy.sh` en una terminal situada en el clon.

```bash
flock -n 9
```

Si falla, detente: hay otro despliegue o reversión en curso.

```bash
sudo systemctl stop el-puig.service
```

Comprueba que quedó parado.

```bash
git switch --detach '<COMMIT-ANTERIOR>'
```

Usa el commit que anotó el despliegue. Debe quedar en `HEAD` separado.

Si existe `.output`, aparta la salida que falló. Si todavía no hay `.cache`, créalo primero con `mkdir -p .cache`.

```bash
SALIDA_FALLIDA=$(mktemp -d .cache/el-puig-fallido.XXXXXXXX)
```

Comprueba que se creó el directorio bajo `.cache`.

```bash
mv -- .output "$SALIDA_FALLIDA/"
```

La salida fallida queda apartada; omite este paso si no había `.output`.

```bash
mv -- '<RUTA-DE-LA-COMPILACION-ANTERIOR>/.output' .output
```

Comprueba que corresponde al commit anterior y que contiene `.output/server/index.mjs`. Si no conservas esa compilación, reconstruye ese commit: `npm ci --include=dev`, comprueba el vídeo y ejecuta el build de §4, cada comando por separado.

Si hay que restaurar, sigue §7 con la copia del **mismo** commit y no ejecutes las migraciones de la versión retirada. Si sabes que no se llegó a migrar, deja la base intacta y arranca con `sudo systemctl start el-puig.service`.

```bash
curl -fsS 'https://<DOMINIO>/api/tournaments'
```

Comprueba la respuesta y revisa sesión, torneo y marcador en el navegador.

```bash
exec 9>&-
```

Libera el bloqueo. Mantén el commit anterior hasta que haya una corrección lista. Cuando vuelvas a la rama aprobada, conserva por separado el identificador de la versión realmente activa y su copia si el checkout cambia antes del siguiente despliegue.

**Vuelta atrás tras la subida de escudos (ADR-030) y la retirada de los escudos estáticos (ADR-031):** si el código anterior se despliega sin restaurar la base, la tabla `team_crests` y la migración `0003` quedan sin usar y no impiden arrancar. Los equipos con escudo subido conservan en `badge_path` una URL `/api/tournaments/...` que el código anterior no sabe servir, así que la insignia cae a las iniciales. Con el código actual (ADR-031) no hay `public/escudos` ni respaldo por nombre: los valores heredados `/escudos/<slug>.webp` que queden en `badge_path` no cargan y muestran iniciales; solo volverían a cargar si se despliega un código anterior a ADR-031 que conserve esa carpeta. Para una vuelta atrás completa (recuperar también los escudos anteriores y limpiar las URLs subidas) restaura la copia previa de SQLite como indica §7, sin ejecutar las migraciones de la versión retirada.

## 7. Copias y restauración

### Copia diaria y antes de cada migración

La [plantilla de copia](../deploy/backup-db.sh) usa `sqlite3 <base> ".backup <archivo>"` con la API de copia de SQLite, que incluye escrituras confirmadas en WAL y los escudos subidos (`team_crests`). No copies el `.sqlite` en caliente con `cp` y no hace falta copiar ningún directorio de subidas. La copia se comprueba y luego se mueve a su nombre definitivo. La retención elimina solo copias con nombre del script de 14 días o más, después de que una copia nueva se haya escrito correctamente.

```bash
sudo install -o root -g champions -m 0640 /opt/el-puig/deploy/backup-db.sh /usr/local/sbin/el-puig-backup-db
```

Instala una copia operativa fuera del clon para no depender de que el script esté en un commit anterior. Si el destino existe, compara antes de actualizarlo.

```bash
sudo chmod +x /usr/local/sbin/el-puig-backup-db
```

Añade el permiso de ejecución. Limítalo a `root` y al grupo del servicio:

```bash
sudo chmod 0750 /usr/local/sbin/el-puig-backup-db
```

`champions` debe poder ejecutarlo; cron lo ejecutará como ese usuario, no como root.

```bash
/usr/local/sbin/el-puig-backup-db manual
```

La ejecución manual se verificó en el primer despliegue. Con la base de producción inicializada, muestra la ruta de una copia comprobada. Antes de **cada** migración de una base existente, detén los procesos que puedan escribir y ejecuta la misma herramienta con `before-migrate`; el script de despliegue ya lo hace. Para verificar una copia concreta, usa la ruta devuelta:

```bash
sqlite3 -batch -bail -readonly '/var/backups/el-puig/<ARCHIVO-DE-COPIA>.sqlite' 'PRAGMA integrity_check;'
```

Debe devolver `ok`. Este chequeo no sustituye al ensayo de restauración.

```bash
crontab -e
```

El cron instalado corre como `champions` a las 03:30 en la zona horaria del sistema, independiente de `TOURNAMENT_TIMEZONE`. Si lo preparas de nuevo, añade esta entrada al crontab de ese usuario, con la ruta de la copia operativa:

```cron
30 3 * * * umask 077; /usr/local/sbin/el-puig-backup-db daily >> /var/backups/el-puig/backup.log 2>&1
```

```bash
crontab -l
```

Comprueba que aparece una sola entrada.

```bash
systemctl is-active cron.service
```

Debe responder `active`.

```bash
tail -n 20 /var/backups/el-puig/backup.log
```

Después de la primera ejecución programada debe mostrar la ruta comprobada. Si aparece un error, revisa base, espacio y permisos.

Opcional: guarda copias verificadas **fuera de la VM** en el destino privado aprobado por el centro, con acceso restringido y la retención acordada. Las copias incluyen datos de administración; no van a Git ni a un almacenamiento público.

### Ensayo de restauración con datos ficticios

Después de importar el equipo ficticio, comprueba el ciclo de copia y restauración en una base desechable del usuario `champions`. No se abre `puig.sqlite` en este ensayo.

```bash
PRUEBA=$(mktemp -d)
```

Debe crear un directorio temporal privado.

```bash
sqlite3 -batch -bail -readonly /var/lib/el-puig/ensayo.sqlite ".backup '$PRUEBA/copia.sqlite'"
```

Debe terminar sin error y generar `copia.sqlite`.

```bash
sqlite3 -batch -bail "$PRUEBA/restaurada.sqlite" ".restore '$PRUEBA/copia.sqlite'"
```

Debe crear una base distinta de la original.

```bash
sqlite3 -batch -bail -readonly "$PRUEBA/restaurada.sqlite" 'PRAGMA integrity_check; PRAGMA foreign_key_check; SELECT count(*) FROM teams;'
```

Debe devolver `ok`, ninguna fila de errores de claves foráneas y el recuento esperado del ensayo. Verifica además que figura el equipo con tu marcador. No presentes una copia como recuperable solo por existir en disco.

### Restaurar una copia en producción

Hazlo solo con autorización del operador, con todo escritor parado, en una ventana de mantenimiento. Si además reviertes código, toma primero el bloqueo y selecciona la versión según §6. No mezcles una copia anterior a una migración con código que espera el esquema nuevo.

```bash
sudo systemctl stop el-puig.service
```

El servicio debe quedar `inactive`; confirma que no se ejecutan migraciones ni procesos manuales de SQLite.

```bash
COPIA='/var/backups/el-puig/<ARCHIVO-DE-COPIA>.sqlite'
```

Sustituye el marcador por el nombre exacto de la copia.

```bash
test -s "$COPIA"
```

Si no existe o mide cero, no sigas.

```bash
exec 8>>/var/backups/el-puig/backup.lock
```

Abre el bloqueo compartido con el cron de copias.

```bash
flock -w 60 8
```

No sigas si hay otra copia o restauración que no termina.

```bash
RESTAURADA=$(mktemp /var/lib/el-puig/.restaurada.XXXXXXXX)
```

Crea un destino nuevo, privado y en el mismo sistema de archivos que producción.

```bash
sqlite3 -batch -bail "$RESTAURADA" ".restore '$COPIA'"
```

Debe terminar sin errores. Todavía no toca la base de producción.

```bash
sqlite3 -batch -bail -readonly "$RESTAURADA" 'PRAGMA integrity_check; PRAGMA foreign_key_check;'
```

Debe devolver únicamente `ok`. Si no, no sustituyas la base.

```bash
RESCATE=$(mktemp -d /var/lib/el-puig/antes-restaurar.XXXXXXXX)
```

Separa la base anterior y sus archivos auxiliares para poder recuperarlos si hay un problema.

```bash
find /var/lib/el-puig -maxdepth 1 -type f \( -name puig.sqlite -o -name puig.sqlite-wal -o -name puig.sqlite-shm -o -name puig.sqlite-journal \) -exec mv -t "$RESCATE" -- {} +
```

Comprueba que la base anterior y los auxiliares que existían quedaron juntos en `RESCATE`, sin archivos antiguos en la ruta activa. Si aparece un error o hay enlaces en lugar de ficheros, detente y consulta al administrador. Conserva ese directorio privado hasta confirmar la recuperación.

```bash
mv -- "$RESTAURADA" /var/lib/el-puig/puig.sqlite
```

Instala la base comprobada; debe pertenecer a `champions`.

```bash
sudo systemctl start el-puig.service
```

Repite las comprobaciones locales de §4 y las de HTTPS de §5. Confirma la edición activa y el marcador esperado antes de volver a escribir.

```bash
exec 8>&-
```

Libera el bloqueo de copias en esa misma terminal.

## 8. Comprobación desde móvil y portátil

- [ ] El dominio público carga por HTTPS con certificado válido; no hay alertas de navegador.
- [ ] Abre `/`, `/clasificacion`, `/jornadas`, `/grupos`, `/equipos`, `/jugadores` y `/directo`. Comprueba navegación, escudos, portada y que la TV muestra el estado esperado.
- [ ] Abre `/admin/login` **por HTTPS**, entra y comprueba que se conserva la sesión al recargar. En ensayo, guarda un cambio en el torneo ficticio (por ejemplo, un equipo), recarga y verifica que se lee el mismo valor.
- [ ] En ensayo, en la ficha de un equipo ficticio, sube un escudo PNG/JPEG, comprueba que se ve en la ficha, en el listado y en la web pública o TV, y que la URL `/api/tournaments/.../crests/...webp` responde con caché inmutable. Cámbialo por otro y quítalo: deben volver las iniciales y no debe quedar ningún archivo de subida en disco. Prueba un archivo no admitido o de más de 2 MiB y comprueba el aviso.
- [ ] En una ventana acordada, reinicia la VM después de respaldar y avisa de que se cortará la sesión SSH:

  ```bash
  sudo systemctl reboot
  ```

  Vuelve a entrar por SSH cuando esté disponible.

  ```bash
  systemctl is-enabled el-puig.service
  ```

  Debe responder `enabled`.

  ```bash
  systemctl is-active el-puig.service
  ```

  Debe responder `active` sin arrancarlo a mano. Repite el acceso desde ambos dispositivos y comprueba que los datos persistieron.

  ```bash
  sudo journalctl -u el-puig.service -u apache2 -b -p warning --no-pager
  ```

  Revisa errores de permisos, módulos nativos, migraciones y proxy. Revisa también el `ErrorLog` del vhost y pregunta al administrador por incidencias del frontal.

## 9. Viernes 18 de diciembre de 2026

- [ ] En `/admin/torneos`, crea la edición real con fecha `2026-12-18`; márcala **explícitamente activa** con la estrella. Publica desde Calendario con los partidos de grupo programados y con hora. Verifica que `GET /api/tournaments` devuelve su id en `current`. La estrella no publica un borrador por sí sola.
- [ ] Comprueba `TOURNAMENT_TIMEZONE=Europe/Madrid`, las horas del calendario y que el vídeo autorizado está en la compilación. Los escudos viven en SQLite (`team_crests` y `teams.badge_path`) y se comprueban desde la ficha del equipo y la web pública; no hay directorio de subidas ni carpeta `public/escudos` (ADR-031). Los equipos sin escudo subido muestran las iniciales.

- [ ] Haz una copia fresca fuera del clon:

  ```bash
  /usr/local/sbin/el-puig-backup-db manual
  ```

  Anota la ruta comprobada para quien vaya a recuperar el servicio si hace falta.

- [ ] Deja `/directo` visible en la TV y el panel de administración en la pantalla del operador. Prueba desde la red del centro o desde Internet con la VPN del operador desconectada: la VPN es de administración SSH, no un requisito para la web o la TV.
- [ ] Si se cae el servicio, revisa estado y logs; si es seguro reiniciarlo:

  ```bash
  sudo systemctl restart el-puig.service
  ```

  Confirma los dos chequeos de API y el acceso HTTPS. Si la base requiere recuperación, comunica primero el punto de recuperación y los resultados que se perderían; usa la copia probada y el comando de §7:

  ```bash
  sqlite3 -batch -bail "$RESTAURADA" ".restore '$COPIA'"
  ```

  Es el paso de restauración en un fichero nuevo, **solo después de preparar las variables y parar el servicio**. Completa las comprobaciones y la sustitución de §7.

## 10. Seguridad y mantenimiento

- No guardes en el repositorio credenciales, hashes, secretos, direcciones internas, configuración VPN, CSV, bases, copias, vídeos ignorados ni trazas. Usa claves SSH, comprueba la huella del servidor y mantén los secretos fuera del historial y los logs.
- Si el centro usa `ufw` u otro cortafuegos, coordina antes de tocarlo: SSH solo desde redes autorizadas, HTTP de Apache solo desde el frontal de confianza y Nitro no expuesto. Mantén una sesión administrativa de reserva al validar cambios de red.
- Confirma si `unattended-upgrades` está habilitado, si incluye NodeSource y si puede reiniciar servicios o la VM; concierta ventanas fuera del torneo. Con NodeSource, comprueba la versión candidata en APT. Con el binario oficial, valida la nueva versión 26.x y actualiza el enlace `/opt/node26`. En ambos casos, recompila y prueba el módulo nativo tras actualizar.
- Para rotar la contraseña, repite `npm run auth:hash`; para rotar `SESSION_SECRET`, usa `openssl rand -hex 32`. Guarda el valor nuevo solo en `app.env` con los mismos permisos y reinicia `el-puig.service`. Cambiar solo el hash no invalida cookies que ya se emitieron; rotar el secreto obliga a iniciar sesión de nuevo en todos los navegadores. Comprueba un login por HTTPS al terminar.

Véase también [desarrollo](DEVELOPMENT.md), [arquitectura](ARCHITECTURE.md) y [decisiones](DECISIONS.md).
