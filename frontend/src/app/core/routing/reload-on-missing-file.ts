import { DOCUMENT, inject } from '@angular/core';
import { NavigationError, Router } from '@angular/router';

/** How Chrome, Firefox and Safari report a lazy-loaded file that is gone. */
const MISSING_FILE =
  /dynamically imported module|importing a module script failed|javascript mime type/i;

/**
 * After a deploy an open tab still asks for the files of its old version, so
 * clicks in the menu did nothing. A full page load of the target fetches the
 * current version.
 */
export function reloadOnMissingFile(event: NavigationError): void {
  // Before the first successful navigation the page has just been loaded;
  // loading it once more would only repeat the error, over and over.
  if (inject(Router).navigated && MISSING_FILE.test(String(event.error))) {
    inject(DOCUMENT).location.assign(event.url);
  }
}
