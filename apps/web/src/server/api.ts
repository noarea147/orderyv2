/**
 * Toolkit for route handlers — import everything an API route usually needs from one place:
 *
 *   import { route, ApiError, requireVenueAccess, assertPlanLimit, paginate, audit, RATE_LIMITS } from '@/server/api';
 *
 * Infra services have their own modules: `@/server/storage`, `@/server/images`, `@/server/email`,
 * `@/server/push`, `@/server/payments`, `@/server/sse`, `@/server/notifications`,
 * `@/server/analytics`, `@/server/clock`.
 */
export { route, isRouteHandler } from './route';
export type { AuthMode, RouteConfig, RouteContext, RouteHandler, RouteMeta } from './route';
export {
  ApiError,
  ERROR_STATUS,
  badRequest,
  conflict,
  errorResponse,
  forbidden,
  isApiError,
  isZodError,
  notFound,
  toApiError,
  unauthorized,
  zodDetails,
} from './errors';
export {
  authorize,
  isAllowed,
  requireAdmin,
  requireAuthUser,
  requireBusinessAccess,
  requireBusinessOwner,
  requireVenueAccess,
  requireVenueAccessVia,
} from './rbac';
export type { BusinessRef, VenueRef } from './rbac';
export {
  assertPlanFeature,
  assertPlanLimit,
  countPlanResource,
  getBusinessPlan,
  getVenuePlan,
} from './plan';
export type { BusinessPlan, PlanLimitOptions } from './plan';
export {
  decodeCursor,
  decodeOffset,
  encodeCursor,
  paginate,
  paginateOffset,
  prismaCursor,
} from './pagination';
export { audit, diffOf } from './audit';
export { RATE_LIMITS, clientIp, enforceRateLimit, getRateLimiter } from './rate-limit';
export type { RateLimitRule } from './rate-limit';
export { now, nowFor } from './clock';
export { log, logger } from './logger';
export { env } from './env';
export { getAuthContext, loadMemberships } from './auth/context';
export type { AuthContext, AuthUser, BusinessMembership, Memberships, VenueMembership } from './auth/context';
