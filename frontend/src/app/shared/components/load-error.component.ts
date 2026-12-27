import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatIconModule } from '@angular/material/icon';

/**
 * Shown in place of a list that could not be loaded. Without it the page
 * falls through to its empty state and claims there is no data.
 */
@Component({
  selector: 'app-load-error',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule],
  host: { role: 'alert' },
  template: `
    <mat-icon fontSet="material-symbols-outlined">cloud_off</mat-icon>
    <p>{{ message() }} Bitte versuche es in einem Moment erneut.</p>
    <button mat-stroked-button type="button" (click)="retry.emit()">Erneut versuchen</button>
  `,
  styles: `
    @use '../../../styles/tokens' as *;

    :host {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: var(--tc-space-sm);
      padding: var(--tc-space-xl) var(--tc-space-md);
      text-align: center;
      background: var(--tc-surface-container-lowest);
      border: 1px dashed var(--tc-outline-variant);
      border-radius: var(--tc-radius-xl);
      color: var(--tc-on-surface-variant);
    }

    mat-icon { font-size: 40px; width: 40px; height: 40px; }
    p { @include tc-body-md; margin: 0; }
  `
})
export class LoadErrorComponent {
  /** What failed, as a full sentence: "Die Plätze konnten nicht geladen werden." */
  readonly message = input.required<string>();
  readonly retry = output<void>();
}
