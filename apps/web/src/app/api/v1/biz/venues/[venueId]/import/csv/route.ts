import { idSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, requireVenueAccess, route } from '@/server/api';
import { CSV_MAX_BYTES, previewCsv } from '@/server/biz/import';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/** Reads the CSV from multipart (`file`) or JSON (`{ csv }`). */
async function readCsv(request: Request): Promise<string> {
  const type = request.headers.get('content-type') ?? '';
  if (type.includes('multipart/form-data')) {
    const form = await request.formData();
    const file = form.get('file');
    if (!(file instanceof Blob))
      throw new ApiError('VALIDATION_ERROR', undefined, {
        details: { fieldErrors: { file: ['required'] } },
      });
    if (file.size > CSV_MAX_BYTES)
      throw new ApiError('VALIDATION_ERROR', 'The file is too large (max 1 MB)', { status: 413 });
    return new TextDecoder('utf-8').decode(await file.arrayBuffer());
  }
  const parsed = z
    .object({ csv: z.string().min(1).max(CSV_MAX_BYTES) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success)
    throw new ApiError('VALIDATION_ERROR', undefined, {
      details: { fieldErrors: { csv: ['required'] } },
    });
  return parsed.data.csv;
}

export const POST = route({
  summary:
    'Validate a menu CSV (multipart `file` or JSON `{ csv }`): returns the parsed menu to review and per-row errors. Nothing is saved',
  tags: ['biz:import'],
  auth: 'user',
  params: z.object({ venueId: idSchema }),
  rateLimit: RATE_LIMITS.uploads,
  handler: async ({ auth, params, request }) => {
    await requireVenueAccess(auth, params.venueId, 'menu:import');
    return previewCsv(await readCsv(request));
  },
});
