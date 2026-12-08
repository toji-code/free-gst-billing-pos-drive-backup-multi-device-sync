import React, { useEffect, useMemo, useState } from 'react';
import { BarChart3, FileSpreadsheet, Printer, Search, X } from 'lucide-react';
import { DateRangePickers } from './CalendarDatePicker';
import { toLocalYMD } from '../../utils/date';

export type StandardDatePreset =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'half_year'
  | 'this_year'
  | 'custom';

export const PRESET_LABELS: { id: Exclude<StandardDatePreset, 'custom'>; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'this_week', label: 'This Week' },
  { id: 'this_month', label: 'This Month' },
  { id: 'last_month', label: 'Last Month' },
  { id: 'this_quarter', label: 'This Quarter' },
  { id: 'half_year', label: 'Half Year' },
  { id: 'this_year', label: 'This Year' },
];

/** Compute timezone-safe local YYYY-MM-DD bounds for a preset */
export function getPresetDateRange(preset: Exclude<StandardDatePreset, 'custom'>): {
  startDate: string;
  endDate: string;
} {
  const now = new Date();
  const todayStr = toLocalYMD(now);

  switch (preset) {
    case 'today': {
      return { startDate: todayStr, endDate: todayStr };
    }
    case 'this_week': {
      const start = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7);
      return { startDate: toLocalYMD(start), endDate: todayStr };
    }
    case 'this_month': {
      const start = new Date(now.getFullYear(), now.getMonth(), 1);
      return { startDate: toLocalYMD(start), endDate: todayStr };
    }
    case 'last_month': {
      const start = new Date(now.getFullYear(), now.getMonth() - 1, 1);
      const end = new Date(now.getFullYear(), now.getMonth(), 0);
      return { startDate: toLocalYMD(start), endDate: toLocalYMD(end) };
    }
    case 'this_quarter': {
      const q = Math.floor(now.getMonth() / 3);
      const start = new Date(now.getFullYear(), q * 3, 1);
      return { startDate: toLocalYMD(start), endDate: todayStr };
    }
    case 'half_year': {
      const start = new Date(now.getFullYear(), now.getMonth() - 6, now.getDate());
      return { startDate: toLocalYMD(start), endDate: todayStr };
    }
    case 'this_year': {
      return { startDate: `${now.getFullYear()}-01-01`, endDate: todayStr };
    }
  }
}

const VALID_STANDARD_PRESETS: ReadonlySet<string> = new Set([
  'today',
  'this_week',
  'this_month',
  'last_month',
  'this_quarter',
  'half_year',
  'this_year',
]);

export function resolveConfiguredDatePreset(
  rawValue: string | undefined | null,
  fallback: Exclude<StandardDatePreset, 'custom'> = 'this_month'
): Exclude<StandardDatePreset, 'custom'> {
  const val = String(rawValue || '').trim();
  return VALID_STANDARD_PRESETS.has(val)
    ? (val as Exclude<StandardDatePreset, 'custom'>)
    : fallback;
}

export function useConfiguredDateRangeState(
  configuredValue: string | undefined,
  fallback: Exclude<StandardDatePreset, 'custom'> = 'this_month'
) {
  const resolved = resolveConfiguredDatePreset(configuredValue, fallback);
  const initialRange = useMemo(() => getPresetDateRange(resolved), [resolved]);
  const [dateFilter, setDateFilter] = useState<StandardDatePreset>(resolved);
  const [customStartDate, setCustomStartDate] = useState<string>(initialRange.startDate);
  const [customEndDate, setCustomEndDate] = useState<string>(initialRange.endDate);
  const prevResolvedRef = React.useRef(resolved);

  useEffect(() => {
    if (prevResolvedRef.current === resolved) return;
    prevResolvedRef.current = resolved;
    const nextRange = getPresetDateRange(resolved);
    setDateFilter(resolved);
    setCustomStartDate(nextRange.startDate);
    setCustomEndDate(nextRange.endDate);
  }, [resolved]);

  return {
    dateFilter,
    setDateFilter,
    customStartDate,
    setCustomStartDate,
    customEndDate,
    setCustomEndDate,
  };
}

interface TransactionFilterBarProps {
  searchQuery: string;
  onSearchChange: (val: string) => void;
  onSearchKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
  searchPlaceholder?: string;

  activePreset: StandardDatePreset;
  onPresetChange: (preset: Exclude<StandardDatePreset, 'custom'>, startDate: string, endDate: string) => void;

  startDate: string;
  endDate: string;
  onStartDateChange: (val: string) => void;
  onEndDateChange: (val: string) => void;

  onAnalyticsClick?: () => void;
  analyticsTitle?: string;
  onExportClick: () => void;
  exportTitle?: string;
  onPrintClick: () => void;
  printTitle?: string;

  extraLeftControls?: React.ReactNode;
  /** Places quick date presets below search & calendar pickers (ideal for narrow split-pane panels) */
  stackPresetsBelow?: boolean;
  children?: React.ReactNode; // Optional second row (e.g. status filter pills)
}

export const TransactionFilterBar: React.FC<TransactionFilterBarProps> = ({
  searchQuery,
  onSearchChange,
  onSearchKeyDown,
  searchPlaceholder = 'Search Reference ID, party...',
  activePreset,
  onPresetChange,
  startDate,
  endDate,
  onStartDateChange,
  onEndDateChange,
  onAnalyticsClick,
  analyticsTitle = 'Open Analytics Dashboard',
  onExportClick,
  exportTitle = 'Export to Excel / CSV',
  onPrintClick,
  printTitle = 'Print Register',
  extraLeftControls,
  stackPresetsBelow = false,
  children,
}) => {
  const presetStrip = (
    <div
      className="inline-flex items-center gap-0.5 bg-slate-100/90 dark:bg-slate-800/80 p-0.5 rounded-lg border border-border/70 overflow-x-auto max-w-full"
      role="group"
      aria-label="Quick date range presets"
    >
      {PRESET_LABELS.map((preset) => {
        const isActive = activePreset === preset.id;
        return (
          <button
            key={preset.id}
            type="button"
            onClick={() => {
              const range = getPresetDateRange(preset.id);
              onPresetChange(preset.id, range.startDate, range.endDate);
            }}
            className={`px-2.5 py-1 rounded-md text-[11.5px] leading-tight transition-all whitespace-nowrap shrink-0 ${
              isActive
                ? 'bg-white dark:bg-slate-700 text-blue-600 dark:text-blue-400 shadow-xs ring-1 ring-border/60 font-semibold'
                : 'text-muted-foreground hover:text-foreground hover:bg-white/60 dark:hover:bg-slate-700/40 font-medium'
            }`}
          >
            {preset.label}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="bg-card border border-border rounded-xl px-3.5 py-2.5 shadow-xs space-y-2">
      {/* Row 1: Expanded Search Left + Right-Aligned Calendars (+ Quick Date Presets when inline) */}
      <div className="flex flex-wrap xl:flex-nowrap items-center justify-between gap-2.5">
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 flex-1 min-w-[200px]">
          <div className="relative flex-1 min-w-[180px]">
            <Search className="w-3.5 h-3.5 text-muted-foreground absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              onKeyDown={onSearchKeyDown}
              placeholder={searchPlaceholder}
              className="w-full h-8 bg-secondary/35 border border-border rounded-lg pl-8 pr-7 text-xs text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/35 focus:border-primary/40 transition-all"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchChange('')}
                className="absolute right-2 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground p-0.5 rounded"
                title="Clear search"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
          {extraLeftControls}
        </div>

        {/* Right: Dual Calendar From/To Pickers + Quick Date Presets (inline unless stacked below) */}
        <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 ml-auto shrink-0 max-w-full">
          <DateRangePickers
            startDate={startDate}
            endDate={endDate}
            onStartChange={onStartDateChange}
            onEndChange={onEndDateChange}
            variant="compact"
            className="shrink-0 flex-nowrap"
          />

          {!stackPresetsBelow && presetStrip}
        </div>
      </div>

      {/* Row 2: Stacked Date Presets (for split-pane views) / Optional Left Filter Pills + Right-Aligned Actions */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        {stackPresetsBelow ? (
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-0">
            {presetStrip}
            {children}
          </div>
        ) : children ? (
          <div className="flex flex-wrap items-center gap-1.5 flex-1 min-w-0">{children}</div>
        ) : null}

        <div className="flex items-center gap-1.5 ml-auto shrink-0">
          {onAnalyticsClick && (
            <button
              type="button"
              onClick={onAnalyticsClick}
              className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-blue-600 hover:border-blue-500/40 hover:bg-blue-50/40 dark:hover:bg-blue-950/30 transition-colors"
              title={analyticsTitle}
            >
              <BarChart3 className="w-3.5 h-3.5 text-blue-600" />
              <span className="hidden sm:inline">Analytics</span>
            </button>
          )}

          <button
            type="button"
            onClick={onExportClick}
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-emerald-600 hover:border-emerald-500/40 hover:bg-emerald-50/40 dark:hover:bg-emerald-950/30 transition-colors"
            title={exportTitle}
          >
            <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600" />
            <span className="hidden sm:inline">Excel</span>
          </button>

          <button
            type="button"
            onClick={onPrintClick}
            className="h-8 px-2.5 inline-flex items-center gap-1.5 rounded-lg border border-border bg-card text-xs font-medium text-muted-foreground hover:text-foreground hover:border-slate-400/50 hover:bg-secondary/70 transition-colors"
            title={printTitle}
          >
            <Printer className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Print</span>
          </button>
        </div>
      </div>
    </div>
  );
};
