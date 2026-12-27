import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormBuilder, ReactiveFormsModule, Validators } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { Router, RouterLink } from '@angular/router';

import { AuthService } from '../../../core/auth/auth.service';

@Component({
  selector: 'app-login',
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
  templateUrl: './login.component.html',
  styleUrl: './login.component.scss'
})
export class LoginComponent {
  private readonly fb = inject(FormBuilder);
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);

  readonly form = this.fb.nonNullable.group({
    email: ['', [Validators.required, Validators.email]],
    password: ['', [Validators.required]]
  });

  readonly submitting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly passwordVisible = signal(false);
  readonly currentYear = new Date().getFullYear();

  constructor() {
    // When a session ends while a dialog is open, the dialog would otherwise
    // stay on top of the login form.
    inject(MatDialog).closeAll();
  }

  togglePasswordVisibility(): void {
    this.passwordVisible.update(v => !v);
  }

  async submit(): Promise<void> {
    if (this.submitting() || this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);

    const { email, password } = this.form.getRawValue();
    this.auth.login(email, password).subscribe({
      next: () => {
        this.submitting.set(false);
        this.router.navigate(['/reservations']);
      },
      error: (err: HttpErrorResponse) => {
        this.submitting.set(false);
        this.errorMessage.set(loginErrorMessage(err));
      }
    });
  }
}

/**
 * Only a rejected login may blame the credentials. The text for that comes
 * from the backend and is generic on purpose (enumeration protection).
 */
function loginErrorMessage(err: HttpErrorResponse): string {
  switch (err.status) {
    case 400:
    case 401:
      return err.error?.error ?? 'E-Mail oder Passwort ist falsch.';
    case 429:
      return 'Zu viele Anmeldeversuche. Bitte warte eine Minute und versuche es dann erneut.';
    case 0:
      return 'Der Server ist nicht erreichbar. Bitte prüfe deine Internetverbindung und versuche es erneut.';
    default:
      return 'Die Anmeldung ist im Moment nicht möglich. Bitte versuche es in ein paar Minuten erneut.';
  }
}
