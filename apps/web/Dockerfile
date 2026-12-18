# syntax=docker/dockerfile:1
#
# Production image of the Ordery web app (public site, dashboard, admin, API).
# Build from the REPOSITORY ROOT:
#
#   docker build -f apps/web/Dockerfile -t ordery-web \
#     --build-arg NEXT_PUBLIC_APP_URL=https://ordery.example \
#     --build-arg S3_PUBLIC_URL=https://ordery.example/media .
#
# Targets:
#   runner (default)  Next.js standalone server + /migrate/release.sh (migrations, reference data)
#   tools             workspace sources with dev dependencies, to run `pnpm db:seed` (demo data)
#
# NEXT_PUBLIC_* values are inlined in the bundles and S3_PUBLIC_URL is baked into the list of hosts
# `next/image` may load: they are build arguments, so an image belongs to one domain. Everything
# else (database, secrets, drivers) is read from the environment at run time.

ARG NODE_IMAGE=node:22-bookworm-slim

# ── base ─────────────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE} AS base
# openssl + CA certificates: needed by the Prisma schema engine; CA also for outgoing HTTPS.
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates openssl \
  && rm -rf /var/lib/apt/lists/*
ENV NEXT_TELEMETRY_DISABLED=1

# ── workspace manifests (a layer that only changes with the dependencies) ────
FROM base AS manifests
# Keep in step with "packageManager" in package.json.
RUN npm install -g pnpm@9.15.9 && pnpm config set store-dir /pnpm/store
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/
COPY apps/mobile/package.json apps/mobile/
COPY packages/db/package.json packages/db/prisma.config.ts packages/db/
COPY packages/pdf/package.json packages/pdf/
COPY packages/shared/package.json packages/shared/
COPY packages/ui/package.json packages/ui/
# `prisma generate` runs on postinstall of @ordery/db.
COPY packages/db/prisma/schema.prisma packages/db/prisma/

# ── web dependencies (no Expo / React Native) ────────────────────────────────
FROM manifests AS deps
RUN --mount=type=cache,id=ordery-pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile --filter '@ordery/web...'

# ── build ────────────────────────────────────────────────────────────────────
FROM deps AS builder
COPY tsconfig.base.json ./
COPY packages packages
COPY apps/web apps/web
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG NEXT_PUBLIC_IOS_APP_URL=
ARG NEXT_PUBLIC_ANDROID_APP_URL=
ARG S3_PUBLIC_URL=
ENV NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    NEXT_PUBLIC_IOS_APP_URL=$NEXT_PUBLIC_IOS_APP_URL \
    NEXT_PUBLIC_ANDROID_APP_URL=$NEXT_PUBLIC_ANDROID_APP_URL \
    S3_PUBLIC_URL=$S3_PUBLIC_URL \
    NEXT_OUTPUT=standalone
# Keep type checking in its own process so Next's compiler and TypeScript do not
# compete for memory on the shared builder.
RUN pnpm --filter @ordery/web typecheck
RUN ORDERY_BUILD_TYPECHECKED=1 pnpm --filter @ordery/web build

# One self-contained file for `pnpm db:bootstrap` (esbuild comes with tsx).
RUN node_modules/esbuild/bin/esbuild packages/db/prisma/bootstrap.ts --outfile=/bootstrap.mjs \
  --bundle --platform=node --format=esm --target=node22 --external:pg-native --log-level=warning \
  "--banner:js=import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);"

# The standalone runner copies this directory even when all assets are bundled.
RUN mkdir -p apps/web/public

# ── migrations: only the Prisma CLI (version pinned by packages/db) ──────────
FROM base AS migrate
WORKDIR /migrate
COPY packages/db/package.json /tmp/db.json
RUN npm init -y >/dev/null \
  && npm install --omit=dev --no-audit --no-fund --save-exact \
       "prisma@$(node -p "require('/tmp/db.json').devDependencies.prisma")" \
       "dotenv@$(node -p "require('/tmp/db.json').devDependencies.dotenv")"
COPY packages/db/prisma.config.ts ./
COPY packages/db/prisma/schema.prisma prisma/
COPY packages/db/prisma/migrations prisma/migrations
COPY deploy/release.sh ./

# ── tools: demo seed (`--target tools`) ──────────────────────────────────────
FROM manifests AS tools
RUN --mount=type=cache,id=ordery-pnpm,target=/pnpm/store \
  pnpm install --frozen-lockfile --filter '@ordery/db...'
COPY tsconfig.base.json ./
COPY packages/db packages/db
COPY packages/shared packages/shared
# The generated Prisma client is not in the build context.
RUN pnpm --filter @ordery/db generate
CMD ["pnpm", "--filter", "@ordery/db", "db:seed"]

# ── runner ───────────────────────────────────────────────────────────────────
FROM base AS runner
WORKDIR /app
ARG NEXT_PUBLIC_APP_URL=http://localhost:3000
ARG APP_VERSION=
ENV NODE_ENV=production \
    HOSTNAME=0.0.0.0 \
    PORT=3000 \
    NEXT_PUBLIC_APP_URL=$NEXT_PUBLIC_APP_URL \
    APP_VERSION=$APP_VERSION \
    STORAGE_LOCAL_DIR=/app/storage \
    ORDERY_PDF_FONTS_DIR=/app/packages/pdf/fonts
COPY --from=migrate /migrate /migrate
COPY --from=builder /bootstrap.mjs /migrate/
COPY --from=builder /repo/apps/web/.next/standalone ./
COPY --from=builder /repo/apps/web/.next/static apps/web/.next/static
COPY --from=builder /repo/apps/web/public apps/web/public
# Read from disk by the PDF renderer and the Open Graph images.
COPY --from=builder /repo/packages/pdf/fonts packages/pdf/fonts
# Writable by the server: image cache, and uploads when STORAGE_DRIVER=local (mount a volume there).
RUN mkdir -p storage apps/web/.next/cache && chown -R node:node storage apps/web/.next/cache
USER node
EXPOSE 3000
HEALTHCHECK --interval=15s --timeout=5s --start-period=30s --retries=5 \
  CMD ["node", "-e", "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1),()=>process.exit(1))"]
CMD ["node", "apps/web/server.js"]
