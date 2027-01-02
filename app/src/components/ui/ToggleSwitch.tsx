import React from 'react';

interface ToggleSwitchProps {
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
  size?: 'sm' | 'md' | 'lg';
  activeColor?: 'indigo' | 'blue' | 'emerald' | 'amber';
  showLabel?: boolean;
  ariaLabel?: string;
}

const ACTIVE_TRACK: Record<NonNullable<ToggleSwitchProps['activeColor']>, string> = {
  indigo: 'bg-indigo-600 shadow-indigo-500/30',
  blue: 'bg-[#2563EB] shadow-blue-500/25',
  emerald: 'bg-emerald-600 shadow-emerald-500/30',
  amber: 'bg-amber-500 shadow-amber-500/30',
};

const ACTIVE_BADGE: Record<NonNullable<ToggleSwitchProps['activeColor']>, string> = {
  indigo: 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-500/30',
  blue: 'bg-[#EFF6FF] text-[#2563EB] dark:text-blue-300 border-[#BFDBFE]',
  emerald: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30',
  amber: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/30',
};

/**
 * Premium animated pill toggle switch (`role="switch"`).
 */
export const ToggleSwitch: React.FC<ToggleSwitchProps> = ({
  checked,
  onChange,
  disabled = false,
  size = 'md',
  activeColor = 'indigo',
  showLabel = true,
  ariaLabel,
}) => {
  const trackCls =
    size === 'sm' ? 'h-5 w-9' : size === 'lg' ? 'h-7 w-12' : 'h-6 w-11';
  const thumbCls =
    size === 'sm'
      ? checked
        ? 'h-4 w-4 translate-x-4'
        : 'h-4 w-4 translate-x-0.5'
      : size === 'lg'
        ? checked
          ? 'h-6 w-6 translate-x-5'
          : 'h-6 w-6 translate-x-0.5'
        : checked
          ? 'h-5 w-5 translate-x-5'
          : 'h-5 w-5 translate-x-0.5';

  return (
    <div className="inline-flex items-center gap-2.5 shrink-0 select-none">
      {showLabel && (
        <span
          className={`px-2 py-0.5 rounded-full border text-[10px] font-bold tracking-wider uppercase transition-colors ${
            checked
              ? ACTIVE_BADGE[activeColor]
              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
          }`}
        >
          {checked ? 'ON' : 'OFF'}
        </span>
      )}
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onChange(!checked);
        }}
        className={`relative inline-flex shrink-0 items-center rounded-full border border-transparent transition-all duration-200 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 focus-visible:ring-offset-2 ${trackCls} ${
          checked
            ? `${ACTIVE_TRACK[activeColor]} shadow-md`
            : 'bg-slate-200 dark:bg-slate-700 shadow-inner'
        } ${disabled ? 'opacity-50 cursor-not-allowed' : 'cursor-pointer'}`}
      >
        <span
          className={`pointer-events-none inline-block rounded-full bg-white shadow-sm ring-0 transition-transform duration-200 ${thumbCls}`}
        />
      </button>
    </div>
  );
};
