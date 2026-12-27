import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { MatDialogRef } from '@angular/material/dialog';
import { provideRouter } from '@angular/router';

import { SetPasswordComponent } from '../../features/auth/set-password/set-password.component';
import { ChangePasswordDialogComponent } from '../../features/profile/change-password-dialog.component';

// Both forms used to swallow the click: the text sat in the template, but
// Material never displayed it. So look at the rendered page, not at the form.
describe.each<[string, Type<{ submit(): Promise<void> }>, Record<string, string>]>([
  ['set-password page', SetPasswordComponent, { email: 'a@b.at', token: 't' }],
  ['change-password dialog', ChangePasswordDialogComponent, {}]
])('%s', (_, type, inputs) => {
  const MISMATCH = 'Die Passwörter stimmen nicht überein.';

  function open() {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: MatDialogRef, useValue: { close: () => undefined } }
      ]
    });
    const fixture = TestBed.createComponent(type);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const errors = () => {
      fixture.detectChanges();
      return [...page.querySelectorAll('mat-error')].map(e => e.textContent!.trim());
    };
    const fill = (name: string, value: string) => {
      const input = page.querySelector<HTMLInputElement>(`input[formcontrolname=${name}]`);
      if (!input) return;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    return { fixture, fill, errors };
  }

  it('says so when the passwords differ, and clears it once they match', async () => {
    const { fixture, fill, errors } = open();
    fill('currentPassword', 'geheim0');
    fill('newPassword', 'geheim1');
    fill('confirmPassword', 'geheim2');
    expect(errors()).toEqual([]); // not while still typing

    await fixture.componentInstance.submit();
    expect(errors()).toEqual([MISMATCH]);
    TestBed.inject(HttpTestingController).expectNone(() => true);

    // Correcting the first field has to clear the message at the second one.
    fill('newPassword', 'geheim2');
    expect(errors()).toEqual([]);
  });

  it('asks for the repetition when it is missing', async () => {
    const { fixture, fill, errors } = open();
    fill('currentPassword', 'geheim0');
    fill('newPassword', 'geheim1');
    await fixture.componentInstance.submit();
    expect(errors()).toEqual([expect.stringMatching(/^Bitte das .*Passwort wiederholen\.$/)]);
  });
});
