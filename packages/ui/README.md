# @tawla/ui

Web components of Tawla, in the shadcn/ui style: Radix primitives with Tailwind. Consumed as source by `apps/web`.

```tsx
import { Button, Card, MoneyInput, StarRating } from '@tawla/ui';
```

To use it in an app: add `@tawla/ui` to `transpilePackages`, use the preset `@tawla/ui/tailwind-preset` in the Tailwind
config, and import `@tawla/ui/styles.css` once (it holds the design tokens).

| Folder                                  | Contents                                                                                                                                                                                   |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `src/components`                        | buttons, inputs, `MoneyInput` (TND mask, value in millimes), selects, toggles, form fields, dialogs and sheets, tabs, tooltips, menus, toasts, star rating, cards and other display blocks |
| `src/styles.css`, `tailwind-preset.cjs` | tokens: colours, radii, fonts                                                                                                                                                              |

```bash
pnpm --filter @tawla/ui test | lint | typecheck
```

Rules: logical properties only (`ps-*`, `ms-*`, `text-start`) so that every component mirrors in Arabic; no text of its
own (labels come in as props); visible focus and AA contrast.

Details: [`docs/contracts/web-core.md`](../../docs/contracts/web-core.md), section 7.
