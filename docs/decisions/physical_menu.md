# Decisions — physical menu shop + Swap Guide

- **No schema change.** Refill kits reuse `PhysicalMenuOrder` (`kind = refill_kit`) and keep the parent's
  `templateId` (the column is nullable, but the tile size comes from the template, so the tile sheet of a refill
  matches the board).
- **Slots are created at proof time**, not at draft time: the proof is the first moment the content is frozen.
  `slotIndex` is 0-based like the seed; the number printed next to a slot and shown in the guide is `slotIndex + 1`.
- **Print files are rendered from the slots** (labels, item order, variant labels), not from the live menu, so a
  re-download after approval is the approved content. Files are stored through `saveFile` but downloaded through
  authenticated routes (`/biz/physical-menu/:id/menu.pdf`), never through the public storage URL. A missing file
  (seed orders, lost storage) is rendered on demand and stored.
- **Content must fit one sheet** (`measureMenuLayout().fits`) to create a draft / proof — a menu that silently
  continues on a second board is not what an owner orders. The quote shows "fits / too many items" live; capacity
  comes from `fitsTemplate` (template capacity × area ratio) and is capped below the item count when the exact
  measure says it does not fit.
- **Empty selection lists mean "everything".** When the owner keeps all items of a section (or of the menu), the
  wizard sends empty lists so items added before the proof are included; explicit ids are sent only for partial
  selections. Without `menuId`, the default menu that actually has items is used (a new venue starts with an empty
  default menu).
- **Approve folds in price-only edits** made after the proof (no digits are printed, only the kit changes) and
  refuses a changed layout with `proof_outdated` so the owner never approves a stale print file.
- **Headroom defaults to on in the wizard** (2 dinar digits per slot): the cost is one blank tile per cheap price,
  the benefit is no reprint when a 9,500 drink goes to 10,000. The owner can turn it off.
- **Custom size pricing**: priced like the smallest standard size that covers the area (A1 × area ratio above
  A1), instead of the flat `custom` multiplier, so a 30 × 40 cm board is not billed like a giant one. Standard
  sizes use the config multipliers exactly like `/business/pricing` and the seed.
- **Per-table templates**: one copy per table; the PDF gets the first `quantity` tables' QR codes (table order,
  natural label sort). With no tables, the venue QR is printed on every copy. The digit kit is multiplied by the
  quantity; the Swap Guide multiplies each swap by the number of copies.
- **Mark synced trusts the owner**: it records the new tiles even if the spare kit was short (inventory floors at
  0; the response reports the shortfall). Slots that overflow (`SLOT_TOO_SMALL`) are never synced and stay out of
  sync until a reprint. Waiters can read the guide (they do the swapping) but only manager / editor / owner confirm.
- **Spare inventory accounting**: removed tiles return to the box before new ones are counted (net use, same as
  `planSwapGuide`); a delivered refill kit adds its tiles to the parent's `spareInventory`.
- **Cash on delivery** follows the shared decision: the order is `paid` ("Confirmed") at once with a pending
  payment; the admin marking it `delivered` confirms the cash payment. Konnect orders become `paid` from the
  payment hook; a failed / cancelled payment leaves the order `approved` so the owner can retry.
- **Admin cancellation of a paid order** only books the refund (`markRefunded`): Konnect has no refund API.
- **Partner ZIP without a dependency**: a 100-line deflate ZIP writer/reader on `node:zlib` (`crc32`,
  `deflateRawSync`) instead of adding `archiver`/`jszip` to the lockfile while other agents install packages.
- **Template previews are generated SVGs** drawn from the real layout config (columns, tile frames, QR block,
  tent-card fold) in the venue colour; the seeded `previewImage` values are random photos, so the UI uses
  `previewUrl` and keeps `previewImage` as an optional admin field.
- **Live preview = the real renderer** (`POST /biz/physical-menu/preview.pdf`, first copy only), shown in an iframe
  from a blob URL; it is rate-limited (40 / min / user).
- **Notifications**: every status change after payment notifies the owner + managers in their own locale (in-app
  + email, push on shipped / delivered). Draft / proof / approve are the owner's own actions and are not notified.
- **One open payment per order**: choosing another method closes the previous payment (after asking the provider
  whether it was paid), and a successful payment cancels the others, so nothing is collected twice.
- **"Layout changed" counts items created after the proof approval** (`layoutCutoff`): approval re-checks that the
  proof matches the selection, so older items that are not printed were left out on purpose.
