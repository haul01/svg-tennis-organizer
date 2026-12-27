import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting, TestRequest } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';

import { appConfig } from './app.config';
import { CourtDialogComponent } from './features/admin/courts/court-dialog.component';
import { CreateBlockDialogComponent } from './features/admin/court-blocks/create-block-dialog.component';
import { CreateMemberDialogComponent } from './features/admin/members/create-member-dialog.component';
import { MemberEditComponent } from './features/admin/members/member-edit.component';
import { SeasonDialogComponent } from './features/admin/season/season-dialog.component';
import { BookingRulesComponent } from './features/admin/settings/booking-rules.component';
import { RegisterComponent } from './features/auth/register/register.component';
import { MembershipApplyComponent } from './features/membership/apply.component';
import { ChangePasswordDialogComponent } from './features/profile/change-password-dialog.component';
import { ProfileComponent } from './features/profile/profile.component';
import { settle } from './testing/jwt';

// Input the browser lets through but the API rejects: every form has to show
// the reason the server gives, not just "could not be saved".
describe('forms show why the server rejected the input', () => {
  const REASON = 'Konkrete Meldung vom Server.';
  const problem = {
    title: 'One or more validation errors occurred.', status: 400, errors: { Feld: [REASON] }
  };

  interface Form {
    submit?: () => Promise<void> | void;
    save?: () => Promise<void>;
  }

  async function rejectedText<T extends Form>(
    type: Type<T>,
    fill: (c: T) => void,
    opts: { data?: unknown; load?: (r: TestRequest) => void; inputs?: Record<string, unknown> } = {}
  ): Promise<string> {
    TestBed.configureTestingModule({
      providers: [
        ...appConfig.providers,
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatDialogRef, useValue: { close: () => undefined } },
        { provide: MAT_DIALOG_DATA, useValue: opts.data ?? {} }
      ]
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(type);
    for (const [name, value] of Object.entries(opts.inputs ?? {})) {
      fixture.componentRef.setInput(name, value);
    }
    fixture.detectChanges();
    await settle();
    if (opts.load) http.match(() => true).forEach(opts.load);
    await fixture.whenStable();

    const form = fixture.componentInstance;
    fill(form);
    const done = (form.submit ?? form.save)!.call(form);
    await settle();
    http.expectOne(r => r.method !== 'GET')
      .flush(problem, { status: 400, statusText: 'Bad Request' });
    await done;
    fixture.detectChanges();
    return fixture.nativeElement.textContent as string;
  }

  const member = {
    id: '1', email: 'a@b.at', firstName: 'A', lastName: 'B', role: 'Member', roles: ['Member'],
    isActive: true, createdAt: '2026-01-01T00:00:00Z'
  };

  it('court', async () => {
    expect(await rejectedText(CourtDialogComponent, c => c.form.patchValue({ name: '   ' })))
      .toContain(REASON);
  });

  it('new member', async () => {
    expect(await rejectedText(CreateMemberDialogComponent,
      c => c.form.patchValue({ firstName: '  ', lastName: 'B', email: 'a@b.at' })))
      .toContain(REASON);
  });

  it('existing member', async () => {
    expect(await rejectedText(MemberEditComponent, c => c.form.patchValue({ firstName: '  ' }),
      { inputs: { id: '1' }, load: r => r.flush(member) })).toContain(REASON);
  });

  it('password', async () => {
    expect(await rejectedText(ChangePasswordDialogComponent, c => c.form.setValue(
      { currentPassword: 'geheim1', newPassword: 'geheim1', confirmPassword: 'geheim1' })))
      .toContain(REASON);
  });

  it('profile', async () => {
    expect(await rejectedText(ProfileComponent,
      c => c.form.setValue({ firstName: '  ', lastName: 'B' }),
      { load: r => r.flush(member) })).toContain(REASON);
  });

  it('booking rules', async () => {
    expect(await rejectedText(BookingRulesComponent,
      c => c.form.patchValue({ guestMembershipPromptText: '  ' }),
      { load: r => r.flush({
        maxAdvanceBookingDays: 7, minCancellationHours: 2, maxOpenReservationsPerMember: 2,
        maxSlotsPerBooking: 4, guestMembershipPromptText: 'x' }) })).toContain(REASON);
  });

  it('court block', async () => {
    expect(await rejectedText(CreateBlockDialogComponent, c => c.form.patchValue(
      { date: new Date(2027, 4, 1), startTime: '10:00', endTime: '09:00', reason: 'x' }),
      { data: { courts: [
        { id: 1, name: 'Platz 1', displayOrder: 1, isActive: true, isGuestBookable: false }] } }))
      .toContain(REASON);
  });

  it('season', async () => {
    expect(await rejectedText(SeasonDialogComponent, c => c.form.patchValue(
      { name: '  ', startDate: new Date(2027, 3, 1), endDate: new Date(2027, 9, 31) })))
      .toContain(REASON);
  });

  it('registration', async () => {
    expect(await rejectedText(RegisterComponent,
      c => c.form.setValue({ email: 'a@b.at', firstName: 'A', lastName: 'B' })))
      .toContain(REASON);
  });

  it('membership application', async () => {
    expect(await rejectedText(MembershipApplyComponent, c => {
      c.form.patchValue({ firstName: 'A', lastName: 'B', street: 'S', postalCode: '1', city: 'C',
        birthDate: new Date(2099, 0, 1), phone: '1', email: 'a@b.at', acceptStatutes: true });
      c.selectFeeTier(c.feeOptions[0].value);
    })).toContain(REASON);
  });
});
