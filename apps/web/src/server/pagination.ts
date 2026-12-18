/**
 * Cursor pagination helpers. A cursor is an opaque base64url JSON value; the API returns
 * `{ items, nextCursor }` (`Paginated<T>` of `@ordery/shared`).
 */
import type { Paginated } from '@ordery/shared';
import { ApiError } from './errors';

/** Encodes any JSON-serialisable value (dates become ISO strings) as an opaque cursor. */
export function encodeCursor(value: unknown): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

/** Decodes a cursor; throws 400 `BAD_REQUEST` when it is malformed. */
export function decodeCursor<T = unknown>(cursor: string): T {
  try {
    return JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as T;
  } catch {
    throw new ApiError('BAD_REQUEST', 'Invalid cursor');
  }
}

/**
 * Turns `limit + 1` fetched rows into a page: drops the extra row and builds the next cursor
 * from the last row that is returned.
 *
 *   const rows = await prisma.review.findMany({ take: limit + 1, ...prismaCursor(cursor), orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
 *   return paginate(rows, limit, (row) => row.id);
 */
export function paginate<T>(rows: T[], limit: number, cursorOf: (row: T) => unknown): Paginated<T> {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  const last = items[items.length - 1];
  return { items, nextCursor: hasMore && last !== undefined ? encodeCursor(cursorOf(last)) : null };
}

/**
 * Prisma arguments for id-cursor pagination (stable when `orderBy` ends with the unique `id`).
 * Spread into `findMany`: `{ take: limit + 1, ...prismaCursor(query.cursor) }`.
 */
export function prismaCursor(cursor: string | undefined): { cursor?: { id: string }; skip?: number } {
  if (!cursor) return {};
  const id = decodeCursor<unknown>(cursor);
  if (typeof id !== 'string' || id.length === 0) throw new ApiError('BAD_REQUEST', 'Invalid cursor');
  return { cursor: { id }, skip: 1 };
}

/**
 * Offset cursors for lists that are ranked in memory (search results, feeds):
 * `const offset = decodeOffset(query.cursor)` then `paginateOffset(sorted, offset, limit)`.
 */
export function decodeOffset(cursor: string | undefined): number {
  if (!cursor) return 0;
  const value = decodeCursor<{ o?: unknown }>(cursor)?.o;
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 0) {
    throw new ApiError('BAD_REQUEST', 'Invalid cursor');
  }
  return value;
}

export function paginateOffset<T>(all: T[], offset: number, limit: number): Paginated<T> {
  const items = all.slice(offset, offset + limit);
  const next = offset + limit;
  return { items, nextCursor: next < all.length ? encodeCursor({ o: next }) : null };
}
