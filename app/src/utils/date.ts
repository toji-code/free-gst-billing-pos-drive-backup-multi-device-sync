/**
 * Timezone-safe local calendar date utilities (location-agnostic YYYY-MM-DD strings).
 * Avoids `.toISOString().slice(0, 10)` UTC shift bugs (e.g., midnight IST shifting back 1 day).
 */
import { useAppSettingsStore } from '../store/settings.store';

export type AppDateFormat = 'DD-MM-YYYY' | 'DD/MM/YYYY' | 'MM-DD-YYYY' | 'YYYY-MM-DD';

const pad2 = (n: number): string => String(n).padStart(2, '0');

export function getActiveDateFormat(): AppDateFormat {
  const raw = String(useAppSettingsStore.getState().settings.app_date_format || 'DD-MM-YYYY');
  if (raw === 'DD/MM/YYYY' || raw === 'MM-DD-YYYY' || raw === 'YYYY-MM-DD') {
    return raw;
  }
  return 'DD-MM-YYYY';
}

/** Format a local Date object as YYYY-MM-DD without UTC timezone conversion */
export function toLocalYMD(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Parse a YYYY-MM-DD or DD-MM-YYYY string into { year, month (0-11), day (1-31) } safely */
export function parseYMD(ymd?: string | null): { year: number; month: number; day: number } | null {
  if (!ymd || typeof ymd !== 'string') return null;
  const trimmed = ymd.trim();
  const ymdMatch = trimmed.match(/^(\d{4})[-/](\d{2})[-/](\d{2})/);
  if (ymdMatch) {
    const year = Number(ymdMatch[1]);
    const month = Number(ymdMatch[2]) - 1;
    const day = Number(ymdMatch[3]);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }
  const dmyMatch = trimmed.match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (dmyMatch) {
    const day = Number(dmyMatch[1]);
    const month = Number(dmyMatch[2]) - 1;
    const year = Number(dmyMatch[3]);
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) {
      return { year, month, day };
    }
  }
  return null;
}

/** Format YYYY-MM-DD for UI display using configured `app_date_format` */
export function formatDisplayDate(
  ymd?: string | null,
  placeholder = 'Select Date',
  formatOverride?: AppDateFormat
): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return placeholder;
  const dd = pad2(parsed.day);
  const mm = pad2(parsed.month + 1);
  const yyyy = String(parsed.year);
  const fmt = formatOverride || getActiveDateFormat();
  switch (fmt) {
    case 'DD/MM/YYYY':
      return `${dd}/${mm}/${yyyy}`;
    case 'MM-DD-YYYY':
      return `${mm}-${dd}-${yyyy}`;
    case 'YYYY-MM-DD':
      return `${yyyy}-${mm}-${dd}`;
    case 'DD-MM-YYYY':
    default:
      return `${dd}-${mm}-${yyyy}`;
  }
}

/** Build a YYYY-MM-DD string from year, 0-based month, and day */
export function buildYMD(year: number, month0: number, day: number): string {
  return `${year}-${pad2(month0 + 1)}-${pad2(day)}`;
}

/** Number of days in a given year and 0-based month */
export function getDaysInMonth(year: number, month0: number): number {
  return new Date(year, month0 + 1, 0).getDate();
}

/** Get 0-based weekday (0=Sun..6=Sat) for the 1st day of the given month */
export function getFirstWeekdayOfMonth(year: number, month0: number): number {
  return new Date(year, month0, 1).getDay();
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Format date cleanly respecting `app_date_format` (or "DD MMM YYYY" when default is unchanged? No, respects configured format!) */
export function formatVoucherDateShort(ymd?: string | null): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return ymd || '-';
  const fmt = getActiveDateFormat();
  if (fmt !== 'DD-MM-YYYY') {
    return formatDisplayDate(ymd, ymd || '-', fmt);
  }
  return `${pad2(parsed.day)} ${SHORT_MONTHS[parsed.month]} ${parsed.year}`;
}

/** Parse SQLite CURRENT_TIMESTAMP (UTC) or ISO string and return "HH:MM AM/PM" */
export function formatVoucherTime(timestamp?: string | number | null): string {
  if (timestamp === undefined || timestamp === null || timestamp === '') return '';

  let d: Date;
  if (typeof timestamp === 'number') {
    if (!Number.isFinite(timestamp) || timestamp <= 0) return '';
    if (timestamp < 86400) {
      const secs = Math.floor(timestamp);
      d = new Date(2000, 0, 1, Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60);
    } else if (timestamp < 86400000) {
      const secs = Math.floor(timestamp / 1000);
      d = new Date(2000, 0, 1, Math.floor(secs / 3600), Math.floor((secs % 3600) / 60), secs % 60);
    } else {
      d = new Date(timestamp < 1e12 ? timestamp * 1000 : timestamp);
    }
  } else {
    if (typeof timestamp !== 'string') return '';
    const trimmed = timestamp.trim();
    if (!trimmed) return '';
    // Bare SQLite CURRENT_TIMESTAMP ("YYYY-MM-DD HH:MM:SS") has no Z/offset -> parse as UTC
    const hasTz = /(?:Z|[+-]\d{2}:?\d{2})$/i.test(trimmed);
    const sqliteUtc = !hasTz && /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed);
    const normalized = sqliteUtc ? `${trimmed.replace(' ', 'T')}Z` : trimmed;
    d = new Date(normalized);
  }

  if (Number.isNaN(d.getTime())) return '';
  return d
    .toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();
}

/** Format date & optional time for print invoices and thermal receipts */
export function formatVoucherDateTimePrint(
  ymd?: string | null,
  timestamp?: string | null,
  includeTime = true
): string {
  const datePart = formatDisplayDate(ymd, ymd || '-');
  if (!includeTime) return datePart;
  const timePart = formatVoucherTime(timestamp);
  return timePart ? `${datePart} • ${timePart}` : datePart;
}

export type DatePresetKey =
  | 'today'
  | 'this_week'
  | 'this_month'
  | 'last_month'
  | 'this_quarter'
  | 'half_year'
  | 'this_year'
  | 'this_fiscal_year';

export const DATE_PRESET_OPTIONS: Array<{ key: DatePresetKey; label: string }> = [
  { key: 'today', label: 'Today' },
  { key: 'this_week', label: 'This Week' },
  { key: 'this_month', label: 'This Month' },
  { key: 'last_month', label: 'Last Month' },
  { key: 'this_quarter', label: 'This Quarter' },
  { key: 'half_year', label: 'Half Year' },
  { key: 'this_year', label: 'This Year' },
  { key: 'this_fiscal_year', label: 'This Fiscal Year' },
];

/**
 * Shared timezone-safe date range resolver.
 * Indian Fiscal Year (`this_fiscal_year`): Apr 1 -> Mar 31.
 */
export function getDateRangeForPreset(
  preset: DatePresetKey,
  now: Date = new Date()
): { startDate: string; endDate: string; label: string } {
  const todayStr = toLocalYMD(now);
  const year = now.getFullYear();
  const month = now.getMonth(); // 0-indexed (0=Jan..11=Dec)

  switch (preset) {
    case 'today':
      return { startDate: todayStr, endDate: todayStr, label: 'Today' };
    case 'this_week': {
      const oneWeekAgo = new Date(year, month, now.getDate() - 7);
      return { startDate: toLocalYMD(oneWeekAgo), endDate: todayStr, label: 'This Week' };
    }
    case 'this_month':
      return { startDate: toLocalYMD(new Date(year, month, 1)), endDate: todayStr, label: 'This Month' };
    case 'last_month':
      return {
        startDate: toLocalYMD(new Date(year, month - 1, 1)),
        endDate: toLocalYMD(new Date(year, month, 0)),
        label: 'Last Month',
      };
    case 'this_quarter': {
      const qStartMonth = Math.floor(month / 3) * 3;
      return {
        startDate: toLocalYMD(new Date(year, qStartMonth, 1)),
        endDate: todayStr,
        label: 'This Quarter',
      };
    }
    case 'half_year': {
      const halfYearAgo = new Date(year, month - 6, now.getDate());
      return { startDate: toLocalYMD(halfYearAgo), endDate: todayStr, label: 'Half Year' };
    }
    case 'this_year':
      return { startDate: `${year}-01-01`, endDate: todayStr, label: 'This Year' };
    case 'this_fiscal_year': {
      const fyStartYear = month >= 3 ? year : year - 1;
      const fyEndYear = fyStartYear + 1;
      return {
        startDate: `${fyStartYear}-04-01`,
        endDate: `${fyEndYear}-03-31`,
        label: `FY ${fyStartYear}-${String(fyEndYear).slice(2)}`,
      };
    }
    default:
      return { startDate: toLocalYMD(new Date(year, month, 1)), endDate: todayStr, label: 'This Month' };
  }
}
