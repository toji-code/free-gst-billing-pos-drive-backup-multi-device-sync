import { useCallback, useEffect, useRef, useState } from 'react';

export type SearchCacheScope = 'items' | 'parties' | 'transactions' | 'all';

export interface PagedFetchResult<T> {
  items: T[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number;
}

export interface UseSeamlessPagedQueryOptions<T> {
  query: string;
  pageSize?: number;
  debounceMs?: number;
  enabled?: boolean;
  workspaceEpoch?: number;
  cacheScope?: SearchCacheScope;
  cacheKeyPrefix?: string;
  getRowKey: (item: T) => string | number;
  fetcher: (args: { query: string; offset: number; limit: number }) => Promise<PagedFetchResult<T>>;
}

interface CacheEntry<T> {
  data: PagedFetchResult<T>;
  ts: number;
}

const CACHE_TTL_MS = 5000;
const MAX_CACHE_KEYS = 25;

// Module-level scoped LRU cache registry so invalidation takes effect synchronously (0ms)
const scopedCacheRegistry = new Map<string, CacheEntry<any>>();

function makeRegistryKey(scope: SearchCacheScope, prefix: string, query: string): string {
  return `${scope}:${prefix}:${query}`;
}

export function getSeamlessCacheSize(scope: SearchCacheScope = 'all'): number {
  if (scope === 'all') return scopedCacheRegistry.size;
  let count = 0;
  for (const key of scopedCacheRegistry.keys()) {
    if (key.startsWith(`${scope}:`)) count++;
  }
  return count;
}

export function seedSeamlessCacheEntryForTest<T>(
  scope: SearchCacheScope,
  query: string,
  data: PagedFetchResult<T>,
  prefix = ''
): void {
  scopedCacheRegistry.set(makeRegistryKey(scope, prefix, query.trim()), {
    data,
    ts: Date.now(),
  });
}

export function invalidateSeamlessSearchCache(scope: SearchCacheScope = 'all'): void {
  if (scope === 'all') {
    scopedCacheRegistry.clear();
  } else {
    const prefix = `${scope}:`;
    for (const key of Array.from(scopedCacheRegistry.keys())) {
      if (key.startsWith(prefix)) {
        scopedCacheRegistry.delete(key);
      }
    }
  }
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bgs:search-cache-invalidate', { detail: { scope } }));
  }
}

/**
 * Companion hook for virtualized infinite scroll:
 * - Adaptive 90ms debounce on typed search (0ms on clear)
 * - Scoped 5s LRU micro-cache (instant backspace, 0ms mutation invalidation)
 * - Monotonic requestSeqRef + workspaceEpoch cancellation
 * - Primary-key deduplication across appended pages
 */
export function useSeamlessPagedQuery<T>({
  query,
  pageSize = 80,
  debounceMs = 90,
  enabled = true,
  workspaceEpoch = 0,
  cacheScope = 'all',
  cacheKeyPrefix = '',
  getRowKey,
  fetcher,
}: UseSeamlessPagedQueryOptions<T>) {
  const [items, setItems] = useState<T[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const nextOffsetRef = useRef(0);
  const isFetchingMoreRef = useRef(false);
  const epochRef = useRef(workspaceEpoch);

  // Invalidate cache on workspace switch
  useEffect(() => {
    if (epochRef.current !== workspaceEpoch) {
      epochRef.current = workspaceEpoch;
      invalidateSeamlessSearchCache('all');
      setItems([]);
      setTotalCount(0);
      setHasMore(false);
      nextOffsetRef.current = 0;
    }
  }, [workspaceEpoch]);

  const setCache = useCallback(
    (q: string, data: PagedFetchResult<T>) => {
      const regKey = makeRegistryKey(cacheScope, cacheKeyPrefix, q);
      if (scopedCacheRegistry.has(regKey)) scopedCacheRegistry.delete(regKey);
      scopedCacheRegistry.set(regKey, { data, ts: Date.now() });
      if (scopedCacheRegistry.size > MAX_CACHE_KEYS * 4) {
        const oldest = scopedCacheRegistry.keys().next().value;
        if (oldest !== undefined) scopedCacheRegistry.delete(oldest);
      }
    },
    [cacheKeyPrefix, cacheScope]
  );

  const resetAndFetch = useCallback(
    async (overrideQuery?: string, bypassCache = false) => {
      const q = (overrideQuery ?? query).trim();
      const seq = ++reqSeqRef.current;
      const startEpoch = epochRef.current;
      nextOffsetRef.current = 0;
      setError(null);

      // Fast 5s LRU cache hit for instant backspacing
      if (!bypassCache) {
        const regKey = makeRegistryKey(cacheScope, cacheKeyPrefix, q);
        const cached = scopedCacheRegistry.get(regKey);
        if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
          setItems(cached.data.items);
          setTotalCount(cached.data.totalCount);
          setHasMore(cached.data.hasMore);
          nextOffsetRef.current = cached.data.nextOffset;
          setIsInitialLoading(false);
          return;
        }
      }

      setIsInitialLoading(true);
      try {
        const res = await fetcher({ query: q, offset: 0, limit: pageSize });
        if (reqSeqRef.current !== seq || epochRef.current !== startEpoch) return;
        setItems(res.items);
        setTotalCount(res.totalCount);
        setHasMore(res.hasMore);
        nextOffsetRef.current = res.nextOffset;
        setCache(q, res);
      } catch (err: any) {
        if (reqSeqRef.current !== seq || epochRef.current !== startEpoch) return;
        setError(err?.message || 'Search failed');
      } finally {
        if (reqSeqRef.current === seq) {
          setIsInitialLoading(false);
        }
      }
    },
    [cacheKeyPrefix, cacheScope, fetcher, pageSize, query, setCache]
  );

  const loadNextPage = useCallback(async () => {
    if (!enabled || !hasMore || isFetchingMoreRef.current) return;
    isFetchingMoreRef.current = true;
    const seq = reqSeqRef.current;
    const startEpoch = epochRef.current;
    setIsLoadingMore(true);
    try {
      const res = await fetcher({ query: query.trim(), offset: nextOffsetRef.current, limit: pageSize });
      if (reqSeqRef.current !== seq || epochRef.current !== startEpoch) return;
      setItems((prev) => {
        const seen = new Set(prev.map(getRowKey));
        const merged = [...prev];
        for (const row of res.items) {
          const k = getRowKey(row);
          if (!seen.has(k)) {
            seen.add(k);
            merged.push(row);
          }
        }
        return merged;
      });
      setTotalCount(res.totalCount);
      setHasMore(res.hasMore);
      nextOffsetRef.current = res.nextOffset;
    } catch (err: any) {
      if (reqSeqRef.current !== seq || epochRef.current !== startEpoch) return;
      setError(err?.message || 'Failed to load next page');
    } finally {
      isFetchingMoreRef.current = false;
      setIsLoadingMore(false);
    }
  }, [enabled, fetcher, getRowKey, hasMore, pageSize, query]);

  const refresh = useCallback(() => {
    void resetAndFetch(undefined, true);
  }, [resetAndFetch]);

  // Listen to global mutation/company-switch cache invalidation events (zero stale 5s LRU)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onInvalidate = (e: Event) => {
      const targetScope = (e as CustomEvent)?.detail?.scope as SearchCacheScope | undefined;
      if (!targetScope || targetScope === 'all' || cacheScope === 'all' || targetScope === cacheScope) {
        if (enabled) {
          void resetAndFetch(undefined, true);
        }
      }
    };
    window.addEventListener('bgs:search-cache-invalidate', onInvalidate);
    return () => window.removeEventListener('bgs:search-cache-invalidate', onInvalidate);
  }, [cacheScope, enabled, resetAndFetch]);

  useEffect(() => {
    if (!enabled) return;
    const delay = query.trim().length === 0 ? 0 : debounceMs;
    const timer = window.setTimeout(() => {
      void resetAndFetch(query);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [debounceMs, enabled, query, resetAndFetch]);

  return {
    items,
    totalCount,
    hasMore,
    isInitialLoading,
    isLoadingMore,
    error,
    resetAndFetch,
    loadNextPage,
    refresh,
  };
}
