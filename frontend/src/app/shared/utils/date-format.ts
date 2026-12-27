import { addDays, format, isSameDay } from 'date-fns';
import { de } from 'date-fns/locale';

/** Day with short weekday in the app's de-AT style, e.g. "Mo, 15.04.2026". */
export function formatDayDate(date: Date): string {
  return format(date, 'EEEEEE, dd.MM.yyyy', { locale: de });
}

/** Day and time in the app's de-AT style, e.g. "Mo, 15.04.2026 18:00". */
export function formatDayDateTime(date: Date): string {
  return format(date, 'EEEEEE, dd.MM.yyyy HH:mm', { locale: de });
}

/**
 * Sentence opener for a day: "Heute", "Morgen" or "Am Mo, 15.04.2026" -
 * the same wording as the week grid's day tabs.
 */
export function relativeDayPhrase(date: Date, today: Date = new Date()): string {
  if (isSameDay(date, today)) return 'Heute';
  if (isSameDay(date, addDays(today, 1))) return 'Morgen';
  return `Am ${formatDayDate(date)}`;
}

/** Plain date, e.g. "15.04.2026". */
export function formatDate(date: Date): string {
  return format(date, 'dd.MM.yyyy');
}

/** Local calendar date as "YYYY-MM-DD" (the API's DateOnly format). */
export function toIsoDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Parses "YYYY-MM-DD" as local midnight. */
export function fromIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d);
}
