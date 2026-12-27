import { DOCUMENT, Injector, runInInjectionContext } from '@angular/core';
import { NavigationError, Router } from '@angular/router';

import { reloadOnMissingFile } from './reload-on-missing-file';

describe('reloadOnMissingFile', () => {
  function handle(error: unknown, navigated: boolean) {
    const assign = vi.fn();
    const injector = Injector.create({
      providers: [
        { provide: Router, useValue: { navigated } },
        { provide: DOCUMENT, useValue: { location: { assign } } }
      ]
    });
    runInInjectionContext(injector, () =>
      reloadOnMissingFile(new NavigationError(1, '/profile', error)));
    return assign;
  }

  it.each([
    'Failed to fetch dynamically imported module: https://a.at/chunk-ALT.js',
    'error loading dynamically imported module: https://a.at/chunk-ALT.js',
    'Importing a module script failed.',
    "'text/html' is not a valid JavaScript MIME type."
  ])('opens the target in the current version: %s', message => {
    expect(handle(new TypeError(message), true)).toHaveBeenCalledExactlyOnceWith('/profile');
  });

  it('does not reload a page that was just loaded', () => {
    const error = new TypeError('Importing a module script failed.');

    expect(handle(error, false)).not.toHaveBeenCalled();
  });

  it('leaves other errors alone', () => {
    expect(handle(new TypeError('x is undefined'), true)).not.toHaveBeenCalled();
  });
});
