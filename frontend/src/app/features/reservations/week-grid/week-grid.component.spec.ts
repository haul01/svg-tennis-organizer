import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';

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
    /** [from, to] in hours. */
    bookings?: [number, number][];
    blocks?: [number, number][];
    slotMinutes?: number;
  }

  /** Answers everything the grid has requested. Open 10:00-18:00. */
  async function answer(fixture: ComponentFixture<WeekGridComponent>, day: Day): Promise<void> {
    await settle();
    for (const req of TestBed.inject(HttpTestingController).match(() => true)) {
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
});
