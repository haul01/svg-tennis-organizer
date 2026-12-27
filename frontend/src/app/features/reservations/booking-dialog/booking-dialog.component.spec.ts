import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';

import { BookingDialogComponent, BookingDialogData } from './booking-dialog.component';

describe('BookingDialogComponent durations', () => {
  function open(
    slotMinutes: number, maxSlots: number, startsAt = new Date(2027, 4, 1, 10), minCancellationHours = 0
  ): BookingDialogComponent {
    const data: BookingDialogData = {
      courtId: 1, courtName: 'Platz 1', startsAt, slotMinutes, maxSlots, minCancellationHours,
      guestMembershipPromptText: ''
    };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialogRef, useValue: { close: () => undefined } },
        { provide: MAT_DIALOG_DATA, useValue: data }
      ]
    });
    return TestBed.createComponent(BookingDialogComponent).componentInstance;
  }

  it.each([
    [60, 2, ['1 h', '2 h']],
    [30, 4, ['1 h', '1 h 30 min', '2 h']],
    // The cap allows less than an hour: offer what is possible.
    [30, 1, ['30 min']],
    [15, 2, ['30 min']]
  ])('%i minute slots, at most %i', (slotMinutes, maxSlots, labels) => {
    const dialog = open(slotMinutes, maxSlots);
    expect(dialog.durationOptions().map(o => o.label)).toEqual(labels);
    expect(dialog.durationOptions().map(o => o.slots)).toContain(dialog.slotsCount());
  });

  it.each([
    [-10, 0, true], // the hour is already running
    [30, 0, false],
    [30, 2, true],
    [150, 2, false]
  ])('starting in %i min with a deadline of %i h: too late to cancel = %s', (minutes, hours, late) => {
    const dialog = open(60, 2, new Date(Date.now() + minutes * 60_000), hours);
    expect(dialog.tooLateToCancel).toBe(late);
  });
});
