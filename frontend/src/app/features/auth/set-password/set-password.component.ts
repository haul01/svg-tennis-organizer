import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';
import { validationFailures } from '../../../core/http/api-error';
import { PasswordsMismatchMatcher, passwordsMatch } from '../../../shared/validators/passwords-match';

@Component({
  selector: 'app-set-password',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule
  ],
  templateUrl: './set-password.component.html',
  styleUrl: './set-password.component.scss'
})
export class SetPasswordComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly snackBar = inject(MatSnackBar);

  // withComponentInputBinding(): query string params land here. Signal
  // inputs keep missingTokenOrEmail reactive; with plain @Input fields the
  // computed() had no signal dependencies and never re-evaluated.
  readonly email = input('');
  readonly token = input('');

  readonly form = this.fb.nonNullable.group(
    {
      newPassword: ['', [Validators.required, Validators.minLength(6)]],
      confirmPassword: ['', [Validators.required]]
    },
    { validators: passwordsMatch }
  );
  readonly mismatchMatcher = new PasswordsMismatchMatcher();

  readonly submitting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly newPwVisible = signal(false);
  readonly confirmPwVisible = signal(false);
  readonly currentYear = new Date().getFullYear();

  readonly missingTokenOrEmail = computed(() => !this.email() || !this.token());
  private readonly linkRejected = signal(false);
  readonly needsNewLink = computed(() => this.missingTokenOrEmail() || this.linkRejected());

  toggleNewPwVisibility(): void {
    this.newPwVisible.update(v => !v);
  }

  toggleConfirmPwVisibility(): void {
    this.confirmPwVisible.update(v => !v);
  }

  async submit(): Promise<void> {
    if (this.submitting() || this.form.invalid || this.missingTokenOrEmail()) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    this.linkRejected.set(false);

    const { newPassword } = this.form.getRawValue();
    this.auth.resetPassword(this.email(), this.token(), newPassword).subscribe({
      next: () => {
        this.submitting.set(false);
        this.snackBar.open('Passwort gesetzt. Du kannst dich jetzt anmelden.', 'OK', {
          duration: 5000
        });
        this.router.navigate(['/login']);
      },
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        const reason = validationFailures(err)[0]?.message;
        // A 400 that does not complain about the password is about the link.
        this.linkRejected.set(err.status === 400 && !reason);
        this.errorMessage.set(err.status === 400
          ? reason ?? 'Der Link ist ungültig oder abgelaufen. Bitte fordere einen neuen an.'
          : 'Das Passwort konnte nicht gesetzt werden. Bitte versuche es in einem Moment erneut.');
      }
    });
  }
}
