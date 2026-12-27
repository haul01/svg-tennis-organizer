import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { LoginComponent } from './login.component';

describe('LoginComponent error message', () => {
  const WRONG = 'E-Mail oder Passwort ist falsch.';

  async function failWith(status: number, body: object | null = null): Promise<string> {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])]
    });
    const fixture = TestBed.createComponent(LoginComponent);
    fixture.componentInstance.form.setValue({ email: 'a@b.at', password: 'geheim1' });
    await fixture.componentInstance.submit();
    const req = TestBed.inject(HttpTestingController).expectOne(r => r.url.endsWith('/auth/login'));
    if (status === 0) req.error(new ProgressEvent('error'));
    else req.flush(body, { status, statusText: 'x' });
    fixture.detectChanges();
    return (fixture.nativeElement as HTMLElement).querySelector('[role=alert]')!.textContent!;
  }

  it('blames the credentials only when the server rejected them', async () => {
    expect(await failWith(401)).toContain(WRONG);
  });

  it('passes on the text of the server', async () => {
    expect(await failWith(401, { error: 'Login fehlgeschlagen.' })).toContain('Login fehlgeschlagen.');
  });

  it.each([
    [0, 'nicht erreichbar'],
    [429, 'Zu viele Anmeldeversuche'],
    [500, 'im Moment nicht möglich'],
    [502, 'im Moment nicht möglich']
  ])('status %i is not a wrong password', async (status, expected) => {
    const text = await failWith(status);
    expect(text).toContain(expected);
    expect(text).not.toContain(WRONG);
  });
});
