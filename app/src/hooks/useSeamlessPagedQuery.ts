import { useCallback, useEffect, useId, useRef, useState } from 'react';

export type SearchCacheScope = 'items' | 'parties' | 'transactions' | 'all';

export interface PagedFetchResult<T> {
  items: T[];
  totalCount: number;
  hasMore: boolean;
  nextOffset: number;
  superseded?: boolean;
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
  fetcher: (args: { query: string; offset: number; limit: number; callerId?: string }) => Promise<PagedFetchResult<T>>;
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

/**
 * Pure batch merger for offset pagination: appends new rows strictly deduplicated by key,
 * advances `nextOffset`, and stops `hasMore` cleanly if server returns 0 rows.
 */
export function mergePagedBatch<T>(
  prevItems: T[],
  res: PagedFetchResult<T>,
  prevOffset: number,
  getRowKey: (item: T) => string | number
): { items: T[]; totalCount: number; hasMore: boolean; nextOffset: number } {
  const seen = new Set(prevItems.map(getRowKey));
  const merged = [...prevItems];
  for (const row of res.items || []) {
    const k = getRowKey(row);
    if (!seen.has(k)) {
      seen.add(k);
      merged.push(row);
    }
  }
  const returnedCount = Array.isArray(res.items) ? res.items.length : 0;
  const resolvedTotal = Math.max(merged.length, Number(res.totalCount || 0));
  const resolvedNextOffset =
    typeof res.nextOffset === 'number' && res.nextOffset > prevOffset
      ? res.nextOffset
      : prevOffset + returnedCount;
  const resolvedHasMore =
    returnedCount > 0 &&
    (typeof res.hasMore === 'boolean' ? res.hasMore : resolvedNextOffset < resolvedTotal);
  return {
    items: merged,
    totalCount: resolvedTotal,
    hasMore: resolvedHasMore,
    nextOffset: resolvedNextOffset,
  };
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
 * - Scoped 5s LRU micro-cache strictly for offset === 0 (never shadows Page 2+!)
 * - Stores `fetcher`, `getRowKey`, `query`, `hasMore`, `nextOffset`, and `isLoadingMore`
 *   in refs so inline arrow functions from parent re-renders NEVER cancel Page 2+ fetches!
 * - Per-instance `callerId` prevents cross-component superseded cancellation in the Read Worker.
 * - Primary-key deduplication across appended pages + zero stale lock mutexes.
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
  const reactId = useId();
  const callerIdRef = useRef(`${cacheKeyPrefix || cacheScope}:${reactId}`);

  const [items, setItems] = useState<T[]>([]);
  const [totalCount, setTotalCount] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [isInitialLoading, setIsInitialLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reqSeqRef = useRef(0);
  const loadMoreSeqRef = useRef(0);
  const nextOffsetRef = useRef(0);
  const hasMoreRef = useRef(false);
  const isFetchingMoreRef = useRef(false);
  const epochRef = useRef(workspaceEpoch);

  // Latest-value refs prevent inline `fetcher` / `getRowKey` arrow functions from
  // triggering resetAndFetch() on every scroll frame or setIsLoadingMore(true) render!
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const getRowKeyRef = useRef(getRowKey);
  getRowKeyRef.current = getRowKey;
  const queryRef = useRef(query);
  queryRef.current = query;
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  const pageSizeRef = useRef(pageSize);
  pageSizeRef.current = pageSize;
  const cacheScopeRef = useRef(cacheScope);
  cacheScopeRef.current = cacheScope;
  const cacheKeyPrefixRef = useRef(cacheKeyPrefix);
  cacheKeyPrefixRef.current = cacheKeyPrefix;

  const setCache = useCallback((q: string, data: PagedFetchResult<T>) => {
    const regKey = makeRegistryKey(cacheScopeRef.current, cacheKeyPrefixRef.current, q);
    if (scopedCacheRegistry.has(regKey)) scopedCacheRegistry.delete(regKey);
    scopedCacheRegistry.set(regKey, { data, ts: Date.now() });
    if (scopedCacheRegistry.size > MAX_CACHE_KEYS * 4) {
      const oldest = scopedCacheRegistry.keys().next().value;
      if (oldest !== undefined) scopedCacheRegistry.delete(oldest);
    }
  }, []);

  // Invalidate cache on workspace switch
  useEffect(() => {
    if (epochRef.current !== workspaceEpoch) {
      epochRef.current = workspaceEpoch;
      reqSeqRef.current++;
      nextOffsetRef.current = 0;
      hasMoreRef.current = false;
      isFetchingMoreRef.current = false;
      invalidateSeamlessSearchCache('all');
      setItems([]);
      setTotalCount(0);
      setHasMore(false);
      setIsLoadingMore(false);
    }
  }, [workspaceEpoch]);

  const resetAndFetch = useCallback(
    async (overrideQuery?: string, bypassCache = false) => {
      const q = (overrideQuery ?? queryRef.current).trim();
      const seq = ++reqSeqRef.current;
      const startEpoch = epochRef.current;
      const limit = pageSizeRef.current;
      nextOffsetRef.current = 0;
      hasMoreRef.current = false;
      isFetchingMoreRef.current = false;
      setIsLoadingMore(false);
      setError(null);

      // Fast 5s LRU cache hit ONLY for offset === 0 initial queries (never Page 2+)
      if (!bypassCache) {
        const regKey = makeRegistryKey(cacheScopeRef.current, cacheKeyPrefixRef.current, q);
        const cached = scopedCacheRegistry.get(regKey);
        if (cached && Date.now() - cached.ts < CACHE_TTL_MS) {
          const cachedItems = cached.data.items || [];
          const resolvedTotal = Number(cached.data.totalCount || cachedItems.length);
          const resolvedNext =
            typeof cached.data.nextOffset === 'number' && cached.data.nextOffset > 0
              ? cached.data.nextOffset
              : cachedItems.length;
          const resolvedHasMore =
            cachedItems.length > 0 &&
            (typeof cached.data.hasMore === 'boolean'
              ? cached.data.hasMore
              : resolvedNext < resolvedTotal);
          nextOffsetRef.current = resolvedNext;
          hasMoreRef.current = resolvedHasMore;
          setItems(cachedItems);
          setTotalCount(resolvedTotal);
          setHasMore(resolvedHasMore);
          setIsInitialLoading(false);
          return;
        }
      }

      setIsInitialLoading(true);
      try {
        const res = await fetcherRef.current({
          query: q,
          offset: 0,
          limit,
          callerId: callerIdRef.current,
        });
        if (reqSeqRef.current !== seq || epochRef.current !== startEpoch || res?.superseded) return;
        const pageItems = res.items || [];
        const resolvedTotal = Number(res.totalCount || pageItems.length);
        const resolvedNext =
          typeof res.nextOffset === 'number' && res.nextOffset > 0
            ? res.nextOffset
            : pageItems.length;
        const resolvedHasMore =
          pageItems.length > 0 &&
          (typeof res.hasMore === 'boolean' ? res.hasMore : resolvedNext < resolvedTotal);
        nextOffsetRef.current = resolvedNext;
        hasMoreRef.current = resolvedHasMore;
        setItems(pageItems);
        setTotalCount(resolvedTotal);
        setHasMore(resolvedHasMore);
        setCache(q, {
          items: pageItems,
          totalCount: resolvedTotal,
          hasMore: resolvedHasMore,
          nextOffset: resolvedNext,
        });
      } catch (err: any) {
        if (reqSeqRef.current !== seq || epochRef.current !== startEpoch) return;
        setError(err?.message || 'Search failed');
      } finally {
        if (reqSeqRef.current === seq) {
          setIsInitialLoading(false);
        }
      }
    },
    [setCache]
  );

  const loadNextPage = useCallback(async () => {
    if (!enabledRef.current || !hasMoreRef.current || isFetchingMoreRef.current) return;
    isFetchingMoreRef.current = true;
    const myLoadSeq = ++loadMoreSeqRef.current;
    const seq = reqSeqRef.current;
    const startEpoch = epochRef.current;
    const requestedOffset = nextOffsetRef.current;
    setIsLoadingMore(true);
    try {
      const res = await fetcherRef.current({
        query: queryRef.current.trim(),
        offset: requestedOffset,
        limit: pageSizeRef.current,
        callerId: callerIdRef.current,
      });
      if (reqSeqRef.current !== seq || epochRef.current !== startEpoch || res?.superseded) return;
      let mergedTotal = 0;
      let mergedHasMore = false;
      let mergedNextOffset = requestedOffset;
      setItems((prev) => {
        const merged = mergePagedBatch(prev, res, requestedOffset, getRowKeyRef.current);
        mergedTotal = merged.totalCount;
        mergedHasMore = merged.hasMore;
        mergedNextOffset = merged.nextOffset;
        nextOffsetRef.current = mergedNextOffset;
        hasMoreRef.current = mergedHasMore;
        return merged.items;
      });
      // Also update refs synchronously outside React updater in case batching defers updater call
      const returnedCount = Array.isArray(res.items) ? res.items.length : 0;
      const syncNextOffset =
        typeof res.nextOffset === 'number' && res.nextOffset > requestedOffset
          ? res.nextOffset
          : requestedOffset + returnedCount;
      const syncHasMore =
        returnedCount > 0 &&
        (typeof res.hasMore === 'boolean'
          ? res.hasMore
          : syncNextOffset < Number(res.totalCount || 0));
      nextOffsetRef.current = mergedNextOffset > requestedOffset ? mergedNextOffset : syncNextOffset;
      hasMoreRef.current = mergedTotal > 0 ? mergedHasMore : syncHasMore;
      setTotalCount(Math.max(Number(res.totalCount || 0), mergedTotal));
      setHasMore(hasMoreRef.current);
    } catch (err: any) {
      if (reqSeqRef.current !== seq || epochRef.current !== startEpoch) return;
      setError(err?.message || 'Failed to load next page');
    } finally {
      if (loadMoreSeqRef.current === myLoadSeq) {
        isFetchingMoreRef.current = false;
        if (reqSeqRef.current === seq) {
          setIsLoadingMore(false);
        }
      }
    }
  }, []);

  const refresh = useCallback(() => {
    void resetAndFetch(undefined, true);
  }, [resetAndFetch]);

  // Listen to global mutation/company-switch cache invalidation events (zero stale 5s LRU)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onInvalidate = (e: Event) => {
      const targetScope = (e as CustomEvent)?.detail?.scope as SearchCacheScope | undefined;
      if (
        !targetScope ||
        targetScope === 'all' ||
        cacheScopeRef.current === 'all' ||
        targetScope === cacheScopeRef.current
      ) {
        if (enabledRef.current) {
          void resetAndFetch(undefined, true);
        }
      }
    };
    window.addEventListener('bgs:search-cache-invalidate', onInvalidate);
    return () => window.removeEventListener('bgs:search-cache-invalidate', onInvalidate);
  }, [resetAndFetch]);

  // Only trigger resetAndFetch when query, enabled, cacheKeyPrefix, cacheScope, pageSize, or workspaceEpoch truly change!
  useEffect(() => {
    if (!enabled) return;
    const delay = query.trim().length === 0 ? 0 : debounceMs;
    const timer = window.setTimeout(() => {
      void resetAndFetch(query);
    }, delay);
    return () => window.clearTimeout(timer);
  }, [cacheKeyPrefix, cacheScope, debounceMs, enabled, pageSize, query, resetAndFetch, workspaceEpoch]);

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
