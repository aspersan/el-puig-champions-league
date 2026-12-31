#!/usr/bin/env bash
set -euo pipefail
umask 077
# Ajuste de instalación: /usr/bin con NodeSource; /opt/node26/bin con el tarball.
node_bin=/usr/bin
export PATH="$node_bin:/usr/bin:/bin"

app=/opt/el-puig
database=/var/lib/el-puig/puig.sqlite
env_file=/etc/el-puig/app.env
service=el-puig.service
# Rama de despliegue: el clon de la VM debe seguir origin/main.
branch=main

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

wait_for_url() {
  local url=$1
  local attempt
  for ((attempt = 1; attempt <= 30; attempt++)); do
    if curl --noproxy '*' -fsS --max-time 5 "$url" >/dev/null; then
      return 0
    fi
    printf 'Esperando a Nitro (%d/30)…\n' "$attempt" >&2
    if ((attempt == 30)); then
      printf 'Error: %s no respondió tras 30 intentos.\n' "$url" >&2
      return 1
    fi
    sleep 2
  done
}

[[ $(id -un) == champions ]] || fail 'Ejecuta este script como champions, sin sudo.'
cd "$app"
exec 9>>/var/lib/el-puig/deploy.lock
flock -n 9 || fail 'Ya hay un despliegue o una reversión en curso.'
[[ $(git branch --show-current) == "$branch" ]] || fail "Se requiere la rama $branch."
[[ -z $(git status --porcelain) ]] || fail 'Hay cambios locales; revisa git status antes de actualizar.'
[[ $("$node_bin/node" -p 'process.versions.node.split(".")[0]') == 26 ]] ||
  fail "Se requiere Node 26.x en $node_bin/node; revisa node_bin y ExecStart."
[[ $(grep -E '^[[:space:]]*DATABASE_PATH[[:space:]]*=' "$env_file") == "DATABASE_PATH=$database" ]] ||
  fail "Revisa que $env_file tenga una única línea DATABASE_PATH=$database."
[[ -s public/brand/portada-lateral.mp4 ]] || fail 'Falta el vídeo de portada; cópialo antes del despliegue.'
sudo -v

previous_commit=$(git rev-parse HEAD)
backup=''
previous_output=''
finished=false
report_failure() {
  if [[ "$finished" == false ]]; then
    printf 'Despliegue interrumpido. Commit anterior: %s. Copia previa: %s.\n' \
      "$previous_commit" "${backup:-no creada}" >&2
    if [[ -n "$previous_output" ]]; then
      printf 'Compilación anterior conservada en %s/.output.\n' "$previous_output" >&2
    fi
    printf 'Comprueba el estado de el-puig y sigue la guía de reversión. No se restauran datos automáticamente.\n' >&2
  fi
}
trap report_failure EXIT

printf 'Deteniendo %s para evitar escrituras durante el despliegue…\n' "$service"
sudo systemctl stop "$service"
backup=$(bash "$app/deploy/backup-db.sh" before-migrate)
printf 'Punto de reversión: %s + %s\n' "$previous_commit" "$backup"

printf 'Actualizando desde Git sin crear un commit de fusión…\n'
git pull --ff-only
[[ $(git rev-parse HEAD) == "$(git rev-parse '@{upstream}')" ]] ||
  fail 'El commit local no coincide con la rama remota.'
printf 'Instalando dependencias bloqueadas y compilando para Linux…\n'
npm ci --include=dev
if [[ -d .output ]]; then
  mkdir -p .cache
  previous_output=$(mktemp -d "$app/.cache/el-puig-anterior.XXXXXXXX")
  mv -- .output "$previous_output/"
  printf 'Compilación anterior conservada en %s/.output.\n' "$previous_output"
fi
NODE_OPTIONS=--max-old-space-size=2560 NITRO_PRESET=node-server npm run build
[[ -s .output/server/index.mjs ]] || fail 'No se encontró el punto de entrada de Nitro.'
[[ -s .output/public/brand/portada-lateral.mp4 ]] || fail 'El vídeo no llegó a la compilación.'
if ! npm run verify:sharp; then
  printf '\n************************************************************************\nADVERTENCIA: sharp no se carga desde la salida compilada; las subidas de escudos fallarán\n************************************************************************\n\n' >&2
fi

printf 'Aplicando migraciones versionadas…\n'
DATABASE_PATH="$database" npm run db:migrate
sudo systemctl restart "$service"

printf 'Comprobando Nitro y SQLite en el puerto local…\n'
wait_for_url http://127.0.0.1:3000/api/health
wait_for_url http://127.0.0.1:3000/api/tournaments
finished=true
printf 'Despliegue correcto: %s. Comprueba ahora el sitio mediante HTTPS.\n' "$(git rev-parse HEAD)"
