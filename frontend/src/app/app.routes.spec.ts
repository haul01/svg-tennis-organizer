import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { appConfig } from './app.config';
import { makeJwt } from './testing/jwt';

/** The real routes pull in whole pages, the first one takes seconds. */
const LAZY_LOADING = 30_000;

describe('unknown addresses', () => {
  async function open(url: string): Promise<string> {
    TestBed.configureTestingModule({
      providers: [...appConfig.providers, provideHttpClient(), provideHttpClientTesting()]
    });
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl(url);
    return TestBed.inject(Router).url;
  }

  beforeEach(() => {
    localStorage.clear();
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  it.each(['/gibt-es-nicht', '/reservation', '/reservations/x/y', '/admin/dashboard'])(
    '%s leads to the court overview', async url => {
      localStorage.setItem('tc.accessToken', makeJwt());
      localStorage.setItem('tc.refreshToken', 'r');
      expect(await open(url)).toBe('/reservations');
    }, LAZY_LOADING);

  it('leads to the login without a session', async () => {
    expect(await open('/gibt-es-nicht')).toBe('/login');
  }, LAZY_LOADING);
});
