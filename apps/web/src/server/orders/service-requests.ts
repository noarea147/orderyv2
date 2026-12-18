/**
 * "Call the waiter" / "Request the bill" from a table QR. A request shows up live in the
 * service lane of the order board until a staff member acknowledges it. Repeated taps while a
 * request of the same kind is still open for the table return the open one (no spam).
 */
import { prisma, type ServiceRequest, type ServiceRequestType } from '@ordery/db';
import { z } from 'zod';
import type { AuthContext } from '../auth/context';
import { ApiError } from '../errors';
import { requireVenueAccess, requireVenueAccessVia } from '../rbac';
import { channels, publish } from '../sse';

export const SERVICE_REQUEST_TYPES = ['call_waiter', 'bill'] as const;

export const serviceRequestCreateSchema = z.object({
  qrToken: z.string().trim().min(8).max(64),
  type: z.enum(SERVICE_REQUEST_TYPES),
  /** Bill: preferred way to pay. */
  paymentPreference: z.enum(['cash', 'card']).nullish(),
  note: z.string().trim().max(140).nullish(),
});
export type ServiceRequestCreateInput = z.infer<typeof serviceRequestCreateSchema>;

export const serviceRequestDtoSchema = z.object({
  id: z.string(),
  venueId: z.string(),
  type: z.enum(SERVICE_REQUEST_TYPES),
  status: z.enum(['open', 'acknowledged']),
  table: z.object({ id: z.string(), label: z.string(), zone: z.string().nullable() }).nullable(),
  note: z.string().nullable(),
  createdAt: z.string(),
  acknowledgedAt: z.string().nullable(),
});
export type ServiceRequestDto = z.infer<typeof serviceRequestDtoSchema>;

type Row = ServiceRequest & { table: { id: string; label: string; zone: string | null } | null };

export function toServiceRequestDto(row: Row): ServiceRequestDto {
  return {
    id: row.id,
    venueId: row.venueId,
    type: row.type,
    status: row.status,
    table: row.table,
    note: row.note,
    createdAt: row.createdAt.toISOString(),
    acknowledgedAt: row.acknowledgedAt ? row.acknowledgedAt.toISOString() : null,
  };
}

const INCLUDE = { table: { select: { id: true, label: true, zone: true } } } as const;

/** An open request younger than this is reused instead of creating a new one. */
const DEDUPE_MS = 10 * 60_000;

export async function createServiceRequest(
  input: ServiceRequestCreateInput,
  now: Date,
): Promise<{ request: ServiceRequestDto; created: boolean }> {
  const table = await prisma.table.findUnique({
    where: { qrToken: input.qrToken },
    select: { id: true, venueId: true, venue: { select: { status: true } } },
  });
  if (!table) {
    const venue = await prisma.venue.findUnique({ where: { qrToken: input.qrToken }, select: { id: true } });
    if (venue) {
      throw new ApiError('BAD_REQUEST', 'Scan the QR code on your table to call the staff', {
        details: { reason: 'table_required' },
      });
    }
    throw new ApiError('NOT_FOUND', 'Unknown QR code');
  }
  if (table.venue.status !== 'published') throw new ApiError('NOT_FOUND', 'Unknown QR code');

  const open = await prisma.serviceRequest.findFirst({
    where: {
      tableId: table.id,
      type: input.type as ServiceRequestType,
      status: 'open',
      createdAt: { gte: new Date(now.getTime() - DEDUPE_MS) },
    },
    include: INCLUDE,
    orderBy: { createdAt: 'desc' },
  });
  if (open) return { request: toServiceRequestDto(open), created: false };

  const note =
    input.type === 'bill' && input.paymentPreference
      ? [input.paymentPreference, input.note].filter(Boolean).join(' · ')
      : (input.note ?? null);
  const row = await prisma.serviceRequest.create({
    data: {
      venueId: table.venueId,
      tableId: table.id,
      type: input.type,
      note: note || null,
      createdAt: now,
    },
    include: INCLUDE,
  });
  const dto = toServiceRequestDto(row);
  publish(channels.venueOrders(table.venueId), 'service.created', { request: dto, at: now.toISOString() });
  return { request: dto, created: true };
}

/** Open requests (and the ones acknowledged in the last 10 minutes, faded on the board). */
export async function listServiceRequests(venueId: string, now: Date): Promise<ServiceRequestDto[]> {
  const rows = await prisma.serviceRequest.findMany({
    where: {
      venueId,
      OR: [
        { status: 'open', createdAt: { gte: new Date(now.getTime() - 12 * 3600_000) } },
        { status: 'acknowledged', acknowledgedAt: { gte: new Date(now.getTime() - 10 * 60_000) } },
      ],
    },
    include: INCLUDE,
    orderBy: { createdAt: 'asc' },
    take: 100,
  });
  return rows.map(toServiceRequestDto);
}

export async function requireServiceBoard(auth: AuthContext, venueId: string) {
  return requireVenueAccess(auth, venueId, 'order:board');
}

export async function acknowledgeServiceRequest(
  auth: AuthContext,
  id: string,
  now: Date,
): Promise<ServiceRequestDto> {
  await requireVenueAccessVia(auth, 'order:update_status', () =>
    prisma.serviceRequest.findUnique({ where: { id }, select: { venueId: true } }).then((r) => r?.venueId ?? null),
  );
  await prisma.serviceRequest.updateMany({
    where: { id, status: 'open' },
    data: { status: 'acknowledged', acknowledgedAt: now, acknowledgedById: auth.user?.id ?? null },
  });
  const row = await prisma.serviceRequest.findUniqueOrThrow({ where: { id }, include: INCLUDE });
  const dto = toServiceRequestDto(row);
  publish(channels.venueOrders(row.venueId), 'service.updated', { request: dto, at: now.toISOString() });
  return dto;
}

/** Status of a request for the guest who made it (QR page polls it to show "on the way"). */
export async function getServiceRequestForTable(id: string, qrToken: string): Promise<ServiceRequestDto> {
  const row = await prisma.serviceRequest.findUnique({ where: { id }, include: { ...INCLUDE, table: { select: { id: true, label: true, zone: true, qrToken: true } } } });
  if (!row || !row.table || row.table.qrToken !== qrToken) throw new ApiError('NOT_FOUND', 'Request not found');
  const { qrToken: _token, ...table } = row.table;
  void _token;
  return toServiceRequestDto({ ...row, table });
}
