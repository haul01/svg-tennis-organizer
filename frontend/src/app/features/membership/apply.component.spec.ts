import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNativeDateAdapter } from '@angular/material/core';
import { of, throwError } from 'rxjs';

import { settle } from '../../testing/jwt';
import { MembershipApplyComponent } from './apply.component';
import { MembershipApplyApi } from './membership-apply.api';

describe('MembershipApplyComponent', () => {
  const apply = vi.fn();
  let fixture: ComponentFixture<MembershipApplyComponent>;
  let page: HTMLElement;

  beforeEach(() => {
    apply.mockReset();
    TestBed.configureTestingModule({
      providers: [provideNativeDateAdapter(), { provide: MembershipApplyApi, useValue: { apply } }]
    });
    fixture = TestBed.createComponent(MembershipApplyComponent);
    page = fixture.nativeElement;
    fixture.componentInstance.form.setValue({
      firstName: 'Anna', lastName: 'Beispiel', street: 'Hauptstraße 1', postalCode: '4201',
      city: 'Gramastetten', birthDate: new Date(1990, 4, 1), phone: '0660 1',
      email: 'anna@b.at', feeTier: 'adult', comment: '', acceptStatutes: true
    });
    fixture.detectChanges();
  });

  async function submit() {
    page.querySelector<HTMLButtonElement>('button[type=submit]')!.click();
    await settle();
    fixture.detectChanges();
  }

  it('reports a failed delivery next to the button and keeps the input', async () => {
    apply.mockReturnValueOnce(throwError(() => new HttpErrorResponse({
      status: 503, error: { error: 'Bitte versuche es in ein paar Minuten noch einmal.' }
    })));

    await submit();

    expect(page.textContent).not.toContain('Vielen Dank');
    const alert = page.querySelector('[role=alert]')!;
    expect(alert.textContent).toContain('Bitte versuche es in ein paar Minuten noch einmal.');
    expect(alert.nextElementSibling).toBe(page.querySelector('button[type=submit]'));
    expect(page.querySelector<HTMLInputElement>('input[formcontrolname=lastName]')!.value).toBe('Beispiel');
  });

  it('says thank you once the club has the application', async () => {
    apply.mockReturnValueOnce(of({ message: 'ok' }));

    await submit();

    expect(page.textContent).toContain('Vielen Dank');
  });
});
