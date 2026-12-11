'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from './api-client';
import { DEFAULT_CATALOG, type Catalog } from './catalog';

/** Lists edited by the admin (active entries). The shared constants show until it loads, or if it cannot. */
export function useCatalog(): Catalog {
  const { data } = useQuery({
    queryKey: ['catalog'],
    queryFn: () => api.get<Catalog>('/catalog'),
    staleTime: 5 * 60_000,
  });
  return data ?? DEFAULT_CATALOG;
}
