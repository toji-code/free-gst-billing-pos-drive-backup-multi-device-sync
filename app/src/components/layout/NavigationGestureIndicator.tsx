import React, { useEffect, useRef } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { RegisterIndicatorFn } from '../../hooks/useNavigationGestures';

const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface NavigationGestureIndicatorProps {
  registerIndicator: RegisterIndicatorFn;
}

/**
 * Static, zero-rerender Brave/Chromium-style edge chevron shells.
 * Driven strictly by direct DOM ref updates inside requestAnimationFrame.
 * [data-dragging="true"] disables CSS transitions for 1:1 finger/mouse tracking.
 */
export const NavigationGestureIndicator: React.FC<NavigationGestureIndicatorProps> = React.memo(
  ({ registerIndicator }) => {
    const backElRef = useRef<HTMLDivElement | null>(null);
    const backRingRef = useRef<SVGCircleElement | null>(null);
    const forwardElRef = useRef<HTMLDivElement | null>(null);
    const forwardRingRef = useRef<SVGCircleElement | null>(null);

    useEffect(() => {
      registerIndicator('back', backElRef.current, backRingRef.current);
      registerIndicator('forward', forwardElRef.current, forwardRingRef.current);
      return () => {
        registerIndicator('back', null, null);
        registerIndicator('forward', null, null);
      };
    }, [registerIndicator]);

    return (
      <>
        {/* Left Edge (Back) */}
        <div
          ref={backElRef}
          aria-hidden="true"
          data-dragging="false"
          data-phase="idle"
          data-armed="false"
          className="nav-gesture-shell fixed top-1/2 left-0 z-[120] pointer-events-none select-none"
          style={{
            transform: 'translate3d(-100%, -50%, 0) scale(0.78)',
            opacity: 0,
            willChange: 'transform, opacity',
          }}
        >
          <div className="nav-gesture-disc relative w-[38px] h-[38px] rounded-full flex items-center justify-center backdrop-blur-md border">
            <svg
              width="38"
              height="38"
              viewBox="0 0 38 38"
              className="absolute inset-0 -rotate-90 pointer-events-none"
            >
              <circle
                cx="19"
                cy="19"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                className="stroke-slate-300/35 dark:stroke-slate-600/35"
              />
              <circle
                ref={backRingRef}
                cx="19"
                cy="19"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE}
                className="nav-gesture-ring"
              />
            </svg>
            <ChevronLeft className="nav-gesture-icon w-4 h-4 relative z-10 -ml-px" strokeWidth={2.25} />
          </div>
        </div>

        {/* Right Edge (Forward) */}
        <div
          ref={forwardElRef}
          aria-hidden="true"
          data-dragging="false"
          data-phase="idle"
          data-armed="false"
          className="nav-gesture-shell fixed top-1/2 right-0 z-[120] pointer-events-none select-none"
          style={{
            transform: 'translate3d(100%, -50%, 0) scale(0.78)',
            opacity: 0,
            willChange: 'transform, opacity',
          }}
        >
          <div className="nav-gesture-disc relative w-[38px] h-[38px] rounded-full flex items-center justify-center backdrop-blur-md border">
            <svg
              width="38"
              height="38"
              viewBox="0 0 38 38"
              className="absolute inset-0 -rotate-90 pointer-events-none"
            >
              <circle
                cx="19"
                cy="19"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                className="stroke-slate-300/35 dark:stroke-slate-600/35"
              />
              <circle
                ref={forwardRingRef}
                cx="19"
                cy="19"
                r={RING_RADIUS}
                fill="none"
                strokeWidth="2"
                strokeLinecap="round"
                strokeDasharray={RING_CIRCUMFERENCE}
                strokeDashoffset={RING_CIRCUMFERENCE}
                className="nav-gesture-ring"
              />
            </svg>
            <ChevronRight className="nav-gesture-icon w-4 h-4 relative z-10 -mr-px" strokeWidth={2.25} />
          </div>
        </div>
      </>
    );
  }
);

NavigationGestureIndicator.displayName = 'NavigationGestureIndicator';
