import { HttpErrorResponse } from '@angular/common/http';

import { validationFailures } from './api-error';

const rejected = (error: unknown) => new HttpErrorResponse({ status: 400, error });

describe('validationFailures', () => {
  it('returns business rule failures as they are', () => {
    const failures = [{ code: 'SEASON_OVERLAP', message: 'Überschneidet sich.' }];
    expect(validationFailures(rejected({ error: null, failures }))).toEqual(failures);
  });

  it('collects the messages of all invalid fields', () => {
    const result = validationFailures(rejected({
      title: 'One or more validation errors occurred.',
      errors: { FirstName: ['Vorname fehlt.'], Email: ['E-Mail fehlt.', 'E-Mail ist ungültig.'] }
    }));

    expect(result.map(f => f.message))
      .toEqual(['Vorname fehlt.', 'E-Mail fehlt.', 'E-Mail ist ungültig.']);
    expect(new Set(result.map(f => f.code)).size).toBe(3);
  });

  it('lists the same reason only once', () => {
    const message = 'Diese E-Mail-Adresse wird bereits verwendet.';
    expect(validationFailures(rejected({
      failures: [{ code: 'DuplicateUserName', message }, { code: 'DuplicateEmail', message }]
    }))).toEqual([{ code: 'DuplicateUserName', message }]);
  });

  it('is empty when the response has no body', () => {
    expect(validationFailures(rejected(null))).toEqual([]);
  });
});
