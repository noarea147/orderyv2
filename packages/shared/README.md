# @ordery/shared

The domain rules of Ordery, used by the web app, the mobile app, the seed and the PDFs. Pure TypeScript, consumed as
source: no Node-only API, no build step.

| Module                             | What it holds                                                                                        |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------- |
| `money`                            | `formatTND`, `parseTND`, percentages and rounding on integer millimes                                |
| `time`                             | opening hours in `Africa/Tunis`: open now, closes at, opens at, special days, Ramadan, past midnight |
| `validation`                       | zod schemas and the DTO types of the API                                                             |
| `constants`                        | governorates, neighborhoods, venue types, amenities, statuses, with their labels                     |
| `ranking`, `price-level`, `geo`    | search order, 1–4 price level, distances                                                             |
| `plans`, `boosts`                  | plan limits, boost prices, caps and reach                                                            |
| `physical-menu`                    | tiles, slots, digit kit, Swap Guide                                                                  |
| `rbac`                             | `can(user, action, resource)`                                                                        |
| `profanity`, `rrule`, `qr`, `text` | word list, recurring events, QR tokens, slugs and search text                                        |
| `i18n`                             | `fr.json`, `ar.json`, `en.json` (also in `i18n/`)                                                    |

```ts
import { formatTND, getOpenStatus, can } from '@ordery/shared';
formatTND(4500, 'fr'); // "4,500 DT"
```

```bash
pnpm --filter @ordery/shared test | lint | typecheck
```

- A new string goes in the **three** language files with the same placeholders; `test/` refuses a missing key.
- Placeholders are `{name}`, without ICU plurals: the files are read by both next-intl and i18next.

Every export: [`docs/contracts/shared.md`](../../docs/contracts/shared.md). Reasons:
[`docs/decisions/shared.md`](../../docs/decisions/shared.md).
