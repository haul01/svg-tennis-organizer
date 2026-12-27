import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { MAT_DIALOG_DATA, MatDialog, MatDialogRef } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { of } from 'rxjs';

import { CourtDto } from '../../../core/models/court.model';
import { settle } from '../../../testing/jwt';
import { CourtDialogComponent } from './court-dialog.component';
import { CourtsAdminComponent } from './courts-admin.component';

const court: CourtDto = {
  id: 3, name: 'Platz 3', displayOrder: 3, isActive: true, isGuestBookable: false
};
const REASON = 'Auf diesem Platz sind noch 2 Buchungen eingetragen.';

describe('deactivating a court that still has bookings', () => {
  let http: HttpTestingController;
  let dialog: { open: ReturnType<typeof vi.fn> };
  let snackBar: { open: ReturnType<typeof vi.fn> };
  let dialogRef: { close: ReturnType<typeof vi.fn> };

  function setUp(adminAgrees: boolean): void {
    dialog = { open: vi.fn(() => ({ afterClosed: () => of(adminAgrees) })) };
    snackBar = { open: vi.fn() };
    dialogRef = { close: vi.fn() };
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: MatDialog, useValue: dialog },
        { provide: MatSnackBar, useValue: snackBar },
        { provide: MatDialogRef, useValue: dialogRef },
        { provide: MAT_DIALOG_DATA, useValue: { court } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
  }

  /** Answers the first attempt like the API does and returns its body. */
  async function refuseFirstAttempt(): Promise<unknown> {
    const first = http.expectOne(r => r.method === 'PUT');
    first.flush({ error: REASON }, { status: 409, statusText: 'Conflict' });
    await settle();
    return first.request.body;
  }

  it('list: cancels the bookings once the admin agrees', async () => {
    setUp(true);
    const list = TestBed.createComponent(CourtsAdminComponent).componentInstance;
    http.expectOne(r => r.method === 'GET').flush([court]);

    const done = list.toggleActive(court);
    expect(await refuseFirstAttempt()).not.toHaveProperty('forceCancelConflicts');
    expect(dialog.open.mock.calls[0][1].data.message).toContain(REASON);
    const second = http.expectOne(r => r.method === 'PUT');
    expect(second.request.body).toMatchObject({ isActive: false, forceCancelConflicts: true });
    second.flush({ ...court, isActive: false });
    await settle();
    http.expectOne(r => r.method === 'GET').flush([{ ...court, isActive: false }]);
    await done;

    expect(snackBar.open.mock.calls[0][0]).toBe('Platz deaktiviert.');
  });

  it('list: changes nothing if the admin declines', async () => {
    setUp(false);
    const list = TestBed.createComponent(CourtsAdminComponent).componentInstance;
    http.expectOne(r => r.method === 'GET').flush([court]);

    const done = list.toggleActive(court);
    await refuseFirstAttempt();
    await done;

    http.verify();
    expect(snackBar.open).not.toHaveBeenCalled();
    expect(list.toggling()).toBeNull();
  });

  it.each([true, false])('edit form: admin agrees = %s', async agrees => {
    setUp(agrees);
    const fixture = TestBed.createComponent(CourtDialogComponent);
    // MatDialogModule gives the component a MatDialog of its own.
    vi.spyOn(fixture.debugElement.injector.get(MatDialog), 'open')
      .mockImplementation(dialog.open as unknown as MatDialog['open']);
    const form = fixture.componentInstance;
    form.form.patchValue({ isActive: false });

    const done = form.submit();
    await refuseFirstAttempt();
    if (agrees) http.expectOne(r => r.method === 'PUT').flush({ ...court, isActive: false });
    await done;

    http.verify();
    expect(dialogRef.close).toHaveBeenCalledTimes(agrees ? 1 : 0);
    expect(form.errorMessage()).toBeNull();
    expect(form.submitting()).toBe(false);
  });
});
