#!/usr/bin/env bash
# Replaces the database with a backup made by backup.sh:
#   ./restore.sh backups/tennisclub-2026-12-27_030000.sql.gz
#
# The backup is loaded into a separate database first. If that fails, the
# current one stays in use. Afterwards the replaced database is kept as
# "tennisclub_before_restore" until the next restore.

set -euo pipefail

if [[ $# -ne 1 || ! -f $1 ]]; then
  echo "usage: ./restore.sh <backup.sql.gz>" >&2
  exit 1
fi
backup=$(realpath "$1")

cd "$(dirname "$0")"

read -r -p "Replace the current data with $(basename "$backup")? Type 'yes': " answer
[[ $answer == yes ]] || { echo "→ nothing changed"; exit 1; }

sql() { docker compose exec -T postgres psql -q -v ON_ERROR_STOP=1 -U tennis "$@"; }

docker compose up -d --wait postgres

echo "→ loading backup"
sql -d postgres -c 'DROP DATABASE IF EXISTS tennisclub_restore' -c 'CREATE DATABASE tennisclub_restore'
# The query is there because an empty file would load without an error.
if ! gunzip -c "$backup" | sql -d tennisclub_restore --single-transaction > /dev/null ||
   ! sql -d tennisclub_restore -c 'SELECT count(*) AS members FROM "AspNetUsers"'
then
  echo "→ FAILED: this backup cannot be used, nothing changed" >&2
  exit 1
fi

echo "→ switching databases"
docker compose stop api
if ! sql -d postgres \
  -c 'DROP DATABASE IF EXISTS tennisclub_before_restore' \
  -c 'ALTER DATABASE tennisclub RENAME TO tennisclub_before_restore' \
  -c 'ALTER DATABASE tennisclub_restore RENAME TO tennisclub'
then
  docker compose start api
  echo "→ FAILED: still using the old data" >&2
  exit 1
fi
docker compose up -d

echo "→ done. The API now applies missing migrations; check the app."
