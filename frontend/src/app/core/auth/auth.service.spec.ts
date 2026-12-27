import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { makeJwt, settle } from '../../testing/jwt';
import { AuthService } from './auth.service';

describe('AuthService refresh de-duplication', () => {
  let service: AuthService;
  let httpMock: HttpTestingController;
  const url = `${environment.apiUrl}/auth/refresh`;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } }
      ]
    });
    service = TestBed.inject(AuthService);
    httpMock = TestBed.inject(HttpTestingController);
  });

  afterEach(() => httpMock.verify());

  it('fires a single /refresh for concurrent callers and shares the token', async () => {
    localStorage.setItem('tc.refreshToken', 'rt-1');

    const p1 = firstValueFrom(service.refresh());
    const p2 = firstValueFrom(service.refresh());

    // expectOne throws if there is not exactly one matching request: this is
    // the assertion that the rotating refresh token is only spent once.
    const req = httpMock.expectOne(url);
    req.flush({ accessToken: makeJwt(), refreshToken: 'rt-2' });

    const [a, b] = await Promise.all([p1, p2]);
    expect(a).toBe(b);
  });

  it('allows a new /refresh once the previous one has settled', async () => {
    localStorage.setItem('tc.refreshToken', 'rt-1');

    const p1 = firstValueFrom(service.refresh());
    httpMock.expectOne(url).flush({ accessToken: makeJwt(), refreshToken: 'rt-2' });
    await p1;

    const p2 = firstValueFrom(service.refresh());
    httpMock.expectOne(url).flush({ accessToken: makeJwt(), refreshToken: 'rt-3' });
    await p2;
  });
});

describe('AuthService session start', () => {
  function start(): AuthService {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } }
      ]
    });
    return TestBed.inject(AuthService);
  }

  beforeEach(() => localStorage.clear());

  it('stays signed in with an expired access token and a refresh token', () => {
    localStorage.setItem('tc.accessToken', makeJwt({ expiresInSeconds: -60 }));
    localStorage.setItem('tc.refreshToken', 'rt-1');
    expect(start().isLoggedIn()).toBe(true);
  });

  it('is signed out with an expired access token and nothing to renew it', () => {
    localStorage.setItem('tc.accessToken', makeJwt({ expiresInSeconds: -60 }));
    expect(start().isLoggedIn()).toBe(false);
  });

  it('reads names with umlauts', () => {
    localStorage.setItem('tc.accessToken', makeJwt({ firstName: 'Jürgen Größwang' }));
    expect(start().currentUser()?.firstName).toBe('Jürgen Größwang');
  });
});

describe('AuthService with several tabs', () => {
  // A second tab is simulated through the lock: whatever runs before the
  // callback is what another tab did while this one was waiting.
  let whileWaiting: () => void;

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('tc.accessToken', makeJwt({ expiresInSeconds: -60 }));
    localStorage.setItem('tc.refreshToken', 'rt-1');
    whileWaiting = () => undefined;
    Object.defineProperty(navigator, 'locks', {
      configurable: true,
      value: {
        request: async (_name: string, callback: () => Promise<string>) => {
          whileWaiting();
          return callback();
        }
      }
    });
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: { navigate: () => Promise.resolve(true) } }
      ]
    });
  });

  afterEach(() => {
    delete (navigator as unknown as Record<string, unknown>)['locks'];
  });

  it('uses the tokens another tab renewed instead of spending the old one', async () => {
    const service = TestBed.inject(AuthService);
    const renewed = makeJwt({ firstName: 'Neu' });
    whileWaiting = () => {
      localStorage.setItem('tc.accessToken', renewed);
      localStorage.setItem('tc.refreshToken', 'rt-2');
    };

    expect(await firstValueFrom(service.refresh())).toBe(renewed);
    TestBed.inject(HttpTestingController).verify(); // no /refresh request
    expect(service.currentUser()?.firstName).toBe('Neu');
  });

  it('renews the tokens itself when no other tab did', async () => {
    const service = TestBed.inject(AuthService);
    const renewed = makeJwt();
    const result = firstValueFrom(service.refresh());
    await settle();
    const call = TestBed.inject(HttpTestingController)
      .expectOne(`${environment.apiUrl}/auth/refresh`);
    expect(call.request.body).toEqual({ refreshToken: 'rt-1' });
    call.flush({ accessToken: renewed, refreshToken: 'rt-2' });

    expect(await result).toBe(renewed);
    expect(localStorage.getItem('tc.refreshToken')).toBe('rt-2');
  });
});
