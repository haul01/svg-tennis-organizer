import { Injectable } from '@angular/core';
import { NativeDateAdapter } from '@angular/material/core';

/**
 * NativeDateAdapter displays de-AT dates ("2.4.2028") but parses typed input
 * with Date.parse, which reads them as month/day: 2 April became 4 February
 * and "30.10.2028" was rejected. This adapter parses what it displays.
 */
@Injectable()
export class DeAtDateAdapter extends NativeDateAdapter {
  override parse(value: unknown, parseFormat?: unknown): Date | null {
    if (typeof value !== 'string') return super.parse(value, parseFormat);

    const text = value.trim();
    if (text === '') return null;

    // Four-digit years only: guessing the century is wrong for birth dates.
    const local = /^(\d{1,2})\.\s*(\d{1,2})\.\s*(\d{4})$/.exec(text);
    if (local) return this.toDate(Number(local[3]), Number(local[2]), Number(local[1]));

    const iso = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
    if (iso) return this.toDate(Number(iso[1]), Number(iso[2]), Number(iso[3]));

    return this.invalid();
  }

  /** Local midnight, or an invalid date for days that do not exist (31.2.). */
  private toDate(year: number, month: number, day: number): Date {
    const date = new Date(year, month - 1, day);
    const exists =
      date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
    return exists ? date : this.invalid();
  }
}
