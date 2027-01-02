import React, { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Calendar as CalendarIcon, ChevronLeft, ChevronRight, X } from 'lucide-react';
import {
  buildYMD,
  formatDisplayDate,
  getDaysInMonth,
  getFirstWeekdayOfMonth,
  parseYMD,
  toLocalYMD,
} from '../../utils/date';

const MONTH_NAMES = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];

export interface CalendarDatePickerProps {
  value: string;
  onChange: (ymd: string) => void;
  placeholder?: string;
  label?: string;
  minDate?: string;
  maxDate?: string;
  allowClear?: boolean;
  disabled?: boolean;
  variant?: 'pill' | 'compact' | 'form' | 'underline';
  className?: string;
  title?: string;
  align?: 'left' | 'right';
  focusRef?: React.RefObject<HTMLElement | null>;
  onEnterAdvance?: () => void;
}

interface DayCell {
  year: number;
  month: number;
  day: number;
  ymd: string;
  isCurrentMonth: boolean;
}

interface CalendarCoords {
  top: number;
  left: number;
  openAbove: boolean;
}

function computeCalendarCoords(
  triggerEl: HTMLElement,
  align: 'left' | 'right',
  measuredWidth?: number,
  measuredHeight?: number
): CalendarCoords {
  const rect = triggerEl.getBoundingClientRect();
  const popupWidth = measuredWidth && measuredWidth > 0 ? measuredWidth : 288;
  const popupHeight = measuredHeight && measuredHeight > 0 ? measuredHeight : 328;
  const margin = 8;
  const gap = 6;

  const spaceBelow = window.innerHeight - rect.bottom;
  const openAbove = spaceBelow < popupHeight + margin && rect.top > popupHeight + margin;

  const rawTop = openAbove ? rect.top - popupHeight - gap : rect.bottom + gap;
  const top = Math.max(margin, Math.min(window.innerHeight - popupHeight - margin, rawTop));

  let left = align === 'right' ? rect.right - popupWidth : rect.left;
  if (left + popupWidth > window.innerWidth - margin) {
    left = window.innerWidth - popupWidth - margin;
  }
  if (left < margin) {
    left = margin;
  }

  return { top, left, openAbove };
}

export const CalendarDatePicker: React.FC<CalendarDatePickerProps> = ({
  value,
  onChange,
  placeholder = 'DD-MM-YYYY',
  label,
  minDate,
  maxDate,
  allowClear = false,
  disabled = false,
  variant = 'pill',
  className = '',
  title,
  align = 'left',
  focusRef,
  onEnterAdvance,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const [showMonthYearGrid, setShowMonthYearGrid] = useState(false);

  const todayYmd = useMemo(() => toLocalYMD(new Date()), []);
  const parsedValue = useMemo(() => parseYMD(value), [value]);

  const initialView = useMemo(() => {
    if (parsedValue) return { year: parsedValue.year, month: parsedValue.month };
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() };
  }, [parsedValue]);

  const [viewYear, setViewYear] = useState(initialView.year);
  const [viewMonth, setViewMonth] = useState(initialView.month);
  const [slideDir, setSlideDir] = useState<'next' | 'prev' | null>(null);
  const [gridKey, setGridKey] = useState(0);

  const triggerRef = useRef<HTMLDivElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const wheelLockRef = useRef<number>(0);

  const [coords, setCoords] = useState<CalendarCoords | null>(null);

  const openCalendar = useCallback(
    (triggerEl: HTMLElement | null) => {
      if (!triggerEl) return;
      const target = parsedValue || parseYMD(todayYmd)!;
      setViewYear(target.year);
      setViewMonth(target.month);
      setSlideDir(null);
      setShowMonthYearGrid(false);
      setCoords(computeCalendarCoords(triggerEl, align));
      setIsOpen(true);
    },
    [align, parsedValue, todayYmd]
  );

  const closeCalendar = useCallback(() => {
    setIsOpen(false);
    setCoords(null);
  }, []);

  // Refine viewport clamping & upward flip synchronously before browser paints frame 1
  useLayoutEffect(() => {
    if (!isOpen || !triggerRef.current) return;
    setCoords(
      computeCalendarCoords(
        triggerRef.current,
        align,
        popupRef.current?.offsetWidth,
        popupRef.current?.offsetHeight
      )
    );
  }, [align, isOpen, showMonthYearGrid]);

  useEffect(() => {
    if (!isOpen) return;

    const handleReposition = () => {
      if (!triggerRef.current) return;
      setCoords(
        computeCalendarCoords(
          triggerRef.current,
          align,
          popupRef.current?.offsetWidth,
          popupRef.current?.offsetHeight
        )
      );
    };

    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        triggerRef.current?.contains(target) ||
        popupRef.current?.contains(target)
      ) {
        return;
      }
      closeCalendar();
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeCalendar();
        triggerRef.current?.focus();
      }
    };

    window.addEventListener('resize', handleReposition);
    window.addEventListener('scroll', handleReposition, true);
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('keydown', handleKeyDown, { capture: true });
    return () => {
      window.removeEventListener('resize', handleReposition);
      window.removeEventListener('scroll', handleReposition, true);
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('keydown', handleKeyDown, { capture: true });
    };
  }, [align, closeCalendar, isOpen]);

  const navigateMonth = useCallback((delta: -1 | 1) => {
    setSlideDir(delta > 0 ? 'next' : 'prev');
    setGridKey((k) => k + 1);
    setViewMonth((prevM) => {
      const nextM = prevM + delta;
      if (nextM < 0) {
        setViewYear((y) => y - 1);
        return 11;
      }
      if (nextM > 11) {
        setViewYear((y) => y + 1);
        return 0;
      }
      return nextM;
    });
  }, []);

  const navigateYear = useCallback((delta: -1 | 1) => {
    setSlideDir(delta > 0 ? 'next' : 'prev');
    setGridKey((k) => k + 1);
    setViewYear((y) => y + delta);
  }, []);

  // Horizontal scroll / trackpad swipe for left-to-right & right-to-left month browsing
  const handleWheel = (e: React.WheelEvent<HTMLDivElement>) => {
    if (Math.abs(e.deltaX) > 12 || e.shiftKey) {
      const now = Date.now();
      if (now - wheelLockRef.current < 180) return;
      wheelLockRef.current = now;
      const delta = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY;
      if (delta > 0) navigateMonth(1);
      else if (delta < 0) navigateMonth(-1);
    }
  };

  // Build 42-day (6x7) grid for current viewYear & viewMonth
  const calendarDays = useMemo<DayCell[]>(() => {
    const daysInCurrent = getDaysInMonth(viewYear, viewMonth);
    const firstDayOfWeek = getFirstWeekdayOfMonth(viewYear, viewMonth);

    const prevMonth = viewMonth === 0 ? 11 : viewMonth - 1;
    const prevYear = viewMonth === 0 ? viewYear - 1 : viewYear;
    const daysInPrev = getDaysInMonth(prevYear, prevMonth);

    const nextMonth = viewMonth === 11 ? 0 : viewMonth + 1;
    const nextYear = viewMonth === 11 ? viewYear + 1 : viewYear;

    const cells: DayCell[] = [];

    for (let i = firstDayOfWeek - 1; i >= 0; i--) {
      const d = daysInPrev - i;
      cells.push({
        year: prevYear,
        month: prevMonth,
        day: d,
        ymd: buildYMD(prevYear, prevMonth, d),
        isCurrentMonth: false,
      });
    }

    for (let d = 1; d <= daysInCurrent; d++) {
      cells.push({
        year: viewYear,
        month: viewMonth,
        day: d,
        ymd: buildYMD(viewYear, viewMonth, d),
        isCurrentMonth: true,
      });
    }

    const remaining = 42 - cells.length;
    for (let d = 1; d <= remaining; d++) {
      cells.push({
        year: nextYear,
        month: nextMonth,
        day: d,
        ymd: buildYMD(nextYear, nextMonth, d),
        isCurrentMonth: false,
      });
    }

    return cells;
  }, [viewYear, viewMonth]);

  const isDateDisabled = (ymd: string): boolean => {
    if (minDate && ymd < minDate) return true;
    if (maxDate && ymd > maxDate) return true;
    return false;
  };

  const handleSelectDay = (cell: DayCell) => {
    if (isDateDisabled(cell.ymd)) return;
    onChange(cell.ymd);
    closeCalendar();
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const handleSelectToday = () => {
    if (isDateDisabled(todayYmd)) return;
    const t = parseYMD(todayYmd)!;
    setViewYear(t.year);
    setViewMonth(t.month);
    onChange(todayYmd);
    closeCalendar();
    window.requestAnimationFrame(() => triggerRef.current?.focus());
  };

  const triggerStyles = {
    pill: 'inline-flex items-center gap-1.5 bg-card border border-border hover:border-blue-400 dark:hover:border-brand-500 rounded-lg px-2.5 py-1.5 text-xs font-mono text-foreground shadow-2xs transition-colors cursor-pointer select-none',
    compact: 'inline-flex items-center gap-1.5 bg-secondary/40 hover:bg-secondary/70 border border-border hover:border-blue-400 rounded-lg px-2 py-1 text-[11px] font-mono text-foreground transition-colors cursor-pointer select-none',
    form: 'w-full flex items-center justify-between gap-2 bg-background hover:border-brand-500 border border-border rounded-lg px-3 py-2 text-xs font-mono text-foreground transition-colors cursor-pointer select-none',
    underline: 'w-44 flex items-center justify-between border-b border-slate-300 dark:border-slate-700 hover:border-brand-600 px-2 py-0.5 text-xs font-mono text-slate-800 dark:text-white transition-colors cursor-pointer select-none',
  }[variant];

  const iconColorClass =
    variant === 'underline'
      ? 'w-4 h-4 text-brand-600 dark:text-blue-400 shrink-0'
      : 'w-3.5 h-3.5 text-brand-600 dark:text-blue-400 shrink-0';

  const displayText = formatDisplayDate(value, placeholder);
  const hasValue = Boolean(parseYMD(value));

  return (
    <>
      <div
        ref={(el) => {
          (triggerRef as React.MutableRefObject<HTMLDivElement | null>).current = el;
          if (focusRef) {
            (focusRef as React.MutableRefObject<HTMLElement | null>).current = el;
          }
        }}
        role="button"
        tabIndex={disabled ? -1 : 0}
        aria-expanded={isOpen}
        aria-label={title || label || 'Choose date'}
        title={title || 'Click to open calendar'}
        onClick={(e) => {
          if (disabled) return;
          if (isOpen) {
            closeCalendar();
          } else {
            openCalendar(e.currentTarget);
          }
        }}
        onKeyDown={(e) => {
          if (disabled) return;
          if (e.key === 'Enter') {
            if (e.nativeEvent.isComposing || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
            if (!isOpen && onEnterAdvance) {
              e.preventDefault();
              e.stopPropagation();
              onEnterAdvance();
              return;
            }
            e.preventDefault();
            e.stopPropagation();
            if (isOpen) {
              closeCalendar();
            } else {
              openCalendar(triggerRef.current);
            }
          } else if (e.key === ' ') {
            e.preventDefault();
            if (isOpen) {
              closeCalendar();
            } else {
              openCalendar(triggerRef.current);
            }
          } else if (!isOpen && e.key === 'ArrowDown') {
            e.preventDefault();
            openCalendar(triggerRef.current);
          }
        }}
        className={`${triggerStyles} focus:outline-none focus:border-[#3B82F6] focus:ring-2 focus:ring-[#3B82F6]/20 focus-visible:outline-none focus-visible:border-[#3B82F6] focus-visible:ring-2 focus-visible:ring-[#3B82F6]/20 ${disabled ? 'opacity-50 cursor-not-allowed' : ''} ${
          isOpen ? 'ring-2 ring-brand-500/30 border-brand-500' : ''
        } ${className}`}
      >
        <div className="flex items-center gap-1.5 min-w-0">
          {variant !== 'underline' && (
            <span
              className="p-0.5 rounded hover:bg-blue-500/10 text-brand-600 dark:text-blue-400 transition-colors shrink-0"
              aria-hidden="true"
            >
              <CalendarIcon className={iconColorClass} />
            </span>
          )}
          {label && (
            <span className="text-[10px] font-sans font-semibold uppercase tracking-wide text-muted-foreground shrink-0">
              {label}
            </span>
          )}
          <span className={`truncate ${hasValue ? 'text-foreground font-semibold' : 'text-muted-foreground font-normal'}`}>
            {displayText}
          </span>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {allowClear && hasValue && !disabled && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onChange('');
              }}
              className="p-0.5 rounded hover:bg-muted text-muted-foreground hover:text-foreground transition-colors"
              title="Clear date"
              aria-label="Clear date"
            >
              <X className="w-3 h-3" />
            </button>
          )}
          {variant === 'underline' && (
            <CalendarIcon className={iconColorClass} />
          )}
        </div>
      </div>

      {isOpen &&
        coords !== null &&
        createPortal(
          <div
            ref={popupRef}
            onWheel={handleWheel}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              zIndex: 9999,
            }}
            className={`w-[288px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl p-3 text-slate-900 dark:text-slate-100 select-none transition-[opacity,transform] duration-100 ${
              coords.openAbove ? 'origin-bottom' : 'origin-top'
            } animate-in fade-in zoom-in-95`}
          >
            {/* Horizontal Month Browsing Header (Left <-> Right) */}
            <div className="flex items-center justify-between gap-1 pb-2.5 mb-2 border-b border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => (showMonthYearGrid ? navigateYear(-1) : navigateMonth(-1))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.stopPropagation();
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-brand-600 transition-colors"
                title={showMonthYearGrid ? 'Previous Year (Scroll Left)' : 'Previous Month (Scroll Left)'}
                aria-label="Previous"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={() => setShowMonthYearGrid((v) => !v)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.stopPropagation();
                }}
                className="px-2.5 py-1 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-bold tracking-tight flex items-center gap-1 transition-colors"
                title="Switch Month / Year"
              >
                <span>{showMonthYearGrid ? viewYear : `${MONTH_NAMES[viewMonth]} ${viewYear}`}</span>
              </button>

              <button
                type="button"
                onClick={() => (showMonthYearGrid ? navigateYear(1) : navigateMonth(1))}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.stopPropagation();
                }}
                className="p-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-brand-600 transition-colors"
                title={showMonthYearGrid ? 'Next Year (Scroll Right)' : 'Next Month (Scroll Right)'}
                aria-label="Next"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>

            {showMonthYearGrid ? (
              /* Horizontal Month & Year Picker Grid */
              <div
                key={`my-${viewYear}-${gridKey}`}
                className={
                  slideDir === 'next'
                    ? 'animate-cal-next'
                    : slideDir === 'prev'
                    ? 'animate-cal-prev'
                    : ''
                }
              >
                <div className="grid grid-cols-3 gap-1.5 py-1">
                  {SHORT_MONTHS.map((mName, idx) => {
                    const isActiveMonth = idx === viewMonth;
                    return (
                      <button
                        key={mName}
                        type="button"
                        onClick={() => {
                          setViewMonth(idx);
                          setShowMonthYearGrid(false);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) e.stopPropagation();
                        }}
                        className={`py-2 rounded-lg text-xs font-semibold transition-colors ${
                          isActiveMonth
                            ? 'bg-brand-600 text-white shadow-xs'
                            : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        {mName}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              /* Day Grid with Horizontal Left-to-Right / Right-to-Left Animation */
              <div className="overflow-hidden">
                <div className="grid grid-cols-7 gap-0.5 mb-1">
                  {WEEKDAYS.map((wd) => (
                    <div
                      key={wd}
                      className="text-center text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 py-1"
                    >
                      {wd}
                    </div>
                  ))}
                </div>

                <div
                  key={`${viewYear}-${viewMonth}-${gridKey}`}
                  className={`grid grid-cols-7 gap-0.5 ${
                    slideDir === 'next'
                      ? 'animate-cal-next'
                      : slideDir === 'prev'
                      ? 'animate-cal-prev'
                      : ''
                  }`}
                >
                  {calendarDays.map((cell) => {
                    const isSelected = value === cell.ymd;
                    const isToday = todayYmd === cell.ymd;
                    const isDisabled = isDateDisabled(cell.ymd);

                    return (
                      <button
                        key={cell.ymd}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => handleSelectDay(cell)}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                            e.preventDefault();
                            e.stopPropagation();
                            if (!isDisabled) handleSelectDay(cell);
                          }
                        }}
                        className={`h-8 w-full rounded-lg text-xs font-mono flex items-center justify-center transition-colors ${
                          isSelected
                            ? 'bg-brand-600 text-white font-bold shadow-sm'
                            : isToday
                            ? 'border border-brand-500 text-brand-600 dark:text-blue-400 font-bold hover:bg-blue-50 dark:hover:bg-blue-950/40'
                            : cell.isCurrentMonth
                            ? 'text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
                            : 'text-slate-400/70 dark:text-slate-600 hover:bg-slate-100/60 dark:hover:bg-slate-800/50'
                        } ${isDisabled ? 'opacity-30 cursor-not-allowed hover:bg-transparent' : 'cursor-pointer'}`}
                      >
                        {cell.day}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Footer Controls */}
            <div className="flex items-center justify-between pt-2.5 mt-2 border-t border-slate-100 dark:border-slate-800 text-[11px]">
              <button
                type="button"
                onClick={handleSelectToday}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.stopPropagation();
                    if (!isDateDisabled(todayYmd)) handleSelectToday();
                  }
                }}
                disabled={isDateDisabled(todayYmd)}
                className="px-2 py-1 rounded-md font-semibold text-brand-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/50 transition-colors disabled:opacity-40"
              >
                Today
              </button>

              <div className="flex items-center gap-1">
                {allowClear && (
                  <button
                    type="button"
                    onClick={() => {
                      onChange('');
                      closeCalendar();
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                        e.preventDefault();
                        e.stopPropagation();
                        onChange('');
                        closeCalendar();
                        window.requestAnimationFrame(() => triggerRef.current?.focus());
                      }
                    }}
                    className="px-2 py-1 rounded-md font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                  >
                    Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={closeCalendar}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      e.stopPropagation();
                      closeCalendar();
                      window.requestAnimationFrame(() => triggerRef.current?.focus());
                    }
                  }}
                  className="px-2 py-1 rounded-md font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  Close
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}
    </>
  );
};

export interface DateRangePickersProps {
  startDate: string;
  endDate: string;
  onStartChange: (ymd: string) => void;
  onEndChange: (ymd: string) => void;
  allowClear?: boolean;
  variant?: 'pill' | 'compact';
  className?: string;
}

/**
 * Standard Dual Calendar Date Range Picker.
 * Renders TWO clickable Calendar symbol pickers (From Date + To Date),
 * each opening the horizontal left-to-right calendar widget.
 */
export const DateRangePickers: React.FC<DateRangePickersProps> = ({
  startDate,
  endDate,
  onStartChange,
  onEndChange,
  allowClear = false,
  variant = 'pill',
  className = '',
}) => {
  return (
    <div className={`inline-flex flex-wrap items-center gap-1.5 ${className}`}>
      <CalendarDatePicker
        value={startDate}
        onChange={(newStart) => {
          onStartChange(newStart);
          if (newStart && endDate && newStart > endDate) {
            onEndChange(newStart);
          }
        }}
        maxDate={endDate || undefined}
        allowClear={allowClear}
        variant={variant}
        placeholder="From Date"
        title="Select From Date"
      />
      <span className="text-[11px] font-medium text-muted-foreground px-0.5">to</span>
      <CalendarDatePicker
        value={endDate}
        onChange={(newEnd) => {
          onEndChange(newEnd);
          if (newEnd && startDate && newEnd < startDate) {
            onStartChange(newEnd);
          }
        }}
        minDate={startDate || undefined}
        allowClear={allowClear}
        variant={variant}
        placeholder="To Date"
        title="Select To Date"
        align="right"
      />
    </div>
  );
};
