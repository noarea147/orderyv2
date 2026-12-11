#!/bin/sh
# Database step of a release, inside the web image (/migrate/release.sh): applies the pending
# migrations, then makes sure the reference data exists (plans, pricing, catalog…).
#   release.sh                          # every release
#   release.sh --admin you@example.com  # also gives the admin role to that account
set -eu
cd /migrate
node node_modules/prisma/build/index.js migrate deploy
exec node bootstrap.mjs "$@"
