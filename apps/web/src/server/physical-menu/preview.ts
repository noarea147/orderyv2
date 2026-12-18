/** Live PDF preview of a configuration that is not saved yet (style step of the wizard). */
import { prisma } from '@ordery/db';
import { renderPhysicalMenuPdf } from '@ordery/pdf';
import type { PhysicalMenuCreateInput } from '@ordery/shared';
import type { AuthContext } from '../auth/context';
import { requireVenueAccess } from '../rbac';
import { logoForPdf, menuPdfInput, pdfSections, qrInputFor, resolveContent, slotWidthFor } from './content';
import { assertTemplateOptions, loadTemplate } from './templates';

export async function previewPdf(auth: AuthContext, input: PhysicalMenuCreateInput): Promise<Buffer> {
  const venueRef = await requireVenueAccess(auth, input.venueId, 'physical_menu:order');
  const template = await loadTemplate(input.templateId, { activeOnly: true });
  assertTemplateOptions(template, input.size, input.material);
  const venue = await prisma.venue.findUniqueOrThrow({
    where: { id: venueRef.id },
    select: { id: true, name: true, logo: true, qrToken: true, themeColor: true },
  });
  const content = await resolveContent(venue.id, input);
  const slotWidth = slotWidthFor(
    content.slots.map((s) => s.priceMillimes),
    input.priceFormat,
    input.headroom,
  );
  // A preview shows one copy (per-table QR: the first table).
  const [qr, logo] = await Promise.all([
    qrInputFor(template, venue, 1),
    input.logoPlacement === 'none' ? Promise.resolve(null) : logoForPdf(venue.logo),
  ]);
  return renderPhysicalMenuPdf(
    menuPdfInput({
      template,
      size: input.size,
      customSizeMm: input.customSizeMm,
      venue,
      sections: pdfSections(content),
      language: input.language,
      priceFormat: input.priceFormat,
      slotWidth,
      fontPair: input.fontPair,
      colorTheme: input.colorTheme,
      logoPlacement: input.logoPlacement,
      qr,
      logo,
    }),
  );
}
