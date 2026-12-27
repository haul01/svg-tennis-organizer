import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { addDays, startOfDay } from 'date-fns';
import { of } from 'rxjs';

import { appConfig } from '../../../app.config';
import { toIsoDate } from '../../../shared/utils/date-format';
import { settle } from '../../../testing/jwt';
import { WeekGridComponent } from './week-grid.component';

describe('WeekGridComponent', () => {
  const today = toIsoDate(new Date());
  const court = { id: 1, name: 'Platz 1', displayOrder: 1, isActive: true, isGuestBookable: false };
  const settings = { maxAdvanceBookingDays: 7, minCancellationHours: 2,
    maxOpenReservationsPerMember: 2, maxSlotsPerBooking: 4, guestMembershipPromptText: '' };
  const at = (h: number, m = 0) => {
    const d = new Date();
    d.setHours(h, m, 0, 0);
    return d.toISOString();
  };

  interface Day {
    failing?: string;
    /** Requests that stay unanswered. */
    pending?: string;
    /** [from, to] in hours. */
    bookings?: [number, number][];
    blocks?: [number, number][];
    slotMinutes?: number;
  }

  /** Answers everything the grid has requested. Open 10:00-18:00. */
  async function answer(fixture: ComponentFixture<WeekGridComponent>, day: Day): Promise<void> {
    await settle();
    const answered = (r: { url: string }) => !day.pending || !r.url.endsWith(day.pending);
    for (const req of TestBed.inject(HttpTestingController).match(answered)) {
      const url = req.request.url;
      if (req.cancelled) continue;
      if (day.failing && url.endsWith(day.failing)) {
        req.flush(null, { status: 500, statusText: 'Server Error' });
      } else if (url.endsWith('/seasons')) {
        req.flush([{ id: 1, name: 'S', startDate: today, endDate: today, openingTime: '10:00:00',
          closingTime: '18:00:00', slotDurationMinutes: day.slotMinutes ?? 60 }]);
      } else if (url.endsWith('/courts')) {
        req.flush([court]);
      } else if (url.endsWith('/settings/public')) {
        req.flush(settings);
      } else if (url.endsWith('/reservations/week')) {
        req.flush((day.bookings ?? []).map(([a, b], i) => ({
          id: `r${i}`, courtId: 1, startsAt: at(a), endsAt: at(b), isMine: true, guestName: null })));
      } else {
        req.flush((day.blocks ?? []).map(([a, b], i) => ({
          id: `b${i}`, courtId: 1, startsAt: at(a), endsAt: at(b), reason: 'Training' })));
      }
    }
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
  }

  async function render(day: Day = {}): Promise<ComponentFixture<WeekGridComponent>> {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClient(), provideHttpClientTesting()]
    });
    const fixture = TestBed.createComponent(WeekGridComponent);
    fixture.detectChanges();
    await answer(fixture, day);
    return fixture;
  }

  /** Label of the row a tile starts in, plus its height in rows. */
  const placed = (f: ComponentFixture<WeekGridComponent>) => f.componentInstance.tiles()
    .map(t => `${f.componentInstance.timeSlots()[t.rowStart]}+${t.rowSpan}`);

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  /** Before opening time, so that every slot of the day can still be booked. */
  function startAtSeven(): void {
    const seven = new Date();
    seven.setHours(7, 0, 0, 0);
    vi.useFakeTimers({ toFake: ['Date'], now: seven });
  }

  const freeSlots = (f: ComponentFixture<WeekGridComponent>) =>
    f.componentInstance.grid().flat().filter(c => c.state === 'free').length;

  it('shows exactly the opening hours when all bookings lie within', async () => {
    const fixture = await render({ bookings: [[12, 14]] });
    const slots = fixture.componentInstance.timeSlots();
    expect([slots[0], slots[slots.length - 1], slots.length]).toEqual(['10:00', '17:00', 8]);
    expect(placed(fixture)).toEqual(['12:00+2']);
  });

  it('adds rows for a booking after the closing time', async () => {
    const fixture = await render({ bookings: [[19, 20]] });
    expect(placed(fixture)).toEqual(['19:00+1']);
    expect(fixture.componentInstance.timeSlots().slice(-3)).toEqual(['17:00', '18:00', '19:00']);
  });

  it('adds rows for a booking before the opening time', async () => {
    const fixture = await render({ bookings: [[8, 9]] });
    expect(placed(fixture)).toEqual(['08:00+1']);
    expect(fixture.componentInstance.timeSlots().slice(0, 3)).toEqual(['08:00', '09:00', '10:00']);
  });

  it('shows a booking until midnight in full', async () => {
    const fixture = await render({ bookings: [[22, 24]] });
    expect(placed(fixture)).toEqual(['22:00+2']);
    expect(fixture.componentInstance.timeSlots().at(-1)).toBe('23:00');
  });

  it('does not offer the added rows for booking', async () => {
    const fixture = await render({ bookings: [[8, 9]] });
    const button = (time: string) => (fixture.nativeElement as HTMLElement)
      .querySelector<HTMLButtonElement>(`.slot[aria-label$="um ${time}"]`)!;
    expect(button('09:00').disabled).toBe(true);
    expect(button('09:00').textContent).toContain('Geschlossen');
    expect(button('10:00').textContent).not.toContain('Geschlossen');
  });

  it('ignores blocks outside the opening hours and clips those reaching in', async () => {
    const outside = await render({ blocks: [[7, 9], [19, 21]] });
    expect(placed(outside)).toEqual([]);
    expect(outside.componentInstance.timeSlots().length).toBe(8);

    TestBed.resetTestingModule();
    expect(placed(await render({ blocks: [[7, 12]] }))).toEqual(['10:00+2']);
  });

  it('reports a load error as such and recovers on retry', async () => {
    const fixture = await render({ failing: '/seasons' });
    const page = fixture.nativeElement as HTMLElement;
    expect(page.textContent).toContain('konnte nicht geladen werden');
    expect(page.textContent).not.toContain('keine Saison');

    const retry = [...page.querySelectorAll('button')]
      .find(b => b.textContent!.includes('Erneut versuchen'))!;
    retry.click();
    await answer(fixture, { bookings: [[12, 13]] });

    expect(page.textContent).not.toContain('konnte nicht geladen werden');
    expect(placed(fixture)).toEqual(['12:00+1']);
  });

  describe.each(['/reservations/week', '/court-blocks/week'])('without %s', url => {
    beforeEach(startAtSeven);

    it('reports the failure instead of showing free courts', async () => {
      const fixture = await render({ failing: url });
      const page = fixture.nativeElement as HTMLElement;
      expect(page.textContent).toContain('konnte nicht geladen werden');
      expect(page.querySelectorAll('.slot').length).toBe(0);

      [...page.querySelectorAll('button')]
        .find(b => b.textContent!.includes('Erneut versuchen'))!.click();
      await answer(fixture, { bookings: [[12, 13]], blocks: [[14, 16]] });

      expect(page.textContent).not.toContain('konnte nicht geladen werden');
      expect(placed(fixture)).toEqual(['12:00+1', '14:00+2']);
      expect(freeSlots(fixture)).toBe(8);
    });

    it('calls no slot free while waiting', async () => {
      const fixture = await render({ pending: url });
      const page = fixture.nativeElement as HTMLElement;
      const slots = [...page.querySelectorAll<HTMLButtonElement>('.slot')];
      expect(slots.length).toBe(8);
      expect(slots.every(s => s.disabled && !s.textContent!.includes('Frei'))).toBe(true);
      expect(page.textContent).toContain('Buchungen werden geladen');

      await answer(fixture, {});
      expect(freeSlots(fixture)).toBe(8);
      expect(page.textContent).not.toContain('Buchungen werden geladen');
    });
  });

  it('keeps today\'s bookings when the answer for a week left again comes late', async () => {
    const fixture = await render({ bookings: [[12, 13]], blocks: [[14, 16]] });
    const http = TestBed.inject(HttpTestingController);
    fixture.componentInstance.selectDay(addDays(startOfDay(new Date()), 7));
    await fixture.whenStable();
    const late = http.match(() => true);
    expect(late.length).toBe(2);

    fixture.componentInstance.goToday();
    await fixture.whenStable();
    await answer(fixture, { bookings: [[12, 13]], blocks: [[14, 16]] });
    late.filter(r => !r.cancelled).forEach(r => r.flush([]));
    await settle();

    expect(placed(fixture)).toEqual(['12:00+1', '14:00+2']);
    expect(fixture.componentInstance.weekReady()).toBe(true);
  });

  describe('booking dialog', () => {
    beforeEach(startAtSeven);

    async function click(day: Day, time: string, result: unknown = { ok: true, id: 'x' }) {
      const fixture = await render(day);
      const open = vi.spyOn(TestBed.inject(MatDialog), 'open')
        .mockReturnValue({ afterClosed: () => of(result) } as never);
      (fixture.nativeElement as HTMLElement)
        .querySelector<HTMLButtonElement>(`.slot[aria-label$="um ${time}"]`)!.click();
      return open.mock.calls[0][1]!.data as { maxSlots: number };
    }

    it.each([
      ['10:00', 4], // nothing in the way: the configured maximum
      ['12:00', 2], // booked from 14:00
      ['13:00', 1],
      ['16:00', 2], // closing time 18:00
      ['17:00', 1]
    ])('at %s offers at most %i slots', async (time, maxSlots) => {
      expect((await click({ bookings: [[14, 15]] }, time)).maxSlots).toBe(maxSlots);
    });

    it('stops at a block', async () => {
      expect((await click({ blocks: [[11, 12]] }, '10:00')).maxSlots).toBe(1);
    });

    it('refreshes the week after closing without a booking', async () => {
      await click({}, '10:00', null);
      const urls = TestBed.inject(HttpTestingController).match(() => true).map(r => r.request.url);
      expect(urls.map(u => u.split('/api')[1])).toEqual(['/reservations/week', '/court-blocks/week']);
    });
  });
});
