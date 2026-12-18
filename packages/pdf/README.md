# @ordery/pdf

Print-ready vector PDFs for Ordery's physical menu shop: the menu with empty price-tile slots, the digit tile sheet,
the staff Swap Guide, and table QR sheets. Node only, no database access.

| Function                                   | Output                                                         |
| ------------------------------------------ | -------------------------------------------------------------- |
| `renderPhysicalMenuPdf(input)`             | menu print file (wall board, table stand, tent card, sticker)  |
| `renderTileSheetPdf(input)`                | all digit tiles at true size with cut ticks                    |
| `renderSwapGuidePdf(input)`                | A4 staff guide: old tiles → new tiles                          |
| `renderTableQrSheetPdf(input)`             | A4 grid of table QR cards                                      |
| `qrSvg(url)`                               | standalone SVG string                                          |
| `fitsTemplate(template, size, rows, secs)` | `{ fits, capacity }` for the "fits / too many items" indicator |
| `buildPartnerSpec(input)`                  | JSON spec for the print partner ZIP                            |

Exact input types and setup notes (Next.js config, fonts, images): [`docs/contracts/pdf.md`](../../docs/contracts/pdf.md).
Design choices: [`docs/decisions/pdf.md`](../../docs/decisions/pdf.md).

```sh
pnpm --filter @ordery/pdf test        # 43 tests
pnpm --filter @ordery/pdf samples out # writes 10 sample PDFs to ./out
```

Fonts in `fonts/` (Cairo, Tajawal, Amiri, Inter, Playfair Display) are licensed under the SIL Open Font License 1.1
(`fonts/OFL-<Family>.txt`).
