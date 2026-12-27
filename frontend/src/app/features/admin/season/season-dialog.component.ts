import { HttpErrorResponse } from '@angular/common/http';
import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import {
  AbstractControl,
  FormBuilder,
  ReactiveFormsModule,
  ValidationErrors,
  Validators
} from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MAT_DIALOG_DATA, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { firstValueFrom } from 'rxjs';

import { SeasonsApi } from '../../../core/api/seasons.api';
import { ApiError, ValidationFailure } from '../../../core/models/result.model';
import { SeasonDto, SeasonRequest } from '../../../core/models/season.model';
import { fromIsoDate, toIsoDate } from '../../../shared/utils/date-format';

export interface SeasonDialogData {
  /** Season to edit; omitted when creating a new one. */
  season?: SeasonDto;
  /** Pre-fill for a new season. */
  suggestion?: SeasonRequest;
}

@Component({
  selector: 'app-season-dialog',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    MatButtonModule,
    MatDatepickerModule,
    MatDialogModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule
  ],
  templateUrl: './season-dialog.component.html',
  styleUrl: './season-dialog.component.scss'
})
export class SeasonDialogComponent {
  private readonly fb = inject(FormBuilder);
  private readonly api = inject(SeasonsApi);
  private readonly ref = inject(MatDialogRef<SeasonDialogComponent, SeasonDto | null>);
  readonly data = inject<SeasonDialogData>(MAT_DIALOG_DATA);

  readonly submitting = signal(false);
  readonly errorMessage = signal<string | null>(null);
  readonly failures = signal<ValidationFailure[]>([]);

  readonly isEdit = !!this.data.season;
  private readonly initial = this.data.season ?? this.data.suggestion;

  readonly form = this.fb.nonNullable.group(
    {
      name: [this.initial?.name ?? '', [Validators.required, Validators.maxLength(100)]],
      startDate: this.fb.control<Date | null>(
        this.initial ? fromIsoDate(this.initial.startDate) : null,
        Validators.required
      ),
      endDate: this.fb.control<Date | null>(
        this.initial ? fromIsoDate(this.initial.endDate) : null,
        Validators.required
      ),
      openingTime: [this.initial?.openingTime.slice(0, 5) ?? '08:00', Validators.required],
      closingTime: [this.initial?.closingTime.slice(0, 5) ?? '22:00', Validators.required],
      slotDurationMinutes: [
        this.initial?.slotDurationMinutes ?? 60,
        [Validators.required, Validators.min(15), Validators.max(240)]
      ]
    },
    { validators: seasonRangeValidator }
  );

  cancel(): void {
    this.ref.close(null);
  }

  async submit(): Promise<void> {
    if (this.submitting()) return;
    if (this.form.invalid) {
      this.form.markAllAsTouched();
      return;
    }

    this.submitting.set(true);
    this.errorMessage.set(null);
    this.failures.set([]);

    const raw = this.form.getRawValue();
    const request: SeasonRequest = {
      name: raw.name.trim(),
      startDate: toIsoDate(raw.startDate!),
      endDate: toIsoDate(raw.endDate!),
      openingTime: padTime(raw.openingTime),
      closingTime: padTime(raw.closingTime),
      slotDurationMinutes: raw.slotDurationMinutes
    };

    try {
      const season = this.data.season;
      const saved = season
        ? await firstValueFrom(this.api.update(season.id, request))
        : await firstValueFrom(this.api.create(request));
      this.ref.close(saved);
    } catch (err) {
      if (err instanceof HttpErrorResponse && err.status === 400) {
        const failures = extractFailures(err);
        this.failures.set(failures);
        this.errorMessage.set(
          (err.error as ApiError | undefined)?.error
            ?? (failures.length > 0
              ? 'Die Saison konnte nicht gespeichert werden.'
              : 'Speichern fehlgeschlagen.')
        );
      } else {
        this.errorMessage.set(
          'Speichern fehlgeschlagen. Bitte versuche es in einem Moment erneut.'
        );
      }
    } finally {
      this.submitting.set(false);
    }
  }
}

/** Mirrors the backend field rules that span two fields. */
function seasonRangeValidator(group: AbstractControl): ValidationErrors | null {
  const start = group.get('startDate')?.value as Date | null;
  const end = group.get('endDate')?.value as Date | null;
  const opening = group.get('openingTime')?.value as string;
  const closing = group.get('closingTime')?.value as string;

  const errors: ValidationErrors = {};
  if (start && end && end < start) errors['dateOrder'] = true;
  // "HH:mm" strings compare correctly as text.
  if (opening && closing && closing <= opening) errors['timeOrder'] = true;
  return Object.keys(errors).length > 0 ? errors : null;
}

/**
 * The 400 body is either the Result pattern ({ error, failures }, e.g.
 * SEASON_OVERLAP) or ASP.NET's ProblemDetails ({ errors: { field: [msg] } })
 * from FluentValidation. Normalise both into a failure list.
 */
function extractFailures(err: HttpErrorResponse): ValidationFailure[] {
  const body = err.error as (ApiError & { errors?: Record<string, string[]> }) | undefined;
  if (body?.failures?.length) return body.failures;
  return Object.values(body?.errors ?? {})
    .flat()
    .map((message, i) => ({ code: `VALIDATION_${i}`, message }));
}

function padTime(hhmm: string): string {
  // Native <input type="time"> emits "HH:mm"; the backend expects "HH:mm:ss".
  return hhmm.length === 5 ? `${hhmm}:00` : hhmm;
}
