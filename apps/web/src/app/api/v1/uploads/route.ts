import { IMAGE_MAX_BYTES, imageVariantsSchema, uploadKindSchema } from '@ordery/shared';
import { z } from 'zod';
import { ApiError, RATE_LIMITS, route } from '@/server/api';
import { saveImage } from '@/server/images';
import { recordUpload } from '@/server/uploads';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const responseSchema = imageVariantsSchema.extend({
  kind: uploadKindSchema,
  width: z.number().int(),
  height: z.number().int(),
});

/**
 * `multipart/form-data` with `file` (JPG / PNG / WebP / HEIC, ≤ 8 MB) and `kind`.
 * The image is converted to WebP in three sizes; the response is the `{ thumb, card, full }`
 * object to store in the image field of whatever is being edited.
 */
export const POST = route({
  summary: 'Upload an image (resized to 200 / 600 / 1400 px WebP)',
  description: 'multipart/form-data: `file` (jpg, png, webp, heic; max 8 MB) and `kind`.',
  tags: ['uploads'],
  auth: 'user',
  rateLimit: RATE_LIMITS.uploads,
  status: 201,
  response: responseSchema,
  handler: async ({ request, user }) => {
    const declared = Number(request.headers.get('content-length') ?? 0);
    // Multipart framing adds a little to the file size: reject obviously oversized bodies early.
    if (declared > IMAGE_MAX_BYTES + 1024 * 1024) {
      throw new ApiError('VALIDATION_ERROR', 'Image too large (8 MB max)', {
        status: 413,
        details: { reason: 'image_too_large', maxBytes: IMAGE_MAX_BYTES },
      });
    }
    if (!(request.headers.get('content-type') ?? '').toLowerCase().includes('multipart/form-data')) {
      throw new ApiError('BAD_REQUEST', 'Send the image as multipart/form-data');
    }
    let form: FormData;
    try {
      form = await request.formData();
    } catch {
      throw new ApiError('BAD_REQUEST', 'Malformed multipart body');
    }
    const kind = uploadKindSchema.safeParse(form.get('kind') ?? 'photo');
    if (!kind.success) {
      throw new ApiError('VALIDATION_ERROR', 'Unknown upload kind', { details: { fieldErrors: { kind: ['invalid'] } } });
    }
    const file = form.get('file');
    if (!(file instanceof Blob)) {
      throw new ApiError('VALIDATION_ERROR', 'Missing file', { details: { fieldErrors: { file: ['required'] } } });
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { keyBase, ...image } = await saveImage(bytes, kind.data);
    // Who stored it: an image is only accepted in a record sent by its uploader (or their venue).
    await recordUpload(keyBase, user.id);
    return { kind: kind.data, ...image };
  },
});
