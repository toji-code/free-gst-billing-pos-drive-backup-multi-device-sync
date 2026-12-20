import { useEffect, useState } from 'react';
import { useUIStore } from '../store/ui.store';
import { isEditableElement } from '../utils/dom';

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

/**
 * Brave-style in-app Back/Forward navigation gestures:
 * - Alt + ArrowLeft / ArrowRight
 * - Mouse side buttons (button 3 Back / button 4 Forward)
 * - Trackpad horizontal swipe (wheel deltaX) with 400ms cooldown
 * - Edge-drag (outer 24px left/right edge), right-click drag, or Alt-drag
 */
export function useNavigationGestures(): {
  gestureIndicator: 'back' | 'forward' | null;
} {
  const [gestureIndicator, setGestureIndicator] = useState<'back' | 'forward' | null>(null);

  useEffect(() => {
    let lastWheelNavAt = 0;
    let dragStart: { x: number; y: number; active: boolean } | null = null;
    let suppressNextContextMenu = false;

    const triggerBack = () => {
      const state = useUIStore.getState();
      if (state.routeHistory.length > 1) {
        state.goBack('dashboard');
      }
    };

    const triggerForward = () => {
      const state = useUIStore.getState();
      if (state.forwardHistory.length > 0) {
        state.goForward();
      }
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (isEditableElement(e.target)) return;
      if (e.key === 'ArrowLeft') {
        const state = useUIStore.getState();
        if (state.routeHistory.length > 1) {
          e.preventDefault();
          triggerBack();
        }
      } else if (e.key === 'ArrowRight') {
        const state = useUIStore.getState();
        if (state.forwardHistory.length > 0) {
          e.preventDefault();
          triggerForward();
        }
      }
    };

    const onMouseUp = (e: MouseEvent) => {
      if (e.button === 3) {
        e.preventDefault();
        triggerBack();
        return;
      }
      if (e.button === 4) {
        e.preventDefault();
        triggerForward();
        return;
      }
      if (dragStart && dragStart.active) {
        const dx = e.clientX - dragStart.x;
        const dy = e.clientY - dragStart.y;
        dragStart = null;
        setGestureIndicator(null);
        if (Math.abs(dx) > 90 && Math.abs(dx) > Math.abs(dy) * 2) {
          if (e.button === 2) suppressNextContextMenu = true;
          if (dx > 0) triggerBack();
          else triggerForward();
        }
      }
    };

    const onMouseDown = (e: MouseEvent) => {
      if (isEditableElement(e.target)) return;
      const inOuterEdge = e.clientX <= 24 || e.clientX >= window.innerWidth - 24;
      const isGestureStart = e.button === 2 || e.altKey || (e.button === 0 && inOuterEdge);
      if (isGestureStart) {
        dragStart = { x: e.clientX, y: e.clientY, active: true };
      }
    };

    const onMouseMove = (e: MouseEvent) => {
      if (!dragStart || !dragStart.active) return;
      const dx = e.clientX - dragStart.x;
      const dy = e.clientY - dragStart.y;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy) * 2) {
        const state = useUIStore.getState();
        if (dx > 0 && state.routeHistory.length > 1) {
          setGestureIndicator('back');
        } else if (dx < 0 && state.forwardHistory.length > 0) {
          setGestureIndicator('forward');
        } else {
          setGestureIndicator(null);
        }
      } else {
        setGestureIndicator(null);
      }
    };

    const onContextMenu = (e: MouseEvent) => {
      if (suppressNextContextMenu) {
        suppressNextContextMenu = false;
        e.preventDefault();
      }
    };

    const onWheel = (e: WheelEvent) => {
      const now = Date.now();
      if (now - lastWheelNavAt < 400) return;
      if (Math.abs(e.deltaX) <= 45) return;
      if (Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.5) return;
      if (hasHorizontalScrollAncestor(e.target)) return;

      lastWheelNavAt = now;
      if (e.deltaX < 0) triggerBack();
      else triggerForward();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('mousedown', onMouseDown);
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    window.addEventListener('contextmenu', onContextMenu);
    window.addEventListener('wheel', onWheel, { passive: true });

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('mousedown', onMouseDown);
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      window.removeEventListener('contextmenu', onContextMenu);
      window.removeEventListener('wheel', onWheel);
    };
  }, []);

  return { gestureIndicator };
}
