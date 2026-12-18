#!/bin/bash
# Installed by the operator as /usr/local/sbin/ordery-release, root-owned.
# The Actions key is restricted to this command. Never execute the incoming command.
set -euo pipefail
[[ ${SSH_ORIGINAL_COMMAND:-} =~ ^deploy[[:space:]]([a-f0-9]{40})$ ]] || exit 64
release=${BASH_REMATCH[1]}
cd /opt/ordery
exec 9>/run/ordery-deploy.lock
flock -n 9
image="ordery-web:$release"
# Stream the Git archive directly into BuildKit. Keep the host compose file operator-controlled.
docker buildx build --builder ordery-build --load \
  --build-arg NEXT_PUBLIC_APP_URL=https://ordery.tn \
  --build-arg APP_VERSION="$release" \
  -f apps/web/Dockerfile -t "$image" -
previous=$(sed -n 's/^WEB_IMAGE=//p' .env | tail -1)
[[ $previous =~ ^ordery-web:[a-f0-9]+$ ]] || exit 1
rollback() {
  trap - ERR
  sed -i "s|^WEB_IMAGE=.*|WEB_IMAGE=$previous|" .env
  docker compose up -d --no-deps --no-build web
  exit 1
}
trap rollback ERR
sed -i "s|^WEB_IMAGE=.*|WEB_IMAGE=$image|" .env
docker compose config -q
docker compose up -d --no-build --wait --wait-timeout 240 web
curl -fsS --retry 5 --retry-all-errors http://127.0.0.1:3220/api/health | grep -F "$release"
trap - ERR
