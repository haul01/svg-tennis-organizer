#!/usr/bin/env bash
# Deploys the app on the Pi. Run it on the Pi or via:
#   ssh pi@host "/opt/tennisclub/deploy/update.sh"
#
#   ./update.sh            latest version from origin/main
#   ./update.sh <commit>   exactly this version, for example to go back
#
# Frontend and API are built first. If that fails, the running version stays
# as it is.

set -euo pipefail

cd "$(dirname "$0")"

DIST=../frontend/dist
LIVE=$DIST/frontend/browser   # what Caddy serves, see docker-compose.yml
NEXT=$DIST/next/browser

# Any answer of its own means the API is up: it only starts to listen once
# migrations and seed are done. Until then Caddy answers with 502.
wait_for_api() {
  local url code deadline=$((SECONDS + 120))
  url="http://$(docker compose port caddy 80)/api/seasons/current"
  while ((SECONDS < deadline)); do
    code=$(curl -s -m 2 -o /dev/null -w '%{http_code}' "$url" || true)
    [[ $code == 401 ]] && return 0
    sleep 2
  done
  return 1
}

# Caddy has this directory mounted, so its content is replaced, not the
# directory. The files of the version before stay for tabs that are still
# open; index.html comes last because it names the new ones.
publish_frontend() {
  mv "$NEXT/index.html" "$DIST/index.html"
  if [[ -f $DIST/.published ]]; then
    find "$LIVE" -type f ! -newer "$DIST/.published" -delete
  fi
  mv "$DIST/.building" "$DIST/.published"
  cp -rlf "$NEXT/." "$LIVE/"   # links, so nobody downloads a half-written file
  mv -f "$DIST/index.html" "$LIVE/index.html"
  rm -rf "$DIST/next"
}

main() {
  if [[ ! -f .env ]]; then
    echo "→ deploy/.env missing. Copy .env.example, fill it, then re-run." >&2
    exit 1
  fi
  if grep -q '^JWT_SIGNING_KEY=change_me' .env; then
    echo "→ JWT_SIGNING_KEY in deploy/.env is still the example value. Generate one with: openssl rand -base64 48" >&2
    exit 1
  fi

  if docker compose ps --status running --services | grep -qx postgres; then
    ./backup.sh
  fi

  # What is running now. After a failed update that is not what is checked out.
  local before
  before=$(cat "$DIST/.published" 2>/dev/null || git -C .. rev-parse --short HEAD)
  if [[ $# -gt 0 ]]; then
    echo "→ switching to $1"
    git -C .. fetch --quiet
    git -C .. checkout --quiet --detach "$1"
  else
    echo "→ pulling latest from origin/main"
    git -C .. symbolic-ref --quiet HEAD >/dev/null || git -C .. checkout --quiet main
    git -C .. pull --ff-only
  fi

  # Created here because Docker would create it as root.
  mkdir -p "$LIVE"
  git -C .. rev-parse --short HEAD > "$DIST/.building"

  echo "→ building frontend (npm ci + production build)"
  ( cd ../frontend && npm ci && npm run build -- --configuration production --output-path dist/next )

  # public/config.js points the dev server at localhost:5555. On the Pi API
  # and frontend share one origin.
  echo "window.TC_CONFIG = { apiUrl: '/api' };" > "$NEXT/config.js"

  echo "→ building api image"
  docker compose build api

  echo "→ starting"
  docker compose up -d
  if ! wait_for_api; then
    docker compose logs --tail 30 api >&2
    echo "→ FAILED: the API does not start, see the log above. Back to the previous version: ./update.sh $before" >&2
    exit 1
  fi

  publish_frontend
  docker compose exec -T caddy caddy reload --config /etc/caddy/Caddyfile

  echo "→ done. running revision $(cat "$DIST/.published") (before: $before)"
}

# Read completely before it runs: git replaces this file on the way.
main "$@"; exit
