import { useCallback, useEffect, useRef } from 'react';
import { AppRoute } from '../types/route';
import {
  PendingScrollRestore,
  readDomScrollSnapshot,
  registerViewStateProvider,
  ScrollSnapshot,
  useUIStore,
} from '../store/ui.store';

export interface OverlayViewSnapshot extends ScrollSnapshot {
  route: AppRoute;
}

/**
 * Synchronously reads any pending restore snapshot (or current active history entry)
 * on component mount so state initializers start with the restored subTab/filters on frame 1.
 */
export function getInitialRouteSnapshot(route?: AppRoute): Partial<ScrollSnapshot> | undefined {
  const st = useUIStore.getState();
  const targetRoute = route ?? st.currentRoute;
  if (st.pendingScrollRestore?.route === targetRoute) {
    return st.pendingScrollRestore;
  }
  const top = st.routeHistory[st.routeHistory.length - 1];
  if (top?.route === targetRoute && (top.filters || top.subTab || top.params || top.lastInteractedId)) {
    return top;
  }
  return undefined;
}

/**
 * Captures the exact scroll position, inner panel scrolls, and optional state
 * before opening a full-screen voucher overlay or detail modal.
 */
export function captureOverlaySnapshot(extra?: Partial<ScrollSnapshot>): OverlayViewSnapshot {
  const dom = readDomScrollSnapshot();
  const st = useUIStore.getState();
  return {
    route: st.currentRoute,
    scrollTop: extra?.scrollTop ?? dom.scrollTop,
    innerScrolls: extra?.innerScrolls ?? dom.innerScrolls,
    subTab: extra?.subTab,
    filters: extra?.filters,
    lastInteractedId: extra?.lastInteractedId,
    params: extra?.params,
  };
}

/**
 * Triggers scroll + row highlight restoration immediately after closing or saving
 * an overlay voucher form or detail modal.
 */
export function restoreOverlaySnapshot(
  saved: OverlayViewSnapshot | null | undefined,
  overrideInteractedId?: string | number | null
) {
  const st = useUIStore.getState();
  const targetId =
    overrideInteractedId !== undefined && overrideInteractedId !== null
      ? overrideInteractedId
      : saved?.lastInteractedId;
  st.setPendingScrollRestore({
    route: saved?.route ?? st.currentRoute,
    scrollTop: saved?.scrollTop ?? 0,
    innerScrolls: saved?.innerScrolls,
    subTab: saved?.subTab,
    filters: saved?.filters,
    lastInteractedId: targetId,
    params: saved?.params,
    isOverlayRestore: true,
  });
}

/**
 * Registers the current route view's subTab, filters, and lastInteractedId with the
 * navigation history stack, applies initial & return-time restore snapshots, and
 * provides overlay capture/restore helpers for full-screen forms and modals.
 */
export function useRouteNavigationState<F extends Record<string, unknown>>(options: {
  route?: AppRoute;
  subTab?: string;
  filters?: F;
  lastInteractedId?: string | number | null;
  onRestore?: (snapshot: PendingScrollRestore) => void;
}) {
  const currentRoute = useUIStore((s) => s.currentRoute);
  const pendingScrollRestore = useUIStore((s) => s.pendingScrollRestore);
  const effectiveRoute = options.route ?? currentRoute;

  const latestRef = useRef({
    subTab: options.subTab,
    filters: options.filters,
    lastInteractedId: options.lastInteractedId,
    onRestore: options.onRestore,
  });
  latestRef.current = {
    subTab: options.subTab,
    filters: options.filters,
    lastInteractedId: options.lastInteractedId,
    onRestore: options.onRestore,
  };

  useEffect(() => {
    return registerViewStateProvider(effectiveRoute, () => ({
      subTab: latestRef.current.subTab,
      filters: latestRef.current.filters,
      lastInteractedId:
        latestRef.current.lastInteractedId === null ? undefined : latestRef.current.lastInteractedId,
    }));
  }, [effectiveRoute]);

  const appliedNonceRef = useRef<number | null>(null);
  useEffect(() => {
    if (!pendingScrollRestore || pendingScrollRestore.route !== effectiveRoute) return;
    if (appliedNonceRef.current === pendingScrollRestore.nonce) return;
    appliedNonceRef.current = pendingScrollRestore.nonce;
    latestRef.current.onRestore?.(pendingScrollRestore);
  }, [effectiveRoute, pendingScrollRestore]);

  const overlaySnapshotRef = useRef<OverlayViewSnapshot | null>(null);

  const captureForOverlay = useCallback(
    (interactedId?: string | number | null, overrideFilters?: Record<string, unknown>) => {
      const snap = captureOverlaySnapshot({
        subTab: latestRef.current.subTab,
        filters: overrideFilters ?? latestRef.current.filters,
        lastInteractedId:
          interactedId !== undefined && interactedId !== null
            ? interactedId
            : latestRef.current.lastInteractedId ?? undefined,
      });
      overlaySnapshotRef.current = snap;
      return snap;
    },
    []
  );

  const restoreAfterOverlay = useCallback((overrideInteractedId?: string | number | null) => {
    const snap = overlaySnapshotRef.current;
    overlaySnapshotRef.current = null;
    if (!snap && (overrideInteractedId === undefined || overrideInteractedId === null)) return;
    restoreOverlaySnapshot(snap, overrideInteractedId);
  }, []);

  return {
    captureForOverlay,
    restoreAfterOverlay,
  };
}

/**
 * Automatically captures scroll & inner-panel positions whenever an overlay/modal
 * opens and restores them when all tracked overlays close.
 */
export function useOverlayFocusRestore(
  isAnyOverlayOpen: boolean,
  captureForOverlay: (interactedId?: string | number | null) => void,
  restoreAfterOverlay: (overrideInteractedId?: string | number | null) => void,
  interactedId?: string | number | null
) {
  const wasOpenRef = useRef(false);
  const lastIdRef = useRef<string | number | null | undefined>(interactedId);
  if (interactedId !== undefined && interactedId !== null) {
    lastIdRef.current = interactedId;
  }

  useEffect(() => {
    if (isAnyOverlayOpen && !wasOpenRef.current) {
      wasOpenRef.current = true;
      captureForOverlay(lastIdRef.current);
    } else if (!isAnyOverlayOpen && wasOpenRef.current) {
      wasOpenRef.current = false;
      restoreAfterOverlay(lastIdRef.current);
    }
  }, [isAnyOverlayOpen, captureForOverlay, restoreAfterOverlay]);
}

// LIFO Escape stack so only the top-most open modal/overlay/dropdown closes on Esc,
// without leaking to underlying views or AppShell's double-Esc exit handler.
const escapeDismissStack: Array<{ id: symbol; onClose: () => void }> = [];
let globalEscBound = false;

function handleDocumentEscapeBubble(e: KeyboardEvent) {
  if (e.key !== 'Escape' || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.repeat) return;
  if (e.defaultPrevented) return;
  if (escapeDismissStack.length === 0) return;
  const top = escapeDismissStack[escapeDismissStack.length - 1];
  if (!top) return;
  e.preventDefault();
  e.stopPropagation();
  e.stopImmediatePropagation();
  top.onClose();
}

/**
 * Registers an open modal/overlay/dropdown on a LIFO Escape stack so pressing Escape
 * cleanly dismisses only the top-most open layer and stops propagation to AppShell/routes.
 */
export function useEscapeKeyDismiss(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!isOpen) return;
    if (!globalEscBound) {
      // Attach on document in bubble phase so capture-phase portal dropdowns (e.g. ModernSelect)
      // close first via stopPropagation, while window-level route/AppShell listeners run afterwards.
      document.addEventListener('keydown', handleDocumentEscapeBubble, false);
      globalEscBound = true;
    }
    const id = Symbol('esc-layer');
    escapeDismissStack.push({ id, onClose: () => onCloseRef.current() });
    return () => {
      const idx = escapeDismissStack.findIndex((item) => item.id === id);
      if (idx !== -1) escapeDismissStack.splice(idx, 1);
    };
  }, [isOpen]);
}
