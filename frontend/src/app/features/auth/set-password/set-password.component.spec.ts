import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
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
