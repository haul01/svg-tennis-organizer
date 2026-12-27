import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { inject } from '@angular/core';
import { catchError, switchMap, throwError } from 'rxjs';

import { AuthService } from './auth.service';

const AUTH_ENDPOINTS = ['/auth/login', '/auth/refresh', '/auth/forgot-password', '/auth/reset-password'];

export const authInterceptor: HttpInterceptorFn = (req, next) => {
  const auth = inject(AuthService);

  // Let login / refresh / password flows through unauthenticated.
  if (AUTH_ENDPOINTS.some(p => req.url.includes(p))) {
    return next(req);
  }

  const token = auth.getAccessToken();
  const authed = token
    ? req.clone({ setHeaders: { Authorization: `Bearer ${token}` } })
    : req;

  return next(authed).pipe(
    catchError((err: HttpErrorResponse) => {
      if (err.status !== 401 || !token) {
        return throwError(() => err);
      }

      // Try one refresh; retry the original request with the new token.
      // catchError sits before switchMap on purpose: it must only see errors
      // of the refresh itself. A 400/409 of the retried request is an ordinary
      // answer for the caller and says nothing about the session.
      return auth.refresh().pipe(
        catchError((refreshErr: unknown) => {
          if (endsSession(refreshErr)) auth.forceLogout();
          return throwError(() => refreshErr);
        }),
        switchMap(newToken =>
          next(req.clone({ setHeaders: { Authorization: `Bearer ${newToken}` } }))
        )
      );
    })
  );
};

/**
 * Only a definitive "no" ends the session: no refresh token left, or the
 * server refused it. Being offline or a 5xx is temporary, so the member stays
 * signed in and can simply try again.
 */
function endsSession(err: unknown): boolean {
  if (!(err instanceof HttpErrorResponse)) return true;
  return err.status === 400 || err.status === 401;
}
