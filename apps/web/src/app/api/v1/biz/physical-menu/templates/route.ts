import { prisma } from '@ordery/db';
import { route } from '@/server/api';
import { toTemplateDto } from '@/server/physical-menu/templates';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export const GET = route({
  summary: 'Active physical menu templates (format, sizes, materials, base price, layout, generated preview)',
  tags: ['biz:physical-menu'],
  auth: 'user',
  handler: async () => {
    const rows = await prisma.physicalMenuTemplate.findMany({
      where: { active: true },
      orderBy: [{ sortOrder: 'asc' }, { name: 'asc' }],
    });
    return { items: rows.map(toTemplateDto) };
  },
});
