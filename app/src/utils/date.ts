/**
 * Timezone-safe local calendar date utilities (location-agnostic YYYY-MM-DD strings).
 * Avoids `.toISOString().slice(0, 10)` UTC shift bugs (e.g., midnight IST shifting back 1 day).
 */

const pad2 = (n: number): string => String(n).padStart(2, '0');

/** Format a local Date object as YYYY-MM-DD without UTC timezone conversion */
export function toLocalYMD(date: Date = new Date()): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

/** Parse a YYYY-MM-DD string into { year, month (0-11), day (1-31) } safely */
export function parseYMD(ymd?: string | null): { year: number; month: number; day: number } | null {
  if (!ymd || typeof ymd !== 'string') return null;
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  if (month < 0 || month > 11 || day < 1 || day > 31) return null;
  return { year, month, day };
}

/** Format YYYY-MM-DD for UI display as DD-MM-YYYY */
export function formatDisplayDate(ymd?: string | null, placeholder = 'Select Date'): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return placeholder;
  return `${pad2(parsed.day)}-${pad2(parsed.month + 1)}-${parsed.year}`;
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

/** Format YYYY-MM-DD cleanly as DD MMM YYYY (e.g. "07 Dec 2026") */
export function formatVoucherDateShort(ymd?: string | null): string {
  const parsed = parseYMD(ymd);
  if (!parsed) return ymd || '-';
  return `${pad2(parsed.day)} ${SHORT_MONTHS[parsed.month]} ${parsed.year}`;
}

/** Parse SQLite CURRENT_TIMESTAMP (UTC) or ISO string and return "HH:MM AM/PM" */
export function formatVoucherTime(timestamp?: string | null): string {
  if (!timestamp || typeof timestamp !== 'string') return '';
  const trimmed = timestamp.trim();
  if (!trimmed) return '';
  const sqliteUtc = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed);
  const normalized = sqliteUtc ? `${trimmed.replace(' ', 'T')}Z` : trimmed;
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  return d
    .toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    })
    .toUpperCase();
}

/** Format "DD-MM-YYYY • HH:MM AM/PM" for print invoices and thermal receipts */
export function formatVoucherDateTimePrint(ymd?: string | null, timestamp?: string | null): string {
  const datePart = formatDisplayDate(ymd, ymd || '-');
  const timePart = formatVoucherTime(timestamp);
  return timePart ? `${datePart} • ${timePart}` : datePart;
}
