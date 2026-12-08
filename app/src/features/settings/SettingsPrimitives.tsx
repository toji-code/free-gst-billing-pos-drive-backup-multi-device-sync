import React from 'react';
import { cn } from '../../components/ui/button';

export const SETTINGS_SELECT_CLASS =
  'h-9 px-3 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-[13px] font-medium text-slate-800 dark:text-foreground focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

export const SETTINGS_INPUT_CLASS =
  'h-9 px-3 rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background text-[13px] font-medium text-slate-800 dark:text-foreground placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

export const SETTINGS_TEXTAREA_CLASS =
  'w-full rounded-lg border border-slate-200 dark:border-border bg-white dark:bg-background px-3 py-2 text-[13px] font-medium text-slate-800 dark:text-foreground placeholder:text-slate-400 focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 focus:outline-none transition-colors disabled:opacity-50 disabled:cursor-not-allowed';

export const SETTINGS_ACTION_BTN_CLASS =
  'h-9 px-3.5 rounded-lg text-[13px] font-semibold';

export interface SettingsSectionCardProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  headerRight?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
  bodyClassName?: string;
}

export const SettingsSectionCard: React.FC<SettingsSectionCardProps> = ({
  icon,
  title,
  description,
  headerRight,
  children,
  className,
  bodyClassName,
}) => {
  return (
    <section
      className={cn(
        'rounded-xl border border-slate-200/90 dark:border-border bg-white dark:bg-card p-5 shadow-xs space-y-4',
        className
      )}
    >
      <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-100 dark:border-border">
        <div className="flex items-center gap-3 min-w-0">
          <div className="h-8 w-8 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0">
            {icon}
          </div>
          <div className="min-w-0">
            <h3 className="text-[15px] font-semibold text-slate-900 dark:text-foreground leading-tight">
              {title}
            </h3>
            {description && (
              <p className="text-[12.5px] text-slate-500 dark:text-muted-foreground mt-0.5 leading-snug">
                {description}
              </p>
            )}
          </div>
        </div>
        {headerRight && <div className="shrink-0 flex items-center gap-2">{headerRight}</div>}
      </div>

      <div className={cn('space-y-3', bodyClassName)}>{children}</div>
    </section>
  );
};

export interface SettingRowProps {
  label: string;
  description?: string;
  badge?: React.ReactNode;
  highlight?: boolean;
  children: React.ReactNode;
  className?: string;
}

export const SettingRow: React.FC<SettingRowProps> = ({
  label,
  description,
  badge,
  highlight,
  children,
  className,
}) => {
  return (
    <div
      className={cn(
        'flex flex-col sm:flex-row sm:items-center justify-between gap-3 py-2.5 px-2 -mx-2 rounded-lg border-b border-slate-100/80 dark:border-border/60 last:border-b-0 transition-colors',
        highlight && 'ring-2 ring-amber-400/70 bg-amber-50/50 dark:bg-amber-950/20',
        className
      )}
    >
      <div className="min-w-0 flex-1 pr-2">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="text-[13.5px] font-medium text-slate-900 dark:text-foreground">
            {label}
          </span>
          {badge}
        </div>
        {description && (
          <p className="text-[12.5px] text-slate-500 dark:text-muted-foreground mt-0.5 leading-relaxed">
            {description}
          </p>
        )}
      </div>
      <div className="shrink-0 flex items-center gap-2">{children}</div>
    </div>
  );
};

export interface SettingToggleSwitchProps {
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
  ariaLabel?: string;
}

export const SettingToggleSwitch: React.FC<SettingToggleSwitchProps> = ({
  checked,
  onChange,
  disabled,
  ariaLabel,
}) => {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      className={cn(
        'relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border-2 border-transparent transition-colors duration-200 focus:outline-none focus:ring-2 focus:ring-blue-500/25 disabled:opacity-50 disabled:cursor-not-allowed',
        checked ? 'bg-blue-600' : 'bg-slate-200 dark:bg-slate-700'
      )}
    >
      <span
        className={cn(
          'pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200',
          checked ? 'translate-x-5' : 'translate-x-0'
        )}
      />
    </button>
  );
};

export interface SettingToggleRowProps {
  label: string;
  description?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  badge?: string;
  highlight?: boolean;
  disabled?: boolean;
}

export const SettingToggleRow: React.FC<SettingToggleRowProps> = ({
  label,
  description,
  checked,
  onChange,
  badge,
  highlight,
  disabled,
}) => {
  return (
    <SettingRow
      label={label}
      description={description}
      highlight={highlight}
      badge={
        badge ? (
          <span className="inline-flex items-center px-2 py-0.5 rounded-md bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 border border-blue-200/70 dark:border-blue-800/60 text-[10.5px] font-semibold">
            {badge}
          </span>
        ) : undefined
      }
    >
      <SettingToggleSwitch
        checked={checked}
        onChange={onChange}
        disabled={disabled}
        ariaLabel={label}
      />
    </SettingRow>
  );
};

export interface SegmentedOption<T extends string> {
  value: T;
  label: string;
  icon?: React.ReactNode;
}

export interface SettingSegmentedGroupProps<T extends string> {
  value: T;
  options: SegmentedOption<T>[];
  onChange: (value: T) => void;
  className?: string;
}

export function SettingSegmentedGroup<T extends string>({
  value,
  options,
  onChange,
  className,
}: SettingSegmentedGroupProps<T>) {
  return (
    <div
      className={cn(
        'inline-flex flex-wrap items-center rounded-lg bg-slate-100 dark:bg-slate-800 p-1 gap-1',
        className
      )}
    >
      {options.map((opt) => {
        const active = value === opt.value;
        return (
          <button
            key={opt.value}
            type="button"
            onClick={() => onChange(opt.value)}
            className={cn(
              'inline-flex items-center justify-center gap-1.5 h-7 px-3 rounded-md text-[12.5px] font-semibold transition-all whitespace-nowrap',
              active
                ? 'bg-white dark:bg-card text-slate-900 dark:text-foreground shadow-xs'
                : 'text-slate-600 dark:text-muted-foreground hover:text-slate-900 dark:hover:text-foreground'
            )}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}
