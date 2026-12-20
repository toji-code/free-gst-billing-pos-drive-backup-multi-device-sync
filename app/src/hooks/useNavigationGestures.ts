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
const THRESHOLD = 140; // px
const HYSTERESIS_RESET = 0.9;
const IDLE_END_MS = 140;
const COOLDOWN_MS = 380;

const MAX_OFFSET_PX = 48;
const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;
const RETRACT_DURATION_MS = 160;
const COMMIT_FADE_MS = 160;
const FLASH_DURATION_MS = 160;

/**
 * Overscroll disambiguation:
 * Returns true if any ancestor between target and body can still scroll horizontally
 * in the direction the user is swiping.
 */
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

function easeOutRubber(rawPx: number): number {
  const normalized = Math.max(0, rawPx) / THRESHOLD;
  const eased = 1 - Math.exp(-normalized * 1.65);
  return Math.min(1, eased) * MAX_OFFSET_PX;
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
 * Zero-rerender Brave/Chromium-style Back/Forward overscroll navigation.
 * Updates registered DOM nodes strictly via requestAnimationFrame + direct style/dataset
 * mutations — zero React state updates during wheel/pointermove.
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
      el.dataset.phase = 'idle';
      el.dataset.armed = 'false';
      el.style.transition = 'none';
      el.style.opacity = '0';
      el.style.transform =
        side === 'back'
          ? 'translate3d(-100%, -50%, 0) scale(0.82)'
          : 'translate3d(100%, -50%, 0) scale(0.82)';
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

      const clampedP = Math.min(1.2, Math.max(0, progress));
      const ringP = Math.min(1, clampedP);
      const offsetPx = easeOutRubber(Math.abs(overscrollX));
      const tx = activeDir === 'back' ? offsetPx : -offsetPx;
      const scale = 0.82 + Math.min(1, clampedP) * 0.18 + Math.max(0, clampedP - 1) * 0.12;
      const opacity = Math.min(0.96, Math.max(0.18, ringP * 1.15));

      el.dataset.phase = isArmed ? 'armed' : 'pulling';
      el.dataset.armed = isArmed ? 'true' : 'false';
      el.style.transition = 'opacity 70ms linear';
      el.style.opacity = opacity.toFixed(3);
      el.style.transform =
        activeDir === 'back'
          ? `translate3d(calc(-100% + ${tx.toFixed(1)}px), -50%, 0) scale(${scale.toFixed(3)})`
          : `translate3d(calc(100% + ${tx.toFixed(1)}px), -50%, 0) scale(${scale.toFixed(3)})`;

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
      direction = null;
      isArmed = false;

      if (!prevDir) return;

      if (retract) {
        const { el, ringEl } = indicatorsRef.current[prevDir];
        if (el) {
          el.dataset.phase = 'retract';
          el.dataset.armed = 'false';
          el.style.transition = `transform ${RETRACT_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${RETRACT_DURATION_MS}ms ease-out`;
          el.style.opacity = '0';
          el.style.transform =
            prevDir === 'back'
              ? 'translate3d(-100%, -50%, 0) scale(0.82)'
              : 'translate3d(100%, -50%, 0) scale(0.82)';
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

    const commitOrRetract = () => {
      clearIdleTimer();
      cancelRaf();
      const dir = direction;
      const committedP = progress;
      const wasArmed = isArmed;

      overscrollX = 0;
      progress = 0;
      direction = null;
      isArmed = false;

      if (!dir) return;

      if ((committedP >= 1 || wasArmed) && canNavigateDir(dir)) {
        performNavigation(dir);
        cooldownUntil = Date.now() + COOLDOWN_MS;
        const { el, ringEl } = indicatorsRef.current[dir];
        if (el) {
          el.dataset.phase = 'commit';
          el.dataset.armed = 'true';
          if (ringEl) ringEl.style.strokeDashoffset = '0';
          el.style.transition = `transform ${COMMIT_FADE_MS}ms ease-out, opacity ${COMMIT_FADE_MS}ms ease-out`;
          el.style.opacity = '0';
          el.style.transform =
            dir === 'back'
              ? `translate3d(calc(-100% + ${(MAX_OFFSET_PX * 0.88).toFixed(1)}px), -50%, 0) scale(0.92)`
              : `translate3d(calc(100% - ${(MAX_OFFSET_PX * 0.88).toFixed(1)}px), -50%, 0) scale(0.92)`;
          clearFinishTimer();
          finishTimer = window.setTimeout(() => {
            finishTimer = null;
            hideIndicatorImmediate(dir);
          }, COMMIT_FADE_MS + 20);
        }
      } else {
        const { el, ringEl } = indicatorsRef.current[dir];
        if (el) {
          el.dataset.phase = 'retract';
          el.dataset.armed = 'false';
          el.style.transition = `transform ${RETRACT_DURATION_MS}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${RETRACT_DURATION_MS}ms ease-out`;
          el.style.opacity = '0';
          el.style.transform =
            dir === 'back'
              ? 'translate3d(-100%, -50%, 0) scale(0.82)'
              : 'translate3d(100%, -50%, 0) scale(0.82)';
          if (ringEl) ringEl.style.strokeDashoffset = String(RING_CIRCUMFERENCE);
          clearFinishTimer();
          finishTimer = window.setTimeout(() => {
            finishTimer = null;
            hideIndicatorImmediate(dir);
          }, RETRACT_DURATION_MS + 20);
        }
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

      el.dataset.phase = 'flash';
      el.dataset.armed = 'true';
      if (ringEl) ringEl.style.strokeDashoffset = '0';
      el.style.transition = 'none';
      el.style.opacity = '0.92';
      el.style.transform =
        dir === 'back'
          ? `translate3d(calc(-100% + ${(MAX_OFFSET_PX * 0.72).toFixed(1)}px), -50%, 0) scale(1)`
          : `translate3d(calc(100% - ${(MAX_OFFSET_PX * 0.72).toFixed(1)}px), -50%, 0) scale(1)`;

      // Force reflow so transition out plays cleanly
      void el.offsetWidth;
      el.style.transition = `opacity ${FLASH_DURATION_MS}ms ease-out, transform ${FLASH_DURATION_MS}ms ease-out`;
      el.style.opacity = '0';
      el.style.transform =
        dir === 'back'
          ? `translate3d(calc(-100% + ${(MAX_OFFSET_PX * 0.85).toFixed(1)}px), -50%, 0) scale(0.92)`
          : `translate3d(calc(100% - ${(MAX_OFFSET_PX * 0.85).toFixed(1)}px), -50%, 0) scale(0.92)`;

      finishTimer = window.setTimeout(() => {
        finishTimer = null;
        hideIndicatorImmediate(dir);
      }, FLASH_DURATION_MS + 24);
    };

    const applyOverscroll = (dir: GestureDirection, absDist: number) => {
      if (!canNavigateDir(dir)) {
        resetState(false);
        return;
      }
      clearFinishTimer();
      direction = dir;
      overscrollX = dir === 'back' ? absDist : -absDist;
      progress = Math.min(absDist / THRESHOLD, 1.2);

      // Hysteresis: arm at >= 1.0, unarm only when dropping below HYSTERESIS_RESET (0.9)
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
        if (absX < 10) return;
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
      commitOrRetract();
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
      if (absX < 3) return;
      if (absX <= absY * 1.45) return;
      if (canAncestorScrollHorizontally(e.target, e.deltaX)) return;

      const nextOverscroll = overscrollX - e.deltaX;
      // Ignore tiny micro-jitter before showing edge chevron
      if (Math.abs(nextOverscroll) < 10 && !direction) {
        overscrollX = nextOverscroll;
        clearIdleTimer();
        idleTimer = window.setTimeout(() => {
          idleTimer = null;
          overscrollX = 0;
        }, IDLE_END_MS);
        return;
      }

      const dir: GestureDirection = nextOverscroll > 0 ? 'back' : 'forward';
      if (!canNavigateDir(dir)) {
        resetState(false);
        return;
      }

      applyOverscroll(dir, Math.abs(nextOverscroll));

      clearIdleTimer();
      idleTimer = window.setTimeout(() => {
        idleTimer = null;
        commitOrRetract();
      }, IDLE_END_MS);
    };

    const onWindowBlur = () => {
      dragStart = null;
      resetState(false);
    };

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
