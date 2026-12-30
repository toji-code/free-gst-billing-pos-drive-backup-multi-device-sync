import React, { useEffect, useState } from 'react';

/**
 * Prevents jarring skeleton flicker on fast (< delayMs) cached/indexed queries.
 * Returns true only after `isLoading` stays true longer than `delayMs`.
 */
export function useDeferredLoading(isLoading: boolean, delayMs = 120): boolean {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    if (!isLoading) {
      setVisible(false);
      return;
    }
    const timer = window.setTimeout(() => {
      setVisible(true);
    }, Math.max(0, delayMs));
    return () => window.clearTimeout(timer);
  }, [isLoading, delayMs]);

  return visible;
}

/**
 * Sleek 2px indeterminate progress bar pinned inside a loading card/table pane.
 * Uses the app's active --brand-600 theme token without blocking interaction.
 */
export const TopProgressBar: React.FC<{ active: boolean; className?: string }> = ({
  active,
  className = '',
}) => {
  if (!active) return null;
  return (
    <div
      role="progressbar"
      aria-label="Loading data"
      className={`relative h-[2px] w-full overflow-hidden bg-brand-100/60 dark:bg-slate-800 ${className}`}
    >
      <div
        className="absolute inset-y-0 left-0 w-1/3 rounded-full bg-brand-600"
        style={{
          animation: 'bgs-indeterminate-bar 1.1s ease-in-out infinite',
        }}
      />
      <style>{`
        @keyframes bgs-indeterminate-bar {
          0% { transform: translateX(-110%); }
          50% { transform: translateX(120%); }
          100% { transform: translateX(320%); }
        }
      `}</style>
    </div>
  );
};

/**
 * Modern soft-shimmer table skeleton for initial/empty heavy data loads.
 */
export const TableSkeleton: React.FC<{
  rows?: number;
  cols?: number;
  label?: string;
}> = ({ rows = 8, cols = 6, label = 'Loading records...' }) => {
  const widths = ['w-20', 'w-16', 'w-24', 'w-36', 'w-20', 'w-20', 'w-24'];
  return (
    <div className="w-full p-3 space-y-2.5" aria-busy="true" aria-label={label}>
      {Array.from({ length: rows }).map((_, rIdx) => (
        <div key={rIdx} className="flex items-center gap-3 px-2 py-1.5">
          {Array.from({ length: cols }).map((__, cIdx) => {
            const w = widths[(rIdx + cIdx) % widths.length];
            const isRight = cIdx >= cols - 2;
            return (
              <div
                key={cIdx}
                className={`h-3.5 rounded-md bg-slate-200/80 dark:bg-slate-800 animate-pulse ${
                  isRight ? 'ml-auto' : ''
                } ${cIdx === Math.floor(cols / 2) ? 'flex-1 max-w-[200px]' : w}`}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
};

/**
 * Subtle shimmer placeholders for KPI summary cards.
 */
export const MetricCardsSkeleton: React.FC<{ count?: number }> = ({ count = 4 }) => (
  <div className="grid grid-cols-2 lg:grid-cols-4 gap-3" aria-busy="true">
    {Array.from({ length: count }).map((_, idx) => (
      <div
        key={idx}
        className="rounded-xl border border-border bg-card p-3.5 space-y-2 animate-pulse"
      >
        <div className="h-2.5 w-20 rounded bg-slate-200 dark:bg-slate-800" />
        <div className="h-5 w-28 rounded bg-slate-200/90 dark:bg-slate-700" />
      </div>
    ))}
  </div>
);
