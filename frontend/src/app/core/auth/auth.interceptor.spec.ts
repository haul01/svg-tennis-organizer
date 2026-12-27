import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';

import { makeJwt, settle } from '../../testing/jwt';
import { authInterceptor } from './auth.interceptor';
import { AuthService } from './auth.service';

describe('authInterceptor', () => {
  let http: HttpTestingController;
  let auth: AuthService;
  let visited: unknown[];

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('tc.accessToken', makeJwt());
    localStorage.setItem('tc.refreshToken', 'rt-1');
    visited = [];
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([authInterceptor])),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: (c: unknown[]) => { visited.push(c[0]); } } }
      ]
    });
    http = TestBed.inject(HttpTestingController);
    auth = TestBed.inject(AuthService);
  });

  /** Sends a booking whose access token has expired; returns the seen outcome. */
  function book(): { status?: number; ok?: boolean } {
    const seen: { status?: number; ok?: boolean } = {};
    TestBed.inject(HttpClient).post('/api/reservations', {}).subscribe({
      next: () => { seen.ok = true; },
      error: e => { seen.status = e.status; }
    });
    http.expectOne('/api/reservations').flush(null, { status: 401, statusText: 'Unauthorized' });
    return seen;
  }

  const refreshCall = () => http.expectOne(r => r.url.endsWith('/auth/refresh'));

  it('repeats the request with the renewed token', async () => {
    const seen = book();
    const renewed = makeJwt();
    refreshCall().flush({ accessToken: renewed, refreshToken: 'rt-2' });
    await settle();
    const retry = http.expectOne('/api/reservations');
    expect(retry.request.headers.get('Authorization')).toBe(`Bearer ${renewed}`);
    retry.flush({ id: '1' });

    expect(seen.ok).toBe(true);
    expect(auth.isLoggedIn()).toBe(true);
  });

  for (const [status, statusText] of [
    [409, 'Conflict'], [400, 'Bad Request'], [500, 'Server Error']
  ] as const) {
    it(`keeps the session when the repeated request answers ${status}`, async () => {
      const seen = book();
      refreshCall().flush({ accessToken: makeJwt(), refreshToken: 'rt-2' });
      await settle();
      http.expectOne('/api/reservations').flush({ error: 'belegt' }, { status, statusText });

      expect(seen.status).toBe(status);
      expect(auth.isLoggedIn()).toBe(true);
      expect(localStorage.getItem('tc.refreshToken')).toBe('rt-2');
      expect(visited).toEqual([]);
    });
  }

  it('keeps the session when the refresh fails for lack of a connection', async () => {
    const seen = book();
    refreshCall().error(new ProgressEvent('offline'));
    await settle();

    expect(seen.status).toBe(0);
    expect(auth.isLoggedIn()).toBe(true);
    expect(localStorage.getItem('tc.refreshToken')).toBe('rt-1');
  });

  it('keeps the session when the server fails during the refresh', async () => {
    book();
    refreshCall().flush(null, { status: 503, statusText: 'Unavailable' });
    await settle();

    expect(auth.isLoggedIn()).toBe(true);
  });

  it('ends the session when the server refuses the refresh token', async () => {
    const seen = book();
    refreshCall().flush(null, { status: 401, statusText: 'Unauthorized' });
    await settle();

    expect(seen.status).toBe(401);
    expect(auth.isLoggedIn()).toBe(false);
    expect(localStorage.getItem('tc.refreshToken')).toBeNull();
    expect(visited).toEqual(['/login']);
  });

  it('ends the session when there is no refresh token', async () => {
    localStorage.removeItem('tc.refreshToken');
    book();
    await settle();

    expect(auth.isLoggedIn()).toBe(false);
    expect(visited).toEqual(['/login']);
  });
});
