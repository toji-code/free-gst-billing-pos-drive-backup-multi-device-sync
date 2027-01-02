import React, { useCallback, useEffect, useRef, useState } from 'react';

interface UseKeyboardListNavOptions<T> {
  items: T[];
  onSelect: (item: T, index: number) => void;
  onEscape?: () => void;
  initialIndex?: number;
  loop?: boolean;
  isOpen?: boolean;
}

/**
 * Shared keyboard ArrowUp / ArrowDown / Enter / Escape navigation hook
 * for searchable lists, dropdowns, and transaction tables.
 */
export function useKeyboardListNav<T>({
  items,
  onSelect,
  onEscape,
  initialIndex = -1,
  loop = false,
  isOpen = true,
}: UseKeyboardListNavOptions<T>) {
  const [highlightedIndex, setHighlightedIndex] = useState<number>(initialIndex);
  const rowRefs = useRef<(HTMLElement | null)[]>([]);

  useEffect(() => {
    if (!isOpen) {
      setHighlightedIndex(initialIndex);
      return;
    }
    if (items.length === 0) {
      setHighlightedIndex(-1);
    } else if (highlightedIndex >= items.length) {
      setHighlightedIndex(initialIndex >= 0 ? 0 : items.length - 1);
    }
  }, [items.length, isOpen, initialIndex, highlightedIndex]);

  useEffect(() => {
    if (isOpen && highlightedIndex >= 0) {
      rowRefs.current[highlightedIndex]?.scrollIntoView({ block: 'nearest' });
    }
  }, [highlightedIndex, isOpen]);

  const setRowRef = useCallback(
    (index: number) => (el: HTMLElement | null) => {
      rowRefs.current[index] = el;
    },
    []
  );

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent) => {
      if (e.key === 'ArrowDown') {
        if (items.length === 0) return;
        e.preventDefault();
        setHighlightedIndex((prev) => {
          if (prev < 0) return 0;
          if (prev + 1 >= items.length) return loop ? 0 : prev;
          return prev + 1;
        });
      } else if (e.key === 'ArrowUp') {
        if (items.length === 0) return;
        e.preventDefault();
        setHighlightedIndex((prev) => {
          if (prev < 0) return items.length - 1;
          if (prev - 1 < 0) return loop ? items.length - 1 : 0;
          return prev - 1;
        });
      } else if (e.key === 'PageDown') {
        if (items.length === 0) return;
        e.preventDefault();
        setHighlightedIndex((prev) => Math.min(items.length - 1, Math.max(0, prev) + 10));
      } else if (e.key === 'PageUp') {
        if (items.length === 0) return;
        e.preventDefault();
        setHighlightedIndex((prev) => Math.max(0, (prev < 0 ? 0 : prev) - 10));
      } else if (e.key === 'Home') {
        if (items.length === 0) return;
        e.preventDefault();
        setHighlightedIndex(0);
      } else if (e.key === 'End') {
        if (items.length === 0) return;
        e.preventDefault();
        setHighlightedIndex(items.length - 1);
      } else if (e.key === 'Enter') {
        if (highlightedIndex >= 0 && items[highlightedIndex]) {
          e.preventDefault();
          onSelect(items[highlightedIndex], highlightedIndex);
        }
      } else if (e.key === 'Escape') {
        if (onEscape) {
          e.stopPropagation();
          onEscape();
        }
        setHighlightedIndex(initialIndex);
      }
    },
    [items, highlightedIndex, loop, onSelect, onEscape, initialIndex]
  );

  return {
    highlightedIndex,
    setHighlightedIndex,
    setRowRef,
    handleKeyDown,
  };
}
