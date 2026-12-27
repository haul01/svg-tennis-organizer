import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { SetPasswordComponent } from './set-password.component';

// Exercises the real router so the query string -> signal input binding
// (withComponentInputBinding) is covered end to end.
describe('SetPasswordComponent query-param binding', () => {
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter(
          [{ path: 'set-password', component: SetPasswordComponent }],
          withComponentInputBinding()
        )
      ]
    });
    harness = await RouterTestingHarness.create();
  });

  it('binds email and token from the query string', async () => {
    const cmp = await harness.navigateByUrl(
      '/set-password?email=anna%40club.at&token=abc',
      SetPasswordComponent
    );
    harness.detectChanges();

    expect(cmp.email()).toBe('anna@club.at');
    expect(cmp.token()).toBe('abc');
    expect(cmp.missingTokenOrEmail()).toBe(false);
    expect(harness.routeNativeElement?.textContent).toContain('Konto: anna@club.at');
  });

  it('flags a link without token as incomplete', async () => {
    const cmp = await harness.navigateByUrl('/set-password?email=anna%40club.at', SetPasswordComponent);

    expect(cmp.missingTokenOrEmail()).toBe(true);
    harness.detectChanges();
    expect(newLink()?.getAttribute('href')).toBe('/forgot-password');
  });

  const newLink = () => [...harness.routeNativeElement!.querySelectorAll('a')]
    .find(a => a.textContent!.includes('Neuen Link anfordern'));

  it.each<[string, number, object, string, boolean]>([
    ['an expired link', 400, { error: 'Der Link ist abgelaufen.', failures: null }, 'ungültig oder abgelaufen', true],
    ['a rejected password', 400, { error: null, failures: [{ code: 'X', message: 'Zu kurz.' }] }, 'Zu kurz.', false],
    ['a server error', 500, {}, 'in einem Moment erneut', false]
  ])('after %s offers a new link only if that helps', async (_case, status, body, message, offered) => {
    const cmp = await harness.navigateByUrl('/set-password?email=anna%40club.at&token=abc', SetPasswordComponent);
    harness.detectChanges();
    expect(newLink()).toBeUndefined();

    cmp.form.setValue({ newPassword: 'geheim1', confirmPassword: 'geheim1' });
    void cmp.submit();
    TestBed.inject(HttpTestingController)
      .expectOne(r => r.url.endsWith('/auth/reset-password'))
      .flush(body, { status, statusText: 'x' });
    harness.detectChanges();

    expect(harness.routeNativeElement!.querySelector('[role=alert]')?.textContent).toContain(message);
    expect(!!newLink()).toBe(offered);
  });

  it('re-evaluates when the query string changes on the same instance', async () => {
    const first = await harness.navigateByUrl('/set-password', SetPasswordComponent);
    expect(first.missingTokenOrEmail()).toBe(true);

    const second = await harness.navigateByUrl(
      '/set-password?email=anna%40club.at&token=abc',
      SetPasswordComponent
    );

    // A query-only change reuses the component; the computed must follow.
    expect(second).toBe(first);
    expect(second.missingTokenOrEmail()).toBe(false);
  });
});
