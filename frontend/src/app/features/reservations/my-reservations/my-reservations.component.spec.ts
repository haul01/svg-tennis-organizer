import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';

import { SettingsApi } from '../../../core/api/settings.api';
import { MyReservationDto, ReservationStatus } from '../reservation.model';
import { ReservationsApi } from '../reservations.api';
import { MyReservationsComponent } from './my-reservations.component';

describe('MyReservationsComponent', () => {
  /** A one-hour booking starting in so many minutes. */
  const booking = (id: string, minutes: number): MyReservationDto => ({
    id, courtId: 1, courtName: id,
    startsAt: new Date(Date.now() + minutes * 60_000).toISOString(),
    endsAt: new Date(Date.now() + (minutes + 60) * 60_000).toISOString(),
    status: ReservationStatus.Active, cancelledAt: null, hasGuest: false, guestName: null
  });

  async function open(list: MyReservationDto[], minCancellationHours = 0) {
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: ReservationsApi, useValue: { getMine: () => of(list) } },
        { provide: SettingsApi, useValue: { getPublic: () => of({ minCancellationHours }) } }
      ]
    });
    const fixture = TestBed.createComponent(MyReservationsComponent);
    await fixture.whenStable();
    fixture.detectChanges();
    return { cmp: fixture.componentInstance, page: fixture.nativeElement as HTMLElement };
  }

  it('lists a running booking as current, not as over', async () => {
    const { cmp, page } = await open([booking('over', -61), booking('running', -10), booking('next', 30)]);
    expect(cmp.upcoming().map(r => r.id)).toEqual(['running', 'next']);
    expect(cmp.past().map(r => r.id)).toEqual(['over']);
    expect(page.textContent).toContain('Läuft gerade');
  });

  it('says why a booking cannot be cancelled', async () => {
    const { cmp } = await open([booking('running', -10), booking('soon', 30), booking('later', 90)], 1);
    expect(cmp.upcoming().map(r => r.cancelBlockedReason)).toEqual([
      'Stornierung nach Spielbeginn nicht mehr möglich',
      'Stornierung nur bis 1 Stunde vor Spielbeginn möglich',
      null
    ]);
  });
});
