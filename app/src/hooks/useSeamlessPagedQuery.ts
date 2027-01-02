import { useCallback, useEffect, useRef, useState } from 'react';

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
  getRowKey: (item: T) => string | number;
  fetcher: (args: { query: string; offset: number; limit: number }) => Promise<PagedFetchResult<T>>;
}

interface CacheEntry<T> {
  data: PagedFetchResult<T>;
  ts: number;
}

const CACHE_TTL_MS = 5000;
const MAX_CACHE_KEYS = 25;

export function invalidateSeamlessSearchCache(scope: 'items' | 'parties' | 'transactions' | 'all' = 'all'): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bgs:search-cache-invalidate', { detail: { scope } }));
  }
}

/**
 * Companion hook for virtualized infinite scroll:
 * - Adaptive 90ms debounce on typed search (0ms on clear)
 * - In-memory 5s LRU micro-cache (instant backspace)
 * - Monotonic requestSeqRef + workspaceEpoch cancellation
 * - Primary-key deduplication across appended pages
 */
export function useSeamlessPagedQuery<T>({
  query,
  pageSize = 80,
  debounceMs = 90,
  enabled = true,
  workspaceEpoch = 0,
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
  const cacheRef = useRef<Map<string, CacheEntry<T>>>(new Map());
  const epochRef = useRef(workspaceEpoch);

  // Invalidate cache on workspace switch
  useEffect(() => {
    if (epochRef.current !== workspaceEpoch) {
      epochRef.current = workspaceEpoch;
      cacheRef.current.clear();
      setItems([]);
      setTotalCount(0);
      setHasMore(false);
      nextOffsetRef.current = 0;
    }
  }, [workspaceEpoch]);

  const setCache = useCallback((key: string, data: PagedFetchResult<T>) => {
    const map = cacheRef.current;
    if (map.has(key)) map.delete(key);
    map.set(key, { data, ts: Date.now() });
    if (map.size > MAX_CACHE_KEYS) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
  }, []);

  const resetAndFetch = useCallback(
    async (overrideQuery?: string) => {
      const q = (overrideQuery ?? query).trim();
      const seq = ++reqSeqRef.current;
      const startEpoch = epochRef.current;
      nextOffsetRef.current = 0;
      setError(null);

      // Fast 5s LRU cache hit for instant backspacing
      const cached = cacheRef.current.get(q);
      if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
        setItems(cached.data.items);
        setTotalCount(cached.data.totalCount);
        setHasMore(cached.data.hasMore);
        nextOffsetRef.current = cached.data.nextOffset;
        setIsInitialLoading(false);
        return;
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
    [fetcher, pageSize, query, setCache]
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
    cacheRef.current.clear();
    void resetAndFetch();
  }, [resetAndFetch]);

  // Listen to global mutation/company-switch cache invalidation events (zero stale 5s LRU)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onInvalidate = () => {
      cacheRef.current.clear();
      if (enabled) {
        void resetAndFetch();
      }
    };
    window.addEventListener('bgs:search-cache-invalidate', onInvalidate);
    return () => window.removeEventListener('bgs:search-cache-invalidate', onInvalidate);
  }, [enabled, resetAndFetch]);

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
