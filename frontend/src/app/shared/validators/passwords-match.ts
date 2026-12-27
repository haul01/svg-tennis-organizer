import { AbstractControl, ValidationErrors } from '@angular/forms';
import { ErrorStateMatcher } from '@angular/material/core';

/** Group validator for forms with "newPassword" and "confirmPassword". */
export function passwordsMatch(group: AbstractControl): ValidationErrors | null {
  const next = group.get('newPassword')?.value;
  const confirm = group.get('confirmPassword')?.value;
  return next && confirm && next !== confirm ? { passwordsMismatch: true } : null;
}

/**
 * For the "repeat password" field. The mismatch is an error of the group, so
 * by default the field counts as valid and Material hides its <mat-error>:
 * the button then does nothing and nobody learns why.
 */
export class PasswordsMismatchMatcher implements ErrorStateMatcher {
  isErrorState(control: AbstractControl | null): boolean {
    return !!control?.touched
      && (control.invalid || !!control.parent?.hasError('passwordsMismatch'));
  }
}
