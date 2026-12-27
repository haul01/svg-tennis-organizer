import { TestBed } from '@angular/core/testing';
import { DateAdapter } from '@angular/material/core';

import { appConfig } from '../../app.config';

// Uses the real app providers so the test also covers the wiring: every
// matDatepicker in the app parses typed input through this adapter.
describe('date input parsing (app config)', () => {
  let adapter: DateAdapter<Date>;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: appConfig.providers });
    adapter = TestBed.inject<DateAdapter<Date>>(DateAdapter);
  });

  function parsed(value: string): string {
    const date = adapter.parse(value, null);
    if (date === null) return 'null';
    return adapter.isValid(date) ? date.toDateString() : 'invalid';
  }

  it('reads typed dates as day.month.year', () => {
    expect(parsed('2.4.2028')).toBe(new Date(2028, 3, 2).toDateString());
    expect(parsed('02.04.2028')).toBe(new Date(2028, 3, 2).toDateString());
    expect(parsed('30.10.2028')).toBe(new Date(2028, 9, 30).toDateString());
    expect(parsed(' 2. 4. 2028 ')).toBe(new Date(2028, 3, 2).toDateString());
  });

  it('reads back what it displays', () => {
    const date = new Date(2026, 11, 1);
    const shown = adapter.format(date, { year: 'numeric', month: 'numeric', day: 'numeric' });

    expect(parsed(shown)).toBe(date.toDateString());
  });

  it('reads ISO dates as local calendar days', () => {
    expect(parsed('2028-04-02')).toBe(new Date(2028, 3, 2).toDateString());
  });

  it('rejects impossible or ambiguous input instead of guessing', () => {
    expect(parsed('31.2.2027')).toBe('invalid');
    expect(parsed('1.13.2027')).toBe('invalid');
    expect(parsed('1.5.60')).toBe('invalid');
    expect(parsed('4/2/2028')).toBe('invalid');
    expect(parsed('morgen')).toBe('invalid');
  });

  it('treats empty input as no date', () => {
    expect(parsed('')).toBe('null');
    expect(parsed('   ')).toBe('null');
  });
});
