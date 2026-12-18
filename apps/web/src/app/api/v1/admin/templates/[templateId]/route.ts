import { prisma, type Prisma } from '@ordery/db';
import { idSchema, physicalMenuTemplateSchema } from '@ordery/shared';
import { z } from 'zod';
import { audit, authorize, diffOf, route } from '@/server/api';
import { loadTemplate, toTemplateDto } from '@/server/physical-menu/templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const params = z.object({ templateId: idSchema });

export const GET = route({
  summary: 'One physical menu template',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  params,
  handler: async ({ auth, params }) => {
    authorize(auth, 'physical_menu_template:manage');
    return toTemplateDto(await loadTemplate(params.templateId));
  },
});

export const PATCH = route({
  summary: 'Update a template (any subset of fields; layout JSON validated). Orders keep their snapshot.',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  params,
  body: physicalMenuTemplateSchema.partial().extend({ sortOrder: z.number().int().min(0).max(1000).optional() }),
  handler: async ({ auth, params, body }) => {
    authorize(auth, 'physical_menu_template:manage');
    const before = await loadTemplate(params.templateId);
    const data: Prisma.PhysicalMenuTemplateUpdateInput = {
      ...body,
      ...(body.sizes ? { sizes: [...new Set(body.sizes)] } : {}),
      ...(body.materials ? { materials: [...new Set(body.materials)] } : {}),
      ...(body.layout ? { layout: body.layout as unknown as Prisma.InputJsonValue } : {}),
    };
    const row = await prisma.physicalMenuTemplate.update({ where: { id: before.id }, data });
    await audit(
      auth,
      'physical_menu_template.update',
      'physical_menu_template',
      row.id,
      diffOf(before as unknown as Record<string, unknown>, body as Record<string, unknown>),
    );
    return toTemplateDto(row);
  },
});

export const DELETE = route({
  summary: 'Delete a template never ordered; a template with orders is deactivated instead',
  tags: ['admin:physical-menu'],
  auth: 'admin',
  params,
  handler: async ({ auth, params }) => {
    authorize(auth, 'physical_menu_template:manage');
    const row = await loadTemplate(params.templateId);
    const orders = await prisma.physicalMenuOrder.count({ where: { templateId: row.id } });
    if (orders > 0) {
      await prisma.physicalMenuTemplate.update({ where: { id: row.id }, data: { active: false } });
      await audit(auth, 'physical_menu_template.deactivate', 'physical_menu_template', row.id, { orders });
      return { deleted: false, deactivated: true };
    }
    await prisma.physicalMenuTemplate.delete({ where: { id: row.id } });
    await audit(auth, 'physical_menu_template.delete', 'physical_menu_template', row.id, { code: row.code });
    return { deleted: true, deactivated: false };
  },
});
