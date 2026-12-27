import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideNativeDateAdapter } from '@angular/material/core';

import { SeasonDialogComponent } from './season-dialog.component';

describe('SeasonDialogComponent', () => {
  it.each([
    ['08:00', '09:00', 60, null],
    ['08:00', '08:30', 60, 'noSlot'],
    ['10:00', '08:00', 60, 'timeOrder']
  ])('%s to %s with %i minute slots', (openingTime, closingTime, slotDurationMinutes, error) => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideNativeDateAdapter(),
        { provide: MatDialogRef, useValue: { close: () => undefined } },
        { provide: MAT_DIALOG_DATA, useValue: {} }
      ]
    });
    const { form } = TestBed.createComponent(SeasonDialogComponent).componentInstance;
    form.patchValue({ openingTime, closingTime, slotDurationMinutes });
    expect(Object.keys(form.errors ?? {})).toEqual(error ? [error] : []);
  });
});
