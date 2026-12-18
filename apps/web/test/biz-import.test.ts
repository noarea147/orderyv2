import { prisma } from '@ordery/db';
import { describe, expect, it } from 'vitest';
import { GET as aiStatus } from '@/app/api/v1/biz/ai/status/route';
import { POST as commitRoute } from '@/app/api/v1/biz/venues/[venueId]/import/commit/route';
import { POST as csvRoute } from '@/app/api/v1/biz/venues/[venueId]/import/csv/route';
import { GET as templateRoute } from '@/app/api/v1/biz/venues/[venueId]/import/csv-template/route';
import { POST as photoRoute } from '@/app/api/v1/biz/venues/[venueId]/import/photo/route';
import { normalizeAiMenu } from '@/server/biz/ai';
import { csvTemplate, parseCsv, previewCsv } from '@/server/biz/import';
import { newOwner } from './biz-helpers';
import { call, ORIGIN, tokenFor } from './helpers';

const HEADER =
  'section_fr;section_ar;section_en;name_fr;name_ar;name_en;description_fr;description_ar;description_en;price;variant;tags';

describe('CSV parsing', () => {
  it('handles `;` and `,` delimiters, quotes, CRLF and the BOM', () => {
    expect(parseCsv('﻿a;b\r\n"x;1";"say ""hi"""\r\n').rows).toEqual([
      ['a', 'b'],
      ['x;1', 'say "hi"'],
    ]);
    const comma = parseCsv('a,b\n"4,500",2\n');
    expect(comma.delimiter).toBe(',');
    expect(comma.rows[1]).toEqual(['4,500', '2']);
  });

  it('the downloadable template is itself a valid import', () => {
    const preview = previewCsv(csvTemplate());
    expect(preview.errors).toEqual([]);
    expect(preview.stats).toEqual({ sections: 2, items: 4, variants: 2 });
    const creme = preview.menu!.sections[0]!.items.find((i) => i.name.fr === 'Café crème')!;
    expect(creme.priceMillimes).toBe(3000);
    expect(creme.variants.map((v) => v.priceMillimes)).toEqual([3000, 3800]);
  });

  it('reports per-row errors and keeps the valid rows', () => {
    const csv = [
      HEADER,
      'Cafés;;;Express;;;;;;1,800;;popular',
      ';;;Sans section;;;;;;2;;', // missing section
      'Cafés;;;Direct;;;;;;abc;;', // bad price
      'Cafés;;;Cappuccino;;;;;;4500;;', // millimes typed as dinars
      'Cafés;;;Latte;;;;;;5.5;;yummy', // unknown tag
      'Cafés;;;Express;;;;;;2;;', // duplicate
      'Jus;;;Citronnade;;;;;;4,5;;vegetarian|Fait maison',
    ].join('\n');
    const preview = previewCsv(csv);
    expect(preview.rows).toBe(7);
    expect(preview.validRows).toBe(2);
    expect(preview.errors.map((e) => [e.row, e.field, e.code])).toEqual([
      [3, 'section_fr', 'required'],
      [4, 'price', 'invalid_price'],
      [5, 'price', 'price_too_high'],
      [6, 'tags', 'unknown_tag'],
      [7, 'name_fr', 'duplicate_item'],
    ]);
    const citronnade = preview.menu!.sections[1]!.items[0]!;
    expect(citronnade).toMatchObject({ priceMillimes: 4500, tags: ['vegetarian', 'homemade'] });
  });

  it('missing columns are reported on the header line', () => {
    const preview = previewCsv('name;price\nExpress;1,8');
    expect(preview.menu).toBeNull();
    expect(preview.errors[0]).toMatchObject({
      row: 1,
      code: 'missing_column',
      field: 'section_fr',
    });
  });
});

describe('import routes', () => {
  it('template download, preview (JSON and multipart), then commit; re-import updates prices and logs them', async () => {
    const owner = await newOwner('premium', 'Import Café');
    const params = { venueId: owner.venueId };
    const template = await templateRoute(
      new Request(`${ORIGIN}/x`, { headers: { authorization: `Bearer ${owner.token}` } }),
      { params: Promise.resolve(params) },
    );
    expect(template.headers.get('content-type')).toContain('text/csv');

    const preview = await call<{ menu: unknown; errors: unknown[] }>(
      csvRoute,
      '/x',
      owner.as({ method: 'POST', params, body: { csv: csvTemplate() } }),
    );
    expect(preview.status).toBe(200);
    expect(preview.body.errors).toEqual([]);

    const form = new FormData();
    form.set('file', new Blob([csvTemplate()], { type: 'text/csv' }), 'menu.csv');
    const multipart = await csvRoute(
      new Request(`${ORIGIN}/x`, {
        method: 'POST',
        body: form,
        headers: { authorization: `Bearer ${owner.token}` },
      }),
      { params: Promise.resolve(params) },
    );
    expect(multipart.status).toBe(200);

    const commit = await call<{ itemsCreated: number; sectionsCreated: number }>(
      commitRoute,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: { menu: preview.body.menu, mode: 'append' },
      }),
    );
    expect(commit.status).toBe(201);
    expect(commit.body).toMatchObject({ sectionsCreated: 2, itemsCreated: 4 });
    const express = await prisma.menuItem.findFirstOrThrow({
      where: { section: { menu: { venueId: owner.venueId } }, searchText: { contains: 'express' } },
    });
    expect(express.priceMillimes).toBe(1800);

    // Same file with a new price: the item is updated in place and the change logged.
    const updated = previewCsv(
      csvTemplate().replace(
        'Express;اكسبريس;Espresso;;;;1,800',
        'Express;اكسبريس;Espresso;;;;2,000',
      ),
    );
    const again = await call<{ itemsCreated: number; itemsUpdated: number; priceChanges: number }>(
      commitRoute,
      '/x',
      owner.as({
        method: 'POST',
        params,
        body: { menu: updated.menu, mode: 'append' },
      }),
    );
    expect(again.body).toMatchObject({ itemsCreated: 0, itemsUpdated: 4, priceChanges: 1 });
    expect(
      (await prisma.menuItem.findUniqueOrThrow({ where: { id: express.id } })).priceMillimes,
    ).toBe(2000);
    expect(
      await prisma.priceChange.count({
        where: { itemId: express.id, oldMillimes: 1800, newMillimes: 2000 },
      }),
    ).toBe(1);
  });

  it('commit respects the plan item limit', async () => {
    const owner = await newOwner('free', 'Small Import');
    const menu = {
      sections: [
        {
          name: { fr: 'Tout' },
          items: Array.from({ length: 61 }, (_, i) => ({
            name: { fr: `Item ${i}` },
            priceMillimes: 1000,
          })),
        },
      ],
    };
    const result = await call<{ error: { code: string } }>(
      commitRoute,
      '/x',
      owner.as({ method: 'POST', params: { venueId: owner.venueId }, body: { menu } }),
    );
    expect(result.status).toBe(402);
    expect(result.body.error.code).toBe('PLAN_LIMIT');
    expect(
      await prisma.menuItem.count({ where: { section: { menu: { venueId: owner.venueId } } } }),
    ).toBe(0);
  });

  it('waiters cannot import', async () => {
    const result = await call(csvRoute, '/x', {
      as: 'waiter',
      method: 'POST',
      params: { venueId: 'seed_venue_01' },
      body: { csv: csvTemplate() },
    });
    expect(result.status).toBe(403);
  });
});

describe('AI import', () => {
  it('is reported as disabled and the photo route 404s without ANTHROPIC_API_KEY', async () => {
    delete process.env.ANTHROPIC_API_KEY;
    const status = await call<{ enabled: boolean }>(aiStatus, '/x', { as: 'owner1' });
    expect(status.body.enabled).toBe(false);
    const form = new FormData();
    form.set('file', new Blob([new Uint8Array([0xff, 0xd8, 0xff])]), 'menu.jpg');
    const response = await photoRoute(
      new Request(`${ORIGIN}/x`, {
        method: 'POST',
        body: form,
        headers: { authorization: `Bearer ${await tokenFor('owner1')}` },
      }),
      { params: Promise.resolve({ venueId: 'seed_venue_01' }) },
    );
    expect(response.status).toBe(404);
  });

  it('normalizes the model output into a valid ImportedMenu', () => {
    const menu = normalizeAiMenu({
      sections: [
        {
          name: { fr: 'Plats', ar: 'أطباق', en: '' },
          items: [
            {
              name: { fr: 'Ojja merguez', ar: 'عجة مرقاز', en: 'Merguez ojja' },
              description: { fr: '', ar: '', en: '' },
              priceMillimes: 0,
              tags: ['spicy', 'bogus'],
              variants: [
                { name: 'Simple', priceMillimes: 11000 },
                { name: 'Double', priceMillimes: 14500 },
              ],
            },
            {
              name: { fr: '', ar: '', en: '' },
              description: { fr: '', ar: '', en: '' },
              priceMillimes: 1,
              tags: [],
              variants: [],
            },
          ],
        },
        { name: { fr: 'Vide', ar: '', en: '' }, items: [] },
      ],
    });
    expect(menu.sections).toHaveLength(1);
    expect(menu.sections[0]!.name).toEqual({ fr: 'Plats', ar: 'أطباق', en: null });
    expect(menu.sections[0]!.items).toEqual([
      expect.objectContaining({ priceMillimes: 11000, tags: ['spicy'], description: null }),
    ]);
  });
});
