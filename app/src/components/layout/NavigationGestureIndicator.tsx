import React from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import { NavigationGestureState } from '../../hooks/useNavigationGestures';

const RING_RADIUS = 17;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

interface NavigationGestureIndicatorProps {
  gesture: NavigationGestureState;
}

/**
 * Minimal Brave-style frosted circular edge chevron with a thin 2px SVG progress ring
 * and crisp snap/commit visual haptic feedback.
 */
export const NavigationGestureIndicator: React.FC<NavigationGestureIndicatorProps> = ({ gesture }) => {
  const { direction, progress, offsetPx, isArmed, canNavigate, phase, snapNonce } = gesture;

  if (!direction || phase === 'idle') return null;

  const isBack = direction === 'back';
  const clampedProgress = canNavigate ? Math.min(1, Math.max(0, progress)) : 0;
  const dashOffset = RING_CIRCUMFERENCE * (1 - clampedProgress);

  const isActiveAccent = canNavigate && (isArmed || phase === 'commit' || phase === 'flash');
  const isPullingOrArmed = phase === 'pulling' || phase === 'armed';

  // Translate inward from outer edge; negative on right edge
  const tx = isBack ? offsetPx : -offsetPx;
  const baseScale = isPullingOrArmed
    ? canNavigate
      ? 0.82 + clampedProgress * 0.18
      : 0.82 + Math.min(0.08, progress * 0.25)
    : phase === 'cancel'
    ? 0.82
    : 1;

  const opacity =
    phase === 'cancel'
      ? 0
      : phase === 'commit'
      ? 0
      : phase === 'flash'
      ? 0.94
      : canNavigate
      ? Math.min(0.95, Math.max(0.22, clampedProgress * 1.15))
      : Math.min(0.55, Math.max(0.18, progress * 1.6));

  const transition =
    phase === 'cancel'
      ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1), opacity 180ms ease-out'
      : phase === 'commit'
      ? 'transform 160ms cubic-bezier(0.22, 1, 0.36, 1), opacity 150ms ease-out'
      : 'opacity 90ms linear';

  const outerStyle: React.CSSProperties = {
    transform: `translate3d(${isBack ? `calc(-100% + ${tx}px)` : `calc(100% + ${tx}px)`}, -50%, 0) scale(${baseScale})`,
    opacity,
    transition,
    willChange: 'transform, opacity',
  };

  const innerAnimClass =
    phase === 'armed'
      ? 'nav-gesture-snap'
      : phase === 'commit' || phase === 'flash'
      ? 'nav-gesture-pulse'
      : '';

  return (
    <div
      aria-hidden="true"
      className={`fixed top-1/2 z-[120] pointer-events-none select-none ${isBack ? 'left-0' : 'right-0'}`}
      style={outerStyle}
    >
      <div
        key={innerAnimClass ? `${phase}-${snapNonce}` : 'steady'}
        className={`relative w-[38px] h-[38px] rounded-full flex items-center justify-center backdrop-blur-md border transition-colors duration-150 ${innerAnimClass} ${
          isActiveAccent
            ? 'bg-white/85 dark:bg-slate-900/85 border-blue-500/40 dark:border-blue-400/40 shadow-[0_6px_20px_rgba(37,99,235,0.18)]'
            : 'bg-white/75 dark:bg-slate-900/75 border-slate-200/80 dark:border-slate-700/80 shadow-[0_4px_14px_rgba(15,23,42,0.10)]'
        }`}
      >
        {/* Thin 2px circular progress ring */}
        {canNavigate && (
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
              cx="19"
              cy="19"
              r={RING_RADIUS}
              fill="none"
              strokeWidth="2"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={dashOffset}
              className={
                isActiveAccent
                  ? 'stroke-blue-600 dark:stroke-blue-400 transition-[stroke] duration-150'
                  : 'stroke-slate-500/65 dark:stroke-slate-400/65 transition-[stroke] duration-150'
              }
            />
          </svg>
        )}

        {isBack ? (
          <ChevronLeft
            className={`w-4 h-4 relative z-10 -ml-px transition-colors duration-150 ${
              isActiveAccent
                ? 'text-blue-600 dark:text-blue-400'
                : canNavigate
                ? 'text-slate-600 dark:text-slate-300'
                : 'text-slate-400/75 dark:text-slate-500/75'
            }`}
            strokeWidth={2.25}
          />
        ) : (
          <ChevronRight
            className={`w-4 h-4 relative z-10 -mr-px transition-colors duration-150 ${
              isActiveAccent
                ? 'text-blue-600 dark:text-blue-400'
                : canNavigate
                ? 'text-slate-600 dark:text-slate-300'
                : 'text-slate-400/75 dark:text-slate-500/75'
            }`}
            strokeWidth={2.25}
          />
        )}
      </div>
    </div>
  );
};
