'use client';

import { useMutation, useQuery, useQueryClient, type QueryKey } from '@tanstack/react-query';
import { toast } from '@ordery/ui';
import { useTranslations } from 'next-intl';
import { useCallback } from 'react';
import { api, errorMessageKey, isApiClientError } from '@/lib/api-client';
import type { AiStatusDto, BizVenueDto } from './types';

/** Query keys of the dashboard, scoped by venue so switching venues never shows stale data. */
export const dashKeys = {
  venue: (venueId: string) => ['biz', venueId, 'venue'] as const,
  checklist: (venueId: string) => ['biz', venueId, 'checklist'] as const,
  overview: (venueId: string) => ['biz', venueId, 'overview'] as const,
  menus: (venueId: string) => ['biz', venueId, 'menus'] as const,
  physicalSync: (venueId: string) => ['biz', venueId, 'physical-sync'] as const,
  hours: (venueId: string) => ['biz', venueId, 'hours'] as const,
  calendar: (venueId: string, from: string, to: string) => ['biz', venueId, 'calendar', from, to] as const,
  events: (venueId: string, scope: string) => ['biz', venueId, 'events', scope] as const,
  tables: (venueId: string) => ['biz', venueId, 'tables'] as const,
  reviews: (venueId: string, filters: Record<string, unknown>) => ['biz', venueId, 'reviews', filters] as const,
  reviewSummary: (venueId: string) => ['biz', venueId, 'reviews-summary'] as const,
  staff: (venueId: string) => ['biz', venueId, 'staff'] as const,
  photos: (venueId: string) => ['biz', venueId, 'photos'] as const,
  priceHistory: (itemId: string) => ['biz', 'item', itemId, 'price-history'] as const,
  aiStatus: ['biz', 'ai-status'] as const,
};

/** Translated message for any API error (`errors.*`), with the server message for validation details. */
export function useErrorMessage() {
  const tg = useTranslations();
  return useCallback(
    (error: unknown): string => {
      const key = errorMessageKey(error);
      if (isApiClientError(error) && error.code === 'PROFANITY') return tg('dashboard.ui.profanity');
      if (isApiClientError(error) && (error.code === 'CONFLICT' || error.code === 'BAD_REQUEST')) {
        return error.message || tg(key);
      }
      return tg(key);
    },
    [tg],
  );
}

/** Toasts the translated error. */
export function useErrorToast() {
  const message = useErrorMessage();
  return useCallback((error: unknown) => toast.error(message(error)), [message]);
}

/**
 * `useMutation` with the dashboard conventions: error toast, optional success toast and the
 * listed query keys invalidated on settle.
 */
export function useDashMutation<TVars, TData = unknown>(options: {
  mutationFn: (vars: TVars) => Promise<TData>;
  invalidate?: QueryKey[];
  success?: string | ((data: TData, vars: TVars) => string | null);
  onSuccess?: (data: TData, vars: TVars) => void;
  onMutate?: (vars: TVars) => unknown;
  onError?: (error: unknown, vars: TVars, context: unknown) => void;
}) {
  const queryClient = useQueryClient();
  const toastError = useErrorToast();
  return useMutation<TData, unknown, TVars, unknown>({
    mutationFn: options.mutationFn,
    onMutate: options.onMutate,
    onSuccess: (data, vars) => {
      const text = typeof options.success === 'function' ? options.success(data, vars) : options.success;
      if (text) toast.success(text);
      options.onSuccess?.(data, vars);
    },
    onError: (error, vars, context) => {
      options.onError?.(error, vars, context);
      toastError(error);
    },
    onSettled: async () => {
      await Promise.all(
        (options.invalidate ?? []).map((key) => queryClient.invalidateQueries({ queryKey: key })),
      );
    },
  });
}

export function useVenue(venueId: string, initialData?: BizVenueDto) {
  return useQuery({
    queryKey: dashKeys.venue(venueId),
    queryFn: () => api.get<BizVenueDto>(`/biz/venues/${venueId}`),
    initialData,
  });
}

export function useAiStatus() {
  return useQuery({
    queryKey: dashKeys.aiStatus,
    queryFn: () => api.get<AiStatusDto>('/biz/ai/status'),
    staleTime: 5 * 60_000,
  });
}
