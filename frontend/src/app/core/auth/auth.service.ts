import { HttpClient } from '@angular/common/http';
import { computed, inject, Injectable, signal } from '@angular/core';
import { Router } from '@angular/router';
import { Observable, finalize, firstValueFrom, from, map, shareReplay, tap } from 'rxjs';

import { environment } from '../../../environments/environment';
import { AuthResponse } from '../models/auth-response.model';
import { CurrentUser } from '../models/current-user.model';

const ACCESS_KEY = 'tc.accessToken';
const REFRESH_KEY = 'tc.refreshToken';
const REFRESH_LOCK = 'tc.refresh';

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  private readonly baseUrl = `${environment.apiUrl}/auth`;

  private readonly _currentUser = signal<CurrentUser | null>(this.readInitialUser());

  readonly currentUser = this._currentUser.asReadonly();
  readonly isLoggedIn = computed(() => this._currentUser() !== null);
  readonly isAdmin = computed(() => this._currentUser()?.roles.includes('Admin') ?? false);
  readonly isTrainer = computed(() => this._currentUser()?.roles.includes('Trainer') ?? false);

  login(email: string, password: string): Observable<void> {
    return this.http.post<AuthResponse>(`${this.baseUrl}/login`, { email, password }).pipe(
      tap(res => this.persistTokens(res)),
      map(() => void 0)
    );
  }

  /**
   * Public guest self-registration. Body intentionally has no password -
   * the backend creates the account inactive-until-set-password and
   * sends a welcome mail with a set-password token link. Response is
   * always 200 OK regardless of whether the address was new or taken
   * (enumeration protection mirrored from forgot-password).
   */
  register(email: string, firstName: string, lastName: string): Observable<void> {
    return this.http
      .post<{ message: string }>(`${this.baseUrl}/register`, { email, firstName, lastName })
      .pipe(map(() => void 0));
  }

  /**
   * Request a password-reset link. Body is just the email. The backend
   * always answers 200 OK regardless of whether the address exists or is
   * active (enumeration protection), so callers should treat a successful
   * response as "if it existed, a mail is on its way".
   */
  forgotPassword(email: string): Observable<void> {
    return this.http
      .post<{ message: string }>(`${this.baseUrl}/forgot-password`, { email })
      .pipe(map(() => void 0));
  }

  resetPassword(email: string, token: string, newPassword: string): Observable<void> {
    return this.http
      .post<void>(`${this.baseUrl}/reset-password`, { email, token, newPassword })
      .pipe(map(() => void 0));
  }

  private refreshInFlight: Observable<string> | null = null;

  refresh(): Observable<string> {
    // Refresh tokens rotate: the backend revokes the presented token the
    // moment it issues a replacement. If several requests 401 in parallel
    // (the week grid fires ~5 on load) and each fired its own /refresh, only
    // the first would succeed and the rest would hit an already-revoked token
    // and force a logout. Share a single in-flight call so the token is spent
    // exactly once and every caller retries with the same fresh access token.
    if (this.refreshInFlight) return this.refreshInFlight;

    this.refreshInFlight = from(this.rotateTokens()).pipe(
      finalize(() => { this.refreshInFlight = null; }),
      shareReplay(1)
    );
    return this.refreshInFlight;
  }

  /**
   * Spends the stored refresh token. All tabs share it via localStorage, so
   * the same single-use problem exists between tabs (e.g. when the browser
   * restores two of them). A lock makes them take turns, and whoever comes
   * second finds the tokens already renewed and uses those.
   */
  private async rotateTokens(): Promise<string> {
    const presented = localStorage.getItem(REFRESH_KEY);

    const rotate = async (): Promise<string> => {
      const current = localStorage.getItem(REFRESH_KEY);
      if (!current) throw new Error('no_refresh_token');

      const access = this.getAccessToken();
      if (current !== presented && access) {
        this._currentUser.set(decodeUser(access));
        return access;
      }

      const res = await firstValueFrom(
        this.http.post<AuthResponse>(`${this.baseUrl}/refresh`, { refreshToken: current }));
      this.persistTokens(res);
      return res.accessToken;
    };

    // The Web Locks API needs a secure context; without it only the
    // per-tab sharing above applies.
    const locks = (navigator as Partial<Navigator>).locks;
    return locks ? locks.request(REFRESH_LOCK, rotate) : rotate();
  }

  /**
   * Takes over tokens issued outside login/refresh. Changing the password
   * ends every session and hands this device a new one.
   */
  adoptSession(res: AuthResponse): void {
    this.persistTokens(res);
  }

  logout(): void {
    const token = this.getAccessToken();
    if (token) {
      // Fire-and-forget; even if the server call fails the local session ends.
      this.http.post(`${this.baseUrl}/logout`, {}).subscribe({ error: () => void 0 });
    }
    this.clearSession();
    this.router.navigate(['/login']);
  }

  getAccessToken(): string | null {
    return localStorage.getItem(ACCESS_KEY);
  }

  /**
   * Called by the HTTP interceptor when the session cannot be renewed. Keeps
   * the UX quiet and routes back to login without another /logout call.
   */
  forceLogout(): void {
    this.clearSession();
    this.router.navigate(['/login']);
  }

  private persistTokens(res: AuthResponse): void {
    localStorage.setItem(ACCESS_KEY, res.accessToken);
    localStorage.setItem(REFRESH_KEY, res.refreshToken);
    this._currentUser.set(decodeUser(res.accessToken));
  }

  private clearSession(): void {
    localStorage.removeItem(ACCESS_KEY);
    localStorage.removeItem(REFRESH_KEY);
    this._currentUser.set(null);
  }

  /**
   * An expired access token does not end the session: with a refresh token at
   * hand the first API call renews it. If the server refuses, the interceptor
   * sends the member to the login.
   */
  private readInitialUser(): CurrentUser | null {
    const token = localStorage.getItem(ACCESS_KEY);
    if (!token) return null;
    try {
      const payload = decodePayload(token);
      const exp = payload['exp'];
      const expired = typeof exp === 'number' && exp * 1000 <= Date.now();
      if (expired && !localStorage.getItem(REFRESH_KEY)) return null;
      return userFromPayload(payload);
    } catch {
      return null;
    }
  }
}

function decodeUser(accessToken: string): CurrentUser {
  return userFromPayload(decodePayload(accessToken));
}

function decodePayload(token: string): Record<string, unknown> {
  const parts = token.split('.');
  if (parts.length !== 3) throw new Error('Malformed JWT');
  const base64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
  const padded = base64 + '=='.slice(0, (4 - (base64.length % 4)) % 4);
  // atob() yields one character per byte; names with umlauts are UTF-8.
  const bytes = Uint8Array.from(atob(padded), c => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
}

function userFromPayload(payload: Record<string, unknown>): CurrentUser {
  const rawRoles = payload['role'];
  const roles = Array.isArray(rawRoles)
    ? rawRoles.map(String)
    : typeof rawRoles === 'string'
      ? [rawRoles]
      : [];

  return {
    id: String(payload['sub'] ?? ''),
    email: String(payload['email'] ?? ''),
    firstName: String(payload['firstName'] ?? ''),
    lastName: String(payload['lastName'] ?? ''),
    roles
  };
}
