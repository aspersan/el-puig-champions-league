#!/usr/bin/env bash
set -euo pipefail
umask 077

database=/var/lib/el-puig/puig.sqlite
backup_dir=/var/backups/el-puig
reason="${1:-daily}"

fail() {
  printf 'Error: %s\n' "$*" >&2
  exit 1
}

case "$reason" in
  daily|before-migrate|manual) ;;
  *) fail 'Usa daily, before-migrate o manual.' ;;
esac
[[ $# -le 1 ]] || fail 'Se admite un único argumento.'
[[ -d "$backup_dir" && -w "$backup_dir" ]] || fail "No se puede escribir en $backup_dir."

# El mismo bloqueo se utiliza durante la sustitución manual de la base.
exec 8>>"$backup_dir/backup.lock"
flock -w 60 8 || fail 'Otra copia o restauración sigue en curso.'
[[ -f "$database" && ! -L "$database" && -r "$database" && -s "$database" ]] ||
  fail "No hay una base válida y legible en $database."

stamp=$(date -u +%Y%m%dT%H%M%S%NZ)
target="$backup_dir/puig-$reason-$stamp.sqlite"
temporary_dir=$(mktemp -d "$backup_dir/.copia.XXXXXXXX")
temporary="$temporary_dir/puig.sqlite"
cleanup() {
  rm -f -- "$temporary" "$temporary-journal" "$temporary-wal" "$temporary-shm"
  rmdir -- "$temporary_dir"
}
trap cleanup EXIT

printf 'Creando copia coherente de SQLite (%s)…\n' "$reason" >&2
sqlite3 -batch -bail -readonly -cmd '.timeout 5000' "$database" ".backup '$temporary'" ||
  fail 'SQLite no pudo completar la copia.'
[[ $(sqlite3 -batch -bail -readonly "$temporary" 'PRAGMA quick_check;') == ok ]] ||
  fail 'La comprobación de la copia no devolvió ok.'
mv -- "$temporary" "$target"
printf 'Copia comprobada: %s\n' "$target" >&2

# Solo se purgan copias completas de este script una vez escrita una copia nueva.
if ! find "$backup_dir" -maxdepth 1 -type f \
  \( -name 'puig-daily-*.sqlite' -o -name 'puig-before-migrate-*.sqlite' -o -name 'puig-manual-*.sqlite' \) \
  -mmin +20159 -delete; then
  printf 'Aviso: no se pudo completar la retención de 14 días. Revisa permisos y espacio.\n' >&2
fi

# La salida estándar permite recoger la ruta desde el script de despliegue.
printf '%s\n' "$target"
