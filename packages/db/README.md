# @ordery/db

Prisma 7 schema, migrations and seed on PostgreSQL 16, plus a PostgreSQL that runs without Docker.

```ts
import { prisma, OrderStatus, type Venue } from '@ordery/db'; // server code only
```

| Script (`pnpm --filter @ordery/db <script>`)      |                                                                                                     |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------- |
| `db:local`, `db:local:start`, `:stop`, `:status` | embedded PostgreSQL 16, data in `./.pgdata` at the repository root                                  |
| `db:migrate`                                     | apply the migrations                                                                                |
| `db:migrate:dev`                                 | create a migration after editing `prisma/schema.prisma` (then run `generate`)                       |
| `db:seed`                                        | **empty every table** and load the demo data                                                        |
| `db:bootstrap [--admin <email>]`                 | first data of a real platform: plans, pricing, catalog, print templates, admin role. Safe to re-run |
| `db:reset`, `db:studio`, `generate`              | drop + migrate + seed, data browser, generate the client                                            |
| `test`                                           | integration tests on their own `ordery_test` database                                                |

```
prisma/schema.prisma, migrations/
prisma/seed/           demo data: constants.ts (accounts, fixed ids), reference.ts (shared with db:bootstrap)
src/                   client, JSON readers, platform config; generated/ is created on install
scripts/               embedded PostgreSQL
```

Conventions: money is an `Int` in millimes, timestamps are UTC, translated text is `Json { fr, ar?, en? }`. Writers of
venue and item names must also store `searchText` (`venueSearchText`, `itemSearchText`).

Schema overview, seed contents and fixed ids: [`docs/contracts/db.md`](../../docs/contracts/db.md). Reasons:
[`docs/decisions/db.md`](../../docs/decisions/db.md).
