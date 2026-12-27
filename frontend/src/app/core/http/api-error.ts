import { HttpErrorResponse } from '@angular/common/http';

import { ApiError, ValidationFailure } from '../models/result.model';

/**
 * Reasons behind a rejected request, ready to be listed in a form.
 *
 * The API answers 400 in two shapes: the Result pattern
 * ({ error, failures }) for business rules, and ASP.NET's ProblemDetails
 * ({ errors: { field: [message] } }) for input that fails validation. Forms
 * must read both, otherwise the member only sees "could not be saved".
 */
export function validationFailures(err: HttpErrorResponse): ValidationFailure[] {
  const body = err.error as (ApiError & { errors?: Record<string, string[]> }) | null;
  if (body?.failures?.length) {
    // A taken address is reported twice, as e-mail and as user name.
    const messages = body.failures.map(f => f.message);
    return body.failures.filter((f, i) => messages.indexOf(f.message) === i);
  }
  return Object.values(body?.errors ?? {})
    .flat()
    // Templates track by code, so it has to be unique within the list.
    .map((message, i) => ({ code: `VALIDATION_${i}`, message }));
}
