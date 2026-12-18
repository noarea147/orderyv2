import { prisma, type Prisma } from '@ordery/db';
import { physicalMenuTemplateSchema } from '@ordery/shared';
import { audit, authorize, route } from '@/server/api';
import { toTemplateDto } from '@/server/physical-menu/templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'All physical menu templates (active and inactive) with their order counts',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  handler: async ({ auth }) => {
    authorize(auth, 'physical_menu_template:manage');
    const rows = await prisma.physicalMenuTemplate.findMany({
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
      include: { _count: { select: { orders: true } } },
    });
    return { items: rows.map((r) => ({ ...toTemplateDto(r), orderCount: r._count.orders })) };
  },
});

export const POST = route({
  summary: 'Create a template (layout JSON validated: columns, capacity, orientation, tile size, QR mode)',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  body: physicalMenuTemplateSchema,
  status: 201,
  handler: async ({ auth, body }) => {
    authorize(auth, 'physical_menu_template:manage');
    const last = await prisma.physicalMenuTemplate.aggregate({ _max: { sortOrder: true } });
    const row = await prisma.physicalMenuTemplate.create({
      data: {
        ...body,
        sizes: [...new Set(body.sizes)],
        materials: [...new Set(body.materials)],
        previewImage: body.previewImage ?? null,
        layout: body.layout as unknown as Prisma.InputJsonValue,
        sortOrder: (last._max.sortOrder ?? -1) + 1,
      },
    });
    await audit(auth, 'physical_menu_template.create', 'physical_menu_template', row.id, { code: row.code });
    return toTemplateDto(row);
  },
});
