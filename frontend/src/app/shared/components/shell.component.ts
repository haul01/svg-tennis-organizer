import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';
import { MatToolbarModule } from '@angular/material/toolbar';
import { MatTooltipModule } from '@angular/material/tooltip';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthService } from '../../core/auth/auth.service';

@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    MatButtonModule,
    MatIconModule,
    MatToolbarModule,
    MatTooltipModule,
    RouterLink,
    RouterLinkActive,
    RouterOutlet
  ],
  template: `
    <mat-toolbar color="primary">
      <a routerLink="/reservations" class="brand" aria-label="Startseite">
        <img src="assets/logo.png" alt="SV Gramastetten" class="brand__logo" />
      </a>
      <!-- On phones this becomes a tab bar at the bottom of the screen. -->
      <nav class="nav" aria-label="Hauptmenü">
        <a
          mat-button
          routerLink="/reservations"
          routerLinkActive="active"
          [routerLinkActiveOptions]="{ exact: true }"
        >
          <mat-icon class="nav__icon" fontSet="material-symbols-outlined">calendar_month</mat-icon>
          Platzbelegung
        </a>
        <a mat-button routerLink="/reservations/mine" routerLinkActive="active">
          <mat-icon class="nav__icon" fontSet="material-symbols-outlined">event_available</mat-icon>
          Meine Buchungen
        </a>
        <a mat-button routerLink="/profile" routerLinkActive="active">
          <mat-icon class="nav__icon" fontSet="material-symbols-outlined">person</mat-icon>
          Profil
        </a>
        @if (auth.isAdmin()) {
          <a mat-button routerLink="/admin" routerLinkActive="active">
            <mat-icon class="nav__icon" fontSet="material-symbols-outlined">shield_person</mat-icon>
            Admin
          </a>
        }
      </nav>
      <span class="spacer"></span>
      @if (auth.currentUser(); as user) {
        <a
          mat-icon-button
          routerLink="/profile"
          aria-label="Profil"
          [matTooltip]="user.firstName + ' ' + user.lastName"
        >
          <mat-icon fontSet="material-symbols-outlined">account_circle</mat-icon>
        </a>
      }
      <button
        mat-icon-button
        (click)="auth.logout()"
        aria-label="Abmelden"
        matTooltip="Abmelden"
      >
        <mat-icon fontSet="material-symbols-outlined">logout</mat-icon>
      </button>
    </mat-toolbar>
    <main class="content">
      <router-outlet />
    </main>
  `,
  styles: `
    :host { display: flex; flex-direction: column; min-height: 100vh; }
    .brand { display: inline-flex; align-items: center; margin-right: 2rem; }
    .brand__logo { height: 36px; width: auto; display: block; }
    .nav { display: flex; gap: 0.5rem; }
    .nav a { color: inherit; }
    .nav .active { font-weight: 600; }
    .nav .nav__icon { display: none; }
    .spacer { flex: 1; }
    .content { flex: 1; padding: 1.5rem; }

    /* The bar needs up to 590px in one line; keep 640px in step with the
       snackbar offset in styles.scss. */
    @media (max-width: 640px) {
      .nav {
        position: fixed;
        inset: auto 0 0;
        z-index: 10;
        gap: 0;
        background: var(--tc-surface-container-lowest);
        border-top: 1px solid var(--tc-outline-variant);
      }
      .nav a {
        flex: 1 1 auto;
        flex-direction: column;
        min-width: 0;
        height: 64px;
        padding: 0 4px;
        border-radius: 0;
        font-size: 11px;
        letter-spacing: 0;
        color: var(--tc-on-surface-variant);
      }
      .nav .active { color: var(--tc-deep-navy); }
      .nav .nav__icon {
        display: block;
        margin: 0 0 4px;
        font-size: 24px;
        width: 24px;
        height: 24px;
      }
      .content { padding: 1rem 1rem calc(64px + 1.5rem); }
    }
  `
})
export class ShellComponent {
  readonly auth = inject(AuthService);
}
