import { useCallback, useEffect, useMemo, useRef, useState } from 'react';

export interface UseVirtualInfiniteListOptions<T> {
  items: T[];
  rowHeight: number;
  containerRef: React.RefObject<HTMLElement | null>;
  overscan?: number;
  hasMore?: boolean;
  isLoadingMore?: boolean;
  prefetchThresholdRows?: number;
  prefetchThresholdPx?: number;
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
  scrollToIndex: (index: number, align?: 'nearest' | 'start' | 'center') => void;
  resetScroll: () => void;
}

/**
 * Zero-dependency DOM virtualizer + proactive look-ahead infinite loader.
 * Keeps strictly ~20-35 DOM nodes mounted regardless of total list size (50 to 100,000+ rows).
 * Uses GPU `translateY(offsetY)` + rAF-throttled passive scroll + single in-flight mutex.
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
  onLoadMore,
  activeIndex = -1,
  resetKey,
}: UseVirtualInfiniteListOptions<T>): VirtualInfiniteListResult<T> {
  const [scrollTop, setScrollTop] = useState(0);
  const [containerHeight, setContainerHeight] = useState(420);
  const rafRef = useRef<number | null>(null);
  const inFlightRef = useRef(false);

  // Sync inFlightRef when caller finishes loading
  useEffect(() => {
    if (!isLoadingMore) {
      inFlightRef.current = false;
    }
  }, [isLoadingMore]);

  // Measure container dynamically & attach passive rAF-throttled scroll listener directly
  // so VirtualTableBody and any ref-based consumer virtualize automatically without boilerplate.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      if (el.clientHeight > 0) {
        setContainerHeight(el.clientHeight);
      }
      setScrollTop(el.scrollTop);
    };
    const handleNativeScroll = () => {
      if (rafRef.current !== null) return;
      rafRef.current = window.requestAnimationFrame(() => {
        rafRef.current = null;
        if (containerRef.current) {
          setScrollTop(containerRef.current.scrollTop);
        }
      });
    };
    measure();
    el.addEventListener('scroll', handleNativeScroll, { passive: true });
    let ro: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      ro = new ResizeObserver(measure);
      ro.observe(el);
    } else {
      window.addEventListener('resize', measure);
    }
    return () => {
      el.removeEventListener('scroll', handleNativeScroll);
      if (ro) ro.disconnect();
      else window.removeEventListener('resize', measure);
    };
  }, [containerRef]);

  const onScroll = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      const el = containerRef.current;
      if (!el) return;
      setScrollTop(el.scrollTop);
    });
  }, [containerRef]);

  useEffect(() => {
    return () => {
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
      }
    };
  }, []);

  const totalCount = items.length;
  const safeRowHeight = Math.max(24, rowHeight);
  const totalHeight = totalCount * safeRowHeight;

  // Reset scrollTop to 0 when resetKey (query/filter/epoch) changes
  const prevResetKeyRef = useRef(resetKey);
  useEffect(() => {
    if (resetKey !== undefined && resetKey !== prevResetKeyRef.current) {
      prevResetKeyRef.current = resetKey;
      const el = containerRef.current;
      if (el) el.scrollTop = 0;
      setScrollTop(0);
    }
  }, [containerRef, resetKey]);

  // Clamp scrollTop when list shrinks below current scroll offset (prevents blank viewport)
  useEffect(() => {
    const maxScroll = Math.max(0, totalHeight - containerHeight);
    if (scrollTop > maxScroll) {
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

  // Proactive look-ahead prefetch (~25 rows / 600px before end, or keyboard highlight near end)
  useEffect(() => {
    if (!hasMore || !onLoadMore || isLoadingMore || inFlightRef.current || totalCount === 0) return;
    const rowsRemaining = totalCount - endIndex;
    const pxRemaining = Math.max(0, totalHeight - (scrollTop + containerHeight));
    const nearByKeyboard = activeIndex >= 0 && activeIndex >= totalCount - Math.min(20, prefetchThresholdRows);
    if (rowsRemaining <= prefetchThresholdRows || pxRemaining <= prefetchThresholdPx || nearByKeyboard) {
      inFlightRef.current = true;
      void Promise.resolve(onLoadMore()).finally(() => {
        inFlightRef.current = false;
      });
    }
  }, [
    activeIndex,
    containerHeight,
    endIndex,
    hasMore,
    isLoadingMore,
    onLoadMore,
    prefetchThresholdPx,
    prefetchThresholdRows,
    scrollTop,
    totalCount,
    totalHeight,
  ]);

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
    onScroll,
    scrollToIndex,
    resetScroll,
  };
}
