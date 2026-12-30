import React from 'react';

function cx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(' ');
}

export interface StandardPageHeaderProps {
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  /** Optional left-aligned button rendered before the icon & title (e.g. Back button on analytics views) */
  leftAction?: React.ReactNode;
  /** Tailwind classes for the 40x40 icon slot, e.g. 'bg-blue-50 text-brand-600 dark:bg-blue-950/50 dark:text-blue-400' */
  iconClassName?: string;
  /** Right-aligned primary CTA or action strip (use h-9 px-4 rounded-lg text-[13px] font-semibold) */
  actions?: React.ReactNode;
  /** Optional subtle pill/meta displayed inline next to the title */
  badge?: React.ReactNode;
  className?: string;
}

/**
 * Unified flagship header card shared across all workspace routes so every view
 * begins at the exact same (X, Y) coordinate with consistent typography, height,
 * icon slot geometry, and CTA density.
 */
export const StandardPageHeader: React.FC<StandardPageHeaderProps> = ({
  icon,
  title,
  subtitle,
  leftAction,
  iconClassName = 'bg-primary/10 text-primary border border-primary/15',
  actions,
  badge,
  className,
}) => {
  return (
    <header
      className={cx(
        'rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card px-5 py-4 shadow-xs flex flex-wrap items-center justify-between gap-4 min-h-[72px]',
        className
      )}
    >
      <div className="flex items-center gap-3.5 min-w-0 flex-1">
        {leftAction ? (
          <div className="flex items-center gap-3 shrink-0">
            {leftAction}
            <div className="h-6 w-px bg-border/80" />
          </div>
        ) : null}
        <div
          className={cx(
            'h-10 w-10 rounded-xl flex items-center justify-center shrink-0',
            iconClassName
          )}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2 min-w-0">
            <h1 className="font-sans text-[19px] font-bold tracking-[-0.015em] text-slate-900 dark:text-foreground leading-snug truncate">
              {title}
            </h1>
            {badge}
          </div>
          <p className="text-[13px] font-normal text-slate-500 dark:text-muted-foreground leading-normal mt-0.5 truncate">
            {subtitle}
          </p>
        </div>
      </div>
      {actions ? (
        <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
      ) : null}
    </header>
  );
};
