import { useCallback, useEffect, useRef } from 'react';
import { useUIStore } from '../store/ui.store';
import { isEditableElement } from '../utils/dom';

export type GestureDirection = 'back' | 'forward';

export interface IndicatorRegistration {
  el: HTMLDivElement | null;
  ringEl: SVGCircleElement | null;
}

export type RegisterIndicatorFn = (
  side: GestureDirection,
  el: HTMLDivElement | null,
  ringEl: SVGCircleElement | null
) => void;

// Configurable gesture & haptic thresholds
const THRESHOLD = 120; // px
const HYSTERESIS_RESET = 0.88;
const WHEEL_IDLE_MS = 350; // Silence cancels & retracts cleanly — NEVER auto-commits on pause
const COOLDOWN_MS = 380; // Swallows decaying OS momentum tail after commit

const MAX_OFFSET_PX = 52;
const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RETRACT_DURATION_MS = 140;
const COMMIT_FADE_MS = 140;
const FLASH_DURATION_MS = 150;

function canAncestorScrollHorizontally(target: EventTarget | null, deltaX: number): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 2) {
      const style = window.getComputedStyle(el);
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        if (deltaX < 0 && el.scrollLeft > 0) return true;
        if (deltaX > 0 && el.scrollLeft + el.clientWidth < el.scrollWidth - 1) return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

/**
 * 1:1 linear travel up to p = 1.0, then subtle rubber-band damping past threshold (up to p = 1.25).
 */
function computeOffsetFromProgress(p: number): number {
  if (p <= 1.0) return p * MAX_OFFSET_PX;
  const excess = p - 1.0;
  return MAX_OFFSET_PX + Math.min(0.25, excess) * 28;
}

function fireSubtleHaptic(): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(8);
    }
  } catch {
    // Safe no-op on platforms without vibration support
  }
}

/**
 * Zero-rerender, 1:1 Brave/Chromium-style Back/Forward overscroll navigation.
 * - Sets data-dragging="true" while dragging so CSS transitions NEVER fight rAF updates.
 * - Strictly release-only commit: executes goBack()/goForward() instantly on pointerup,
 *   WHEEL_IDLE_MS (70ms) timeout, or momentum deceleration tail after arming.
 */
export function useNavigationGestures(): { registerIndicator: RegisterIndicatorFn } {
  const indicatorsRef = useRef<Record<GestureDirection, IndicatorRegistration>>({
    back: { el: null, ringEl: null },
    forward: { el: null, ringEl: null },
  });

  const registerIndicator = useCallback<RegisterIndicatorFn>((side, el, ringEl) => {
    indicatorsRef.current[side] = { el, ringEl };
  }, []);

  useEffect(() => {
    let overscrollX = 0;
    let progress = 0;
    let peakDeltaX = 0;
    let lastAbsDeltaX = 0;
    let consecutiveDecayTicks = 0;
    let hasNativeTouchLifecycle = false;
    let direction: GestureDirection | null = null;
    let isArmed = false;
    let cooldownUntil = 0;
    let idleTimer: number | null = null;
    let finishTimer: number | null = null;
    let rafId: number | null = null;
    let suppressNextContextMenu = false;

    let dragStart: {
      x: number;
      y: number;
      button: number;
      engaged: boolean;
    } | null = null;

    const canNavigateDir = (dir: GestureDirection): boolean => {
      const state = useUIStore.getState();
      return dir === 'back' ? state.routeHistory.length > 1 : state.forwardHistory.length > 0;
    };

    const performNavigation = (dir: GestureDirection): boolean => {
      const state = useUIStore.getState();
      if (dir === 'back' && state.routeHistory.length > 1) {
        state.goBack('dashboard');
        return true;
      }
      if (dir === 'forward' && state.forwardHistory.length > 0) {
        state.goForward();
        return true;
      }
      return false;
    };

    const cancelRaf = () => {
      if (rafId !== null) {
        window.cancelAnimationFrame(rafId);
        rafId = null;
      }
    };

    const clearIdleTimer = () => {
      if (idleTimer !== null) {
        window.clearTimeout(idleTimer);
        idleTimer = null;
      }
    };

    const clearFinishTimer = () => {
      if (finishTimer !== null) {
        window.clearTimeout(finishTimer);
        finishTimer = null;
      }
    };

    const hideIndicatorImmediate = (side: GestureDirection) => {
      const { el, ringEl } = indicatorsRef.current[side];
      if (!el) return;
      el.dataset.dragging = 'false';
      el.dataset.phase = 'idle';
      el.dataset.armed = 'false';
      el.style.opacity = '0';
      el.style.transform =
        side === 'back'
          ? 'translate3d(-100%, -50%, 0) scale(0.78)'
          : 'translate3d(100%, -50%, 0) scale(0.78)';
      if (ringEl) {
        ringEl.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
      }
    };

    const paintFrame = () => {
      rafId = null;
      const activeDir = direction;
      const otherDir: GestureDirection | null =
        activeDir === 'back' ? 'forward' : activeDir === 'forward' ? 'back' : null;

      if (otherDir) {
        hideIndicatorImmediate(otherDir);
      }

      if (!activeDir || !canNavigateDir(activeDir)) {
        if (activeDir) hideIndicatorImmediate(activeDir);
        return;
      }

      const { el, ringEl } = indicatorsRef.current[activeDir];
      if (!el) return;

      const clampedP = Math.min(1.25, Math.max(0, progress));
      const ringP = Math.min(1, clampedP);
      const offsetPx = computeOffsetFromProgress(clampedP);
      const tx = activeDir === 'back' ? offsetPx : -offsetPx;
      // Continuous scale 0.78 -> 1.04 based on exact distance from edge
      const scale = 0.78 + Math.min(1.25, clampedP) * 0.21;
      const opacity = Math.min(1, Math.max(0, clampedP * 1.12));

      el.dataset.dragging = 'true';
      el.dataset.phase = isArmed ? 'armed' : 'pulling';
      el.dataset.armed = isArmed ? 'true' : 'false';
      el.style.opacity = opacity.toFixed(3);
      el.style.transform =
        activeDir === 'back'
          ? `translate3d(calc(-100% + ${tx.toFixed(2)}px), -50%, 0) scale(${scale.toFixed(3)})`
          : `translate3d(calc(100% + ${tx.toFixed(2)}px), -50%, 0) scale(${scale.toFixed(3)})`;

      if (ringEl) {
        const dashOffset = RING_CIRCUMFERENCE * (1 - ringP);
        ringEl.style.strokeDashoffset = dashOffset.toFixed(2);
      }
    };

    const schedulePaint = () => {
      if (rafId === null) {
        rafId = window.requestAnimationFrame(paintFrame);
      }
    };

    const resetState = (retract = false) => {
      clearIdleTimer();
      cancelRaf();
      const prevDir = direction;
      overscrollX = 0;
      progress = 0;
      peakDeltaX = 0;
      lastAbsDeltaX = 0;
      consecutiveDecayTicks = 0;
      direction = null;
      isArmed = false;

      if (!prevDir) return;

      if (retract) {
        const { el, ringEl } = indicatorsRef.current[prevDir];
        if (el) {
          el.dataset.dragging = 'false';
          el.dataset.phase = 'retract';
          el.dataset.armed = 'false';
          el.style.opacity = '0';
          el.style.transform =
            prevDir === 'back'
              ? 'translate3d(-100%, -50%, 0) scale(0.78)'
              : 'translate3d(100%, -50%, 0) scale(0.78)';
          if (ringEl) {
            ringEl.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
          }
          clearFinishTimer();
          finishTimer = window.setTimeout(() => {
            finishTimer = null;
            hideIndicatorImmediate(prevDir);
          }, RETRACT_DURATION_MS + 20);
        }
      } else {
        hideIndicatorImmediate(prevDir);
      }
    };

    const releaseAndCommit = () => {
      clearIdleTimer();
      cancelRaf();
      const dir = direction;
      const committedP = progress;
      const wasArmed = isArmed;

      overscrollX = 0;
      progress = 0;
      peakDeltaX = 0;
      lastAbsDeltaX = 0;
      consecutiveDecayTicks = 0;
      direction = null;
      isArmed = false;

      if (!dir) return;

      const { el, ringEl } = indicatorsRef.current[dir];

      if ((committedP >= 1.0 || wasArmed) && canNavigateDir(dir)) {
        // Trigger navigation synchronously on release/finger-lift
        performNavigation(dir);
        cooldownUntil = Date.now() + COOLDOWN_MS;
        if (el) {
          el.dataset.dragging = 'false';
          el.dataset.phase = 'commit';
          el.dataset.armed = 'true';
          if (ringEl) ringEl.style.strokeDashoffset = '0';
          el.style.opacity = '0';
          el.style.transform =
            dir === 'back'
              ? `translate3d(calc(-100% + ${(MAX_OFFSET_PX * 0.92).toFixed(1)}px), -50%, 0) scale(0.92)`
              : `translate3d(calc(100% - ${(MAX_OFFSET_PX * 0.92).toFixed(1)}px), -50%, 0) scale(0.92)`;
          clearFinishTimer();
          finishTimer = window.setTimeout(() => {
            finishTimer = null;
            hideIndicatorImmediate(dir);
          }, COMMIT_FADE_MS + 20);
        }
      } else if (el) {
        el.dataset.dragging = 'false';
        el.dataset.phase = 'retract';
        el.dataset.armed = 'false';
        el.style.opacity = '0';
        el.style.transform =
          dir === 'back'
            ? 'translate3d(-100%, -50%, 0) scale(0.78)'
            : 'translate3d(100%, -50%, 0) scale(0.78)';
        if (ringEl) ringEl.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
        clearFinishTimer();
        finishTimer = window.setTimeout(() => {
          finishTimer = null;
          hideIndicatorImmediate(dir);
        }, RETRACT_DURATION_MS + 20);
      }
    };

    const flashNavigate = (dir: GestureDirection) => {
      if (!canNavigateDir(dir)) return;
      performNavigation(dir);
      cooldownUntil = Date.now() + COOLDOWN_MS;
      clearFinishTimer();
      clearIdleTimer();
      cancelRaf();

      const { el, ringEl } = indicatorsRef.current[dir];
      if (!el) return;

      el.dataset.dragging = 'true';
      el.dataset.phase = 'flash';
      el.dataset.armed = 'true';
      if (ringEl) ringEl.style.strokeDashoffset = '0';
      el.style.opacity = '0.94';
      el.style.transform =
        dir === 'back'
          ? `translate3d(calc(-100% + ${(MAX_OFFSET_PX * 0.76).toFixed(1)}px), -50%, 0) scale(1)`
          : `translate3d(calc(100% - ${(MAX_OFFSET_PX * 0.76).toFixed(1)}px), -50%, 0) scale(1)`;

      void el.offsetWidth;
      el.dataset.dragging = 'false';
      el.style.opacity = '0';
      el.style.transform =
        dir === 'back'
          ? `translate3d(calc(-100% + ${(MAX_OFFSET_PX * 0.9).toFixed(1)}px), -50%, 0) scale(0.92)`
          : `translate3d(calc(100% - ${(MAX_OFFSET_PX * 0.9).toFixed(1)}px), -50%, 0) scale(0.92)`;

      finishTimer = window.setTimeout(() => {
        finishTimer = null;
        hideIndicatorImmediate(dir);
      }, FLASH_DURATION_MS + 20);
    };

    const applyOverscroll = (dir: GestureDirection, absDist: number) => {
      if (!canNavigateDir(dir)) {
        resetState(false);
        return;
      }
      clearFinishTimer();
      direction = dir;
      overscrollX = dir === 'back' ? absDist : -absDist;
      progress = Math.min(absDist / THRESHOLD, 1.25);

      if (!isArmed && progress >= 1.0) {
        isArmed = true;
        fireSubtleHaptic();
      } else if (isArmed && progress < HYSTERESIS_RESET) {
        isArmed = false;
      }

      schedulePaint();
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (dragStart || direction) {
          dragStart = null;
          resetState(true);
        }
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isEditableElement(e.target)) return;
      if (e.key === 'ArrowLeft' && canNavigateDir('back')) {
        e.preventDefault();
        flashNavigate('back');
      } else if (e.key === 'ArrowRight' && canNavigateDir('forward')) {
        e.preventDefault();
        flashNavigate('forward');
      }
    };

    const onPointerDown = (e: PointerEvent) => {
      if (isEditableElement(e.target)) return;
      if (Date.now() < cooldownUntil) return;
      const inOuterEdge = e.clientX <= 24 || e.clientX >= window.innerWidth - 24;
      const isGestureStart = e.button === 2 || e.altKey || (e.button === 0 && inOuterEdge);
      if (isGestureStart) {
        dragStart = {
          x: e.clientX,
          y: e.clientY,
          button: e.button,
          engaged: false,
        };
      }
    };

    const onPointerMove = (e: PointerEvent) => {
      if (!dragStart) return;
      if (Date.now() < cooldownUntil) {
        dragStart = null;
        return;
      }
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!dragStart.engaged) {
        if (absX < 8) return;
        if (absX <= absY * 1.55) {
          dragStart = null;
          return;
        }
        dragStart.engaged = true;
      }

      if (absX <= absY * 1.25) {
        resetState(true);
        return;
      }

      // STRICT release-only: NEVER navigate inside pointermove
      const dir: GestureDirection = dx > 0 ? 'back' : 'forward';
      applyOverscroll(dir, absX);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        flashNavigate('back');
        return;
      }
      if (e.button === 4) {
        e.preventDefault();
        flashNavigate('forward');
        return;
      }
      if (!dragStart) return;
      const current = dragStart;
      dragStart = null;

      if (!current.engaged) return;
      const dx = e.clientX - current.x;
      if (current.button === 2 && (Math.abs(dx) > 20 || isArmed)) {
        suppressNextContextMenu = true;
      }
      releaseAndCommit();
    };

    const onPointerCancel = () => {
      dragStart = null;
      resetState(true);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (suppressNextContextMenu) {
        suppressNextContextMenu = false;
        e.preventDefault();
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (Date.now() < cooldownUntil) return;
      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      if (absX < 2) return;
      if (absX <= absY * 1.4) return;
      if (canAncestorScrollHorizontally(e.target, e.deltaX)) return;

      const nextOverscroll = overscrollX - e.deltaX;
      if (Math.abs(nextOverscroll) < 10 && !direction) {
        overscrollX = nextOverscroll;
        clearIdleTimer();
        idleTimer = window.setTimeout(() => {
          idleTimer = null;
          overscrollX = 0;
          peakDeltaX = 0;
        }, WHEEL_IDLE_MS);
        return;
      }

      const dir: GestureDirection = nextOverscroll > 0 ? 'back' : 'forward';
      if (!canNavigateDir(dir)) {
        resetState(false);
        return;
      }

      // Track peak velocity & consecutive strictly-decaying ticks for momentum-tail release detection
      if (absX >= peakDeltaX) {
        peakDeltaX = absX;
        consecutiveDecayTicks = 0;
      } else if (absX < lastAbsDeltaX) {
        consecutiveDecayTicks += 1;
      } else {
        consecutiveDecayTicks = 0;
      }
      lastAbsDeltaX = absX;

      applyOverscroll(dir, Math.abs(nextOverscroll));

      // Fallback release detection only when OS does NOT emit native scroll-touch-end:
      // Require armed state + >=2 consecutive strictly decaying ticks dropping sharply below peak
      if (
        !hasNativeTouchLifecycle &&
        isArmed &&
        progress >= 1.0 &&
        consecutiveDecayTicks >= 2 &&
        peakDeltaX >= 12 &&
        absX < peakDeltaX * 0.35 &&
        absX < 10
      ) {
        releaseAndCommit();
        return;
      }

      // When native scroll-touch-end is absent (e.g., Windows Precision Touchpad),
      // silence timeout MUST cancel & smoothly retract — NEVER auto-commit while fingers pause.
      clearIdleTimer();
      if (!hasNativeTouchLifecycle) {
        idleTimer = window.setTimeout(() => {
          idleTimer = null;
          resetState(true);
        }, WHEEL_IDLE_MS);
      }
    };

    const onWindowBlur = () => {
      dragStart = null;
      resetState(false);
    };

    // Wire native Electron/Chromium trackpad gesture lifecycle events
    const unsubBegin = window.api?.onNavGestureBegin?.(() => {
      hasNativeTouchLifecycle = true;
      clearIdleTimer();
    });
    const unsubEnd = window.api?.onNavGestureEnd?.(() => {
      hasNativeTouchLifecycle = true;
      if (direction) {
        releaseAndCommit();
      }
    });
    const unsubSwipe = window.api?.onNavSwipe?.((swipeDir) => {
      if (Date.now() < cooldownUntil) return;
      flashNavigate(swipeDir === 'left' ? 'back' : 'forward');
    });

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('blur', onWindowBlur);

    return () => {
      clearIdleTimer();
      clearFinishTimer();
      cancelRaf();
      unsubBegin?.();
      unsubEnd?.();
      unsubSwipe?.();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  return { registerIndicator };
}
