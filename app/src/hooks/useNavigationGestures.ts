import { useEffect, useState } from 'react';
import { useUIStore } from '../store/ui.store';
import { isEditableElement } from '../utils/dom';

export type GestureDirection = 'back' | 'forward';
export type GesturePhase = 'idle' | 'pulling' | 'armed' | 'commit' | 'cancel' | 'flash';

export interface NavigationGestureState {
  direction: GestureDirection | null;
  /** Normalized progress 0..1 (elastic-damped; never reaches 1 when bounded). */
  progress: number;
  /** Inward edge displacement in px (max ~48px valid, ~14px when bounded). */
  offsetPx: number;
  /** True once drag/wheel crosses threshold and history allows navigation. */
  isArmed: boolean;
  /** False when swiping past the start/end of navigation history. */
  canNavigate: boolean;
  phase: GesturePhase;
  /** Incremented each time the gesture crosses into armed state (triggers snap pop). */
  snapNonce: number;
}

const IDLE_STATE: NavigationGestureState = {
  direction: null,
  progress: 0,
  offsetPx: 0,
  isArmed: false,
  canNavigate: true,
  phase: 'idle',
  snapNonce: 0,
};

const DRAG_THRESHOLD_PX = 96;
const WHEEL_THRESHOLD_PX = 108;
const MAX_OFFSET_PX = 48;
const BOUNDED_MAX_OFFSET_PX = 14;
const WHEEL_RELEASE_MS = 160;
const WHEEL_COOLDOWN_MS = 400;
const CANCEL_DURATION_MS = 180;
const COMMIT_DURATION_MS = 180;
const FLASH_DURATION_MS = 180;

function hasHorizontalScrollAncestor(target: EventTarget | null): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el && el !== document.body) {
    if (el.scrollWidth > el.clientWidth + 4) {
      const style = window.getComputedStyle(el);
      if (style.overflowX === 'auto' || style.overflowX === 'scroll') {
        return true;
      }
    }
    el = el.parentElement;
  }
  return false;
}

function easeOutRubber(rawPx: number, thresholdPx: number, maxPx: number): number {
  const abs = Math.max(0, rawPx);
  // Smooth elastic resistance curve that asymptotically approaches maxPx
  const normalized = abs / thresholdPx;
  const eased = 1 - Math.exp(-normalized * 1.65);
  const clamped = Math.min(1, eased);
  return clamped * maxPx;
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
 * Brave-style in-app Back/Forward navigation gestures with subtle visual haptic feedback:
 * - Alt + ArrowLeft / ArrowRight (subtle edge chevron flash)
 * - Mouse side buttons (button 3 Back / button 4 Forward, subtle edge chevron flash)
 * - Trackpad horizontal swipe (wheel deltaX) with live progress & ~160ms idle commit/cancel
 * - Edge-drag (outer 24px left/right edge), right-click drag, or Alt-drag with live progress
 */
export function useNavigationGestures(): NavigationGestureState {
  const [gesture, setGesture] = useState<NavigationGestureState>(IDLE_STATE);

  useEffect(() => {
    let lastNavAt = 0;
    let wheelAccumX = 0;
    let wheelDirection: GestureDirection | null = null;
    let wheelArmed = false;
    let wheelIdleTimer: number | null = null;
    let phaseClearTimer: number | null = null;
    let snapCounter = 0;

    let dragState: {
      x: number;
      y: number;
      button: number;
      engaged: boolean;
      armed: boolean;
      direction: GestureDirection | null;
    } | null = null;
    let suppressNextContextMenu = false;

    const clearPhaseTimer = () => {
      if (phaseClearTimer !== null) {
        window.clearTimeout(phaseClearTimer);
        phaseClearTimer = null;
      }
    };

    const clearWheelTimer = () => {
      if (wheelIdleTimer !== null) {
        window.clearTimeout(wheelIdleTimer);
        wheelIdleTimer = null;
      }
    };

    const scheduleIdleReset = (delayMs: number) => {
      clearPhaseTimer();
      phaseClearTimer = window.setTimeout(() => {
        phaseClearTimer = null;
        setGesture(IDLE_STATE);
      }, delayMs);
    };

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

    const triggerFlash = (dir: GestureDirection) => {
      const allowed = canNavigateDir(dir);
      if (allowed) {
        performNavigation(dir);
        lastNavAt = Date.now();
        clearPhaseTimer();
        setGesture({
          direction: dir,
          progress: 1,
          offsetPx: MAX_OFFSET_PX * 0.72,
          isArmed: true,
          canNavigate: true,
          phase: 'flash',
          snapNonce: ++snapCounter,
        });
        scheduleIdleReset(FLASH_DURATION_MS);
      } else {
        // Subtle bounded nudge at start/end of history
        clearPhaseTimer();
        setGesture({
          direction: dir,
          progress: 0.2,
          offsetPx: BOUNDED_MAX_OFFSET_PX * 0.85,
          isArmed: false,
          canNavigate: false,
          phase: 'cancel',
          snapNonce: snapCounter,
        });
        scheduleIdleReset(CANCEL_DURATION_MS);
      }
    };

    const updatePullState = (
      dir: GestureDirection,
      rawDistance: number,
      thresholdPx: number,
      wasArmed: boolean
    ): boolean => {
      const allowed = canNavigateDir(dir);
      const rawProgress = Math.min(1, Math.max(0, rawDistance / thresholdPx));
      const isArmed = allowed && rawProgress >= 1;
      const offsetPx = allowed
        ? easeOutRubber(rawDistance, thresholdPx, MAX_OFFSET_PX)
        : easeOutRubber(rawDistance, thresholdPx * 1.4, BOUNDED_MAX_OFFSET_PX);

      let nextSnap = snapCounter;
      if (isArmed && !wasArmed) {
        nextSnap = ++snapCounter;
        fireSubtleHaptic();
      }

      clearPhaseTimer();
      setGesture({
        direction: dir,
        progress: allowed ? rawProgress : Math.min(0.28, rawProgress * 0.3),
        offsetPx,
        isArmed,
        canNavigate: allowed,
        phase: isArmed ? 'armed' : 'pulling',
        snapNonce: nextSnap,
      });

      return isArmed;
    };

    const commitOrCancel = (dir: GestureDirection, isArmed: boolean, lastOffsetPx: number) => {
      if (isArmed && canNavigateDir(dir)) {
        performNavigation(dir);
        lastNavAt = Date.now();
        setGesture({
          direction: dir,
          progress: 1,
          offsetPx: lastOffsetPx,
          isArmed: true,
          canNavigate: true,
          phase: 'commit',
          snapNonce: snapCounter,
        });
        scheduleIdleReset(COMMIT_DURATION_MS);
      } else {
        setGesture((prev) => ({
          direction: prev.direction ?? dir,
          progress: 0,
          offsetPx: 0,
          isArmed: false,
          canNavigate: canNavigateDir(dir),
          phase: 'cancel',
          snapNonce: prev.snapNonce,
        }));
        scheduleIdleReset(CANCEL_DURATION_MS);
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isEditableElement(e.target)) return;
      if (e.key === 'ArrowLeft') {
        if (canNavigateDir('back')) {
          e.preventDefault();
          triggerFlash('back');
        }
      } else if (e.key === 'ArrowRight') {
        if (canNavigateDir('forward')) {
          e.preventDefault();
          triggerFlash('forward');
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (isEditableElement(e.target)) return;
      const inOuterEdge = e.clientX <= 24 || e.clientX >= window.innerWidth - 24;
      const isGestureStart = e.button === 2 || e.altKey || (e.button === 0 && inOuterEdge);
      if (isGestureStart) {
        dragState = {
          x: e.clientX,
          y: e.clientY,
          button: e.button,
          engaged: false,
          armed: false,
          direction: null,
        };
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!dragState) return;
      const dx = e.clientX - dragState.x;
      const dy = e.clientY - dragState.y;
      const absX = Math.abs(dx);
      const absY = Math.abs(dy);

      if (!dragState.engaged) {
        if (absX < 10) return;
        // Abort if user is dragging vertically
        if (absX <= absY * 1.6) {
          dragState = null;
          return;
        }
        dragState.engaged = true;
      }

      if (absX <= absY * 1.25 && absX > 16) {
        dragState.armed = false;
        setGesture((prev) =>
          prev.phase === 'pulling' || prev.phase === 'armed'
            ? { ...prev, progress: 0, offsetPx: 0, isArmed: false, phase: 'cancel' }
            : prev
        );
        return;
      }

      const dir: GestureDirection = dx > 0 ? 'back' : 'forward';
      dragState.direction = dir;
      dragState.armed = updatePullState(dir, absX, DRAG_THRESHOLD_PX, dragState.armed);
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        triggerFlash('back');
        return;
      }
      if (e.button === 4) {
        e.preventDefault();
        triggerFlash('forward');
        return;
      }
      if (!dragState) return;
      const current = dragState;
      dragState = null;

      if (!current.engaged || !current.direction) return;
      const dx = e.clientX - current.x;
      const dy = e.clientY - current.y;
      const validAxis = Math.abs(dx) > Math.abs(dy) * 1.5;

      if (current.button === 2 && (Math.abs(dx) > 24 || current.armed)) {
        suppressNextContextMenu = true;
      }

      const lastOffset = canNavigateDir(current.direction)
        ? easeOutRubber(Math.abs(dx), DRAG_THRESHOLD_PX, MAX_OFFSET_PX)
        : BOUNDED_MAX_OFFSET_PX;

      commitOrCancel(current.direction, current.armed && validAxis, lastOffset);
    };

    const onContextMenu = (e: MouseEvent) => {
      if (suppressNextContextMenu) {
        suppressNextContextMenu = false;
        e.preventDefault();
      }
    };

    const onWheel = (e: WheelEvent) => {
      const now = Date.now();
      if (now - lastNavAt < WHEEL_COOLDOWN_MS) return;

      const absX = Math.abs(e.deltaX);
      const absY = Math.abs(e.deltaY);
      if (absX < 4) return;
      if (absX <= absY * 1.45) return;
      if (hasHorizontalScrollAncestor(e.target)) return;

      wheelAccumX += e.deltaX;
      // Ignore tiny micro-jitter before showing edge chevron
      if (Math.abs(wheelAccumX) < 12) return;

      const dir: GestureDirection = wheelAccumX < 0 ? 'back' : 'forward';
      wheelDirection = dir;
      wheelArmed = updatePullState(dir, Math.abs(wheelAccumX), WHEEL_THRESHOLD_PX, wheelArmed);

      clearWheelTimer();
      wheelIdleTimer = window.setTimeout(() => {
        wheelIdleTimer = null;
        const committedDir = wheelDirection;
        const wasArmed = wheelArmed;
        const dist = Math.abs(wheelAccumX);
        wheelAccumX = 0;
        wheelDirection = null;
        wheelArmed = false;

        if (!committedDir) return;
        const lastOffset = canNavigateDir(committedDir)
          ? easeOutRubber(dist, WHEEL_THRESHOLD_PX, MAX_OFFSET_PX)
          : BOUNDED_MAX_OFFSET_PX;
        commitOrCancel(committedDir, wasArmed, lastOffset);
      }, WHEEL_RELEASE_MS);
    };

    const onWindowBlur = () => {
      dragState = null;
      wheelAccumX = 0;
      wheelDirection = null;
      wheelArmed = false;
      clearWheelTimer();
      clearPhaseTimer();
      setGesture(IDLE_STATE);
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('wheel', onWheel, { passive: true });
    window.addEventListener('blur', onWindowBlur);

    return () => {
      clearWheelTimer();
      clearPhaseTimer();
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('wheel', onWheel);
      window.removeEventListener('blur', onWindowBlur);
    };
  }, []);

  return gesture;
}
