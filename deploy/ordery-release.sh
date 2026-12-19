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
# Only load a single Docker archive tagged for this Ordery commit.
archive=$(mktemp /opt/ordery/release.XXXXXXXX)
trap 'rm -f "$archive"' EXIT
gzip -dc > "$archive"
python3 - "$archive" "$image" <<'PY'
import json, sys, tarfile
with tarfile.open(sys.argv[1], "r:") as tar:
    if sum(m.name == "manifest.json" for m in tar) != 1:
        sys.exit("Missing or ambiguous Docker manifest")
    manifest = json.load(tar.extractfile("manifest.json"))
    expected = sys.argv[2]
    if len(manifest) != 1 or manifest[0]["RepoTags"] not in ([expected], ["docker.io/library/" + expected]):
        sys.exit("Unexpected image name")
PY
docker load -i "$archive"
docker image inspect "$image" >/dev/null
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
