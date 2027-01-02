import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface PrefetchCheckInput {
  itemCount: number;
  endIndex: number;
  scrollTop: number;
  clientHeight: number;
  scrollHeight: number;
  hasMore: boolean;
  isLoadingMore: boolean;
  inFlight: boolean;
  prefetchThresholdRows: number;
  prefetchThresholdPx: number;
  activeIndex?: number;
}

/**
 * Pure look-ahead prefetch predicate so scrolling past row ~55 of 80, being within
 * 600px of the bottom, having a short viewport, or navigating via Down arrow all trigger Page 2+.
 */
export function shouldTriggerPrefetch({
  itemCount,
  endIndex,
  scrollTop,
  clientHeight,
  scrollHeight,
  hasMore,
  isLoadingMore,
  inFlight,
  prefetchThresholdRows,
  prefetchThresholdPx,
  activeIndex = -1,
}: PrefetchCheckInput): boolean {
  if (!hasMore || isLoadingMore || inFlight || itemCount === 0) return false;
  const rowsRemaining = itemCount - endIndex;
  const pxRemaining = Math.max(0, scrollHeight - (scrollTop + clientHeight));
  const viewportUnderfilled = clientHeight > 0 && scrollHeight <= clientHeight + 250;
  const nearByKeyboard =
    activeIndex >= 0 && activeIndex >= itemCount - Math.min(20, prefetchThresholdRows);
  return (
    rowsRemaining <= prefetchThresholdRows ||
    pxRemaining <= prefetchThresholdPx ||
    viewportUnderfilled ||
    nearByKeyboard
  );
}

export interface UseVirtualInfiniteListOptions<T> {
  items: T[];
  rowHeight: number;
  containerRef: React.RefObject<HTMLElement | null>;
  overscan?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  prefetchThresholdRows?: number;
  prefetchThresholdPx?: number;
  fallbackHeight?: number;
  onLoadMore?: () => void | Promise<void>;
  activeIndex?: number;
  resetKey?: string | number;
}

export interface VirtualInfiniteListResult<T> {
  startIndex: number;
  endIndex: number;
  visibleItems: Array<{ item: T; index: number }>;
  totalHeight: number;
  offsetY: number;
  onScroll: () => void;
  handleScroll: () => void;
  scrollToIndex: (index: number, align?: 'nearest' | 'start' | 'center') => void;
  resetScroll: () => void;
}

/**
 * Zero-dependency DOM virtualizer + proactive look-ahead infinite loader.
 * - Handles late-mounting containers (portals, loading skeletons, conditional tables)
 *   by tracking the live DOM element identity and attaching passive scroll + ResizeObserver immediately.
 * - Uses `latestRef` so scroll/observer callbacks NEVER capture stale closures.
 * - Releases `inFlightRef` cleanly via `.finally()`, item-count growth, or resetKey change.
 */
export function useVirtualInfiniteList<T>({
  items,
  rowHeight,
  containerRef,
  overscan = 10,
  hasMore = false,
  isLoadingMore = false,
  prefetchThresholdRows = 25,
  prefetchThresholdPx = 600,
  fallbackHeight = 420,
  onLoadMore,
  activeIndex = -1,
  resetKey,
}: UseVirtualInfiniteListOptions<T>): VirtualInfiniteListResult<T> {
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(fallbackHeight);
  const [boundEl, setBoundEl] = useState<HTMLElement | null>(null);
  const rafRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);
  const prevItemCountRef = useRef(items.length);

  const safeRowHeight = Math.max(24, rowHeight);
  const totalCount = items.length;
  const totalHeight = totalCount * safeRowHeight;

  const latestRef = useRef({
    itemCount: totalCount,
    hasMore,
    isLoadingMore,
    onLoadMore,
    prefetchThresholdRows,
    prefetchThresholdPx,
    activeIndex,
    safeRowHeight,
    overscan,
    totalHeight,
    fallbackHeight,
  });
  latestRef.current = {
    itemCount: totalCount,
    hasMore,
    isLoadingMore,
    onLoadMore,
    prefetchThresholdRows,
    prefetchThresholdPx,
    activeIndex,
    safeRowHeight,
    overscan,
    totalHeight,
    fallbackHeight,
  };

  // Detect late-mounted / swapped DOM elements (e.g., portals, conditional loading states)
  useEffect(() => {
    const current = containerRef.current;
    if (current !== boundEl) {
      setBoundEl(current);
    }
  });

  // Reset inFlightRef whenever caller finishes loading or item count grows
  useEffect(() => {
    if (!isLoadingMore) {
      inFlightRef.current = false;
    }
    if (totalCount !== prevItemCountRef.current) {
      if (totalCount > prevItemCountRef.current) {
        inFlightRef.current = false;
      }
      prevItemCountRef.current = totalCount;
    }
  }, [isLoadingMore, totalCount]);

  const maybePrefetch = useCallback((el: HTMLElement | null, st: number, ch: number) => {
    const snap = latestRef.current;
    if (!snap.onLoadMore) return;
    const rawStart = Math.floor(st / snap.safeRowHeight);
    const visCount = Math.ceil(ch / snap.safeRowHeight);
    const endIdx = Math.min(snap.itemCount, rawStart + visCount + snap.overscan);
    const effectiveScrollHeight = el ? Math.max(el.scrollHeight, snap.totalHeight) : snap.totalHeight;
    if (
      shouldTriggerPrefetch({
        itemCount: snap.itemCount,
        endIndex: endIdx,
        scrollTop: st,
        clientHeight: ch,
        scrollHeight: effectiveScrollHeight,
        hasMore: snap.hasMore,
        isLoadingMore: snap.isLoadingMore,
        inFlight: inFlightRef.current,
        prefetchThresholdRows: snap.prefetchThresholdRows,
        prefetchThresholdPx: snap.prefetchThresholdPx,
        activeIndex: snap.activeIndex,
      })
    ) {
      inFlightRef.current = true;
      void Promise.resolve(snap.onLoadMore()).finally(() => {
        inFlightRef.current = false;
      });
    }
  }, []);

  // Attach passive rAF-throttled scroll listener + ResizeObserver to the ACTUAL mounted DOM element
  useEffect(() => {
    const el = boundEl;
    if (!el) return;

    const measureAndCheck = () => {
      const ch = el.clientHeight > 0 ? el.clientHeight : latestRef.current.fallbackHeight;
      const st = el.scrollTop;
      setContainerHeight((prev) => (prev === ch ? prev : ch));
      setScrollTop((prev) => (prev === st ? prev : st));
      maybePrefetch(el, st, ch);
    };

    const handleNativeScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (!el.isConnected) return;
        const ch = el.clientHeight > 0 ? el.clientHeight : latestRef.current.fallbackHeight;
        const st = el.scrollTop;
        setContainerHeight((prev) => (prev === ch ? prev : ch));
        setScrollTop((prev) => (prev === st ? prev : st));
        maybePrefetch(el, st, ch);
      });
    };

    measureAndCheck();
    el.addEventListener('scroll', handleNativeScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measureAndCheck);
      ro.observe(el);
    } else {
      window.addEventListener('resize', measureAndCheck);
    }
    return () => {
      el.removeEventListener('scroll', handleNativeScroll);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', measureAndCheck);
    };
  }, [boundEl, maybePrefetch]);

  const handleScroll = useCallback(() => {
    const el = containerRef.current;
    if (!el) return;
    if (el !== boundEl) setBoundEl(el);
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const target = containerRef.current;
      if (!target) return;
      const ch = target.clientHeight > 0 ? target.clientHeight : latestRef.current.fallbackHeight;
      const st = target.scrollTop;
      setContainerHeight((prev) => (prev === ch ? prev : ch));
      setScrollTop((prev) => (prev === st ? prev : st));
      maybePrefetch(target, st, ch);
    });
  }, [boundEl, containerRef, maybePrefetch]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  // Reset scrollTop & mutex when resetKey (query/filter/epoch) changes
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (resetKey !== undefined && resetKey !== prevResetKeyRef.current) {
      prevResetKeyRef.current = resetKey;
      inFlightRef.current = false;
      const el = containerRef.current;
      if (el) el.scrollTop = 0;
      setScrollTop(0);
    }
  }, [containerRef, resetKey]);

  // Clamp scrollTop cleanly to maxScroll (NEVER reset to 0!) with 1px DPI subpixel tolerance
  useEffect(() => {
    const maxScroll = Math.max(0, totalHeight - containerHeight);
    if (scrollTop > maxScroll + 1) {
      const el = containerRef.current;
      if (el) el.scrollTop = maxScroll;
      setScrollTop(maxScroll);
    }
  }, [containerHeight, containerRef, scrollTop, totalHeight]);

  const { startIndex, endIndex, offsetY } = useMemo(() => {
    if (totalCount === 0) {
      return { startIndex: 0, endIndex: 0, offsetY: 0 };
    }
    const rawStart = Math.floor(scrollTop / safeRowHeight);
    const visibleCount = Math.ceil(containerHeight / safeRowHeight);
    const start = Math.max(0, rawStart - overscan);
    const end = Math.min(totalCount, rawStart + visibleCount + overscan);
    return {
      startIndex: start,
      endIndex: end,
      offsetY: start * safeRowHeight,
    };
  }, [containerHeight, overscan, safeRowHeight, scrollTop, totalCount]);

  const visibleItems = useMemo(() => {
    const out: Array<{ item: T; index: number }> = [];
    for (let i = startIndex; i < endIndex; i++) {
      out.push({ item: items[i], index: i });
    }
    return out;
  }, [endIndex, items, startIndex]);

  // Post-render continuation check: strictly no-op when hasMore is false or no onLoadMore provided
  useEffect(() => {
    if (!hasMore || !onLoadMore || isLoadingMore || totalCount === 0) return;
    const el = containerRef.current;
    const ch = el && el.clientHeight > 0 ? el.clientHeight : containerHeight;
    const st = el ? el.scrollTop : scrollTop;
    maybePrefetch(el, st, ch);
  }, [activeIndex, boundEl, containerHeight, containerRef, endIndex, hasMore, isLoadingMore, maybePrefetch, onLoadMore, scrollTop, totalCount]);

  const scrollToIndex = useCallback(
    (index: number, align: 'nearest' | 'start' | 'center' = 'nearest') => {
      const el = containerRef.current;
      if (!el || index < 0 || index >= totalCount) return;
      const itemTop = index * safeRowHeight;
      const itemBottom = itemTop + safeRowHeight;
      const viewTop = el.scrollTop;
      const viewBottom = viewTop + el.clientHeight;

      if (align === 'start') {
        el.scrollTop = itemTop;
        setScrollTop(itemTop);
      } else if (align === 'center') {
        const nextTop = Math.max(0, itemTop - el.clientHeight / 2 + safeRowHeight / 2);
        el.scrollTop = nextTop;
        setScrollTop(nextTop);
      } else {
        if (itemTop < viewTop) {
          el.scrollTop = itemTop;
          setScrollTop(itemTop);
        } else if (itemBottom > viewBottom) {
          const nextTop = Math.max(0, itemBottom - el.clientHeight);
          el.scrollTop = nextTop;
          setScrollTop(nextTop);
        }
      }
    },
    [containerRef, safeRowHeight, totalCount]
  );

  const resetScroll = useCallback(() => {
    inFlightRef.current = false;
    const el = containerRef.current;
    if (el) el.scrollTop = 0;
    setScrollTop(0);
  }, [containerRef]);

  return {
    startIndex,
    endIndex,
    visibleItems,
    totalHeight,
    offsetY,
    onScroll: handleScroll,
    handleScroll,
    scrollToIndex,
    resetScroll,
  };
}
