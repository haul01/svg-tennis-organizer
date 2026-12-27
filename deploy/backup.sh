#!/usr/bin/env bash
# Saves the database to deploy/backups/ and deletes backups older than 30 days.
# Restore one with ./restore.sh <file>.

set -euo pipefail

cd "$(dirname "$0")"
umask 077   # the dump holds personal data and password hashes
mkdir -p backups

file=backups/tennisclub-$(date +%Y-%m-%d_%H%M%S).sql.gz
trap 'rm -f "$file.part"' EXIT

docker compose exec -T postgres pg_dump -U tennis tennisclub | gzip > "$file.part"
mv "$file.part" "$file"
find backups -name 'tennisclub-*.sql.gz' -mtime +30 -delete

echo "→ backup saved: deploy/$file ($(du -h "$file" | cut -f1))"
