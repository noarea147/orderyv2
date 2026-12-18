# Ordery on the shared Nginx host

The Ordery project lives under `/opt/ordery`. Its Compose file is a copy of
`deploy/compose.shared.yml` named `compose.yml`. Only Nginx listens on public web
ports. It forwards Ordery requests to `127.0.0.1:3220`. The database stays on the
Ordery Docker network. PostgreSQL and uploads use the `ordery_data` and
`ordery_uploads` volumes.

Keep the following files on the server, outside the build context, with mode 0600.

| File | Contents |
| --- | --- |
| `.env` | `WEB_IMAGE` with the release tag |
| `db.env` | `POSTGRES_USER`, `POSTGRES_DB`, `POSTGRES_PASSWORD` |
| `database.env` | `DATABASE_URL` using the host `db` |
| `web.env` | Public URL, auth URL, production secrets and SMTP settings |

## Releases

Back up both volumes before schema changes. Use a fresh source directory with the
workspace manifests, web app, packages and `deploy/release.sh`. Exclude local
environment files, development databases, build output and dependencies.

Build from the source directory with the resource-limited builder and a unique tag.
The initial deployment used one Next.js worker and a 1350 MiB Node heap.

```sh
docker buildx build --builder ordery-build --load -f apps/web/Dockerfile \
  --build-arg NEXT_PUBLIC_APP_URL=https://ordery.tn \
  --build-arg APP_VERSION="$RELEASE" -t "ordery-web:$RELEASE" .
```

Set `WEB_IMAGE` in the server's `.env` to the new tag. Run the following commands
from `/opt/ordery`. The migration job installs reference data only.

```sh
docker compose config -q
docker compose up -d web
docker compose ps -a
curl -fsS http://127.0.0.1:3220/api/health
curl -fsS https://ordery.tn/api/health
docker buildx stop ordery-build
```

The site configuration is `deploy/ordery.nginx`. Test any edits with `nginx -t`
before reloading. Certbot uses the webroot `/var/www/certbot` for both hostnames.
Keep SMS endpoints disabled until a production SMS provider replaces console OTP.
