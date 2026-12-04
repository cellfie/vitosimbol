#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
MYSQL_BIN="${MYSQL_BIN:-mysql}"
HOST="${DB_HOST:-127.0.0.1}"
PORT="${DB_PORT:-3306}"
USER="${DB_USER:-root}"
PASSWORD="${DB_PASSWORD:-}"
DATABASE="${DB_NAME:-cabana_el_simbol}"

mysql_args=(-h "$HOST" -P "$PORT" -u "$USER")
if [[ -n "$PASSWORD" ]]; then
  mysql_args+=(-p"$PASSWORD")
fi

run_file() {
  local file="$1"
  local db="${2:-}"
  echo ">> $file"
  if [[ -n "$db" ]]; then
    "$MYSQL_BIN" "${mysql_args[@]}" "$db" < "$file"
  else
    "$MYSQL_BIN" "${mysql_args[@]}" < "$file"
  fi
}

run_file "$ROOT/scripts/database/01-create-database.sql"
run_file "$ROOT/scripts/database/02-schema.sql" "$DATABASE"
run_file "$ROOT/scripts/database/03-initial-data.sql" "$DATABASE"

echo "OK: base '$DATABASE' lista."
