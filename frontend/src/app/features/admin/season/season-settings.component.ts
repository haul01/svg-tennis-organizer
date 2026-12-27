import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { firstValueFrom } from 'rxjs';

import { SeasonsApi } from '../../../core/api/seasons.api';
import { SeasonDto } from '../../../core/models/season.model';
import { formatDate, fromIsoDate } from '../../../shared/utils/date-format';
import {
  SeasonStatus,
  seasonStatus,
  suggestNextSeason
} from '../../../shared/utils/season-utils';
import { SeasonDialogComponent, SeasonDialogData } from './season-dialog.component';

interface SeasonRow {
  season: SeasonDto;
  period: string;
  hours: string;
  status: SeasonStatus;
}

const STATUS_LABELS: Record<SeasonStatus, string> = {
  active: 'Aktiv',
  upcoming: 'Kommend',
  past: 'Vergangen'
};

@Component({
  selector: 'app-season-settings',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './season-settings.component.html',
  styleUrl: './season-settings.component.scss'
})
export class SeasonSettingsComponent {
  private readonly api = inject(SeasonsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  readonly seasons = signal<SeasonDto[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);

  /** Newest first: upcoming and active seasons are the ones admins edit. */
  readonly rows = computed<SeasonRow[]>(() => {
    const today = new Date();
    return [...this.seasons()]
      .sort((a, b) => b.startDate.localeCompare(a.startDate))
      .map(season => ({
        season,
        period: `${formatDate(fromIsoDate(season.startDate))} – ${formatDate(fromIsoDate(season.endDate))}`,
        hours: `${season.openingTime.slice(0, 5)}–${season.closingTime.slice(0, 5)}`,
        status: seasonStatus(season, today)
      }));
  });

  constructor() {
    void this.load();
  }

  statusLabel(status: SeasonStatus): string {
    return STATUS_LABELS[status];
  }

  openCreate(): void {
    this.openDialog(
      { suggestion: suggestNextSeason(this.seasons(), new Date()) },
      saved => `„${saved.name}“ angelegt.`
    );
  }

  openEdit(season: SeasonDto): void {
    this.openDialog({ season }, saved => `„${saved.name}“ gespeichert.`);
  }

  async reload(): Promise<void> {
    await this.load();
  }

  private openDialog(data: SeasonDialogData, message: (saved: SeasonDto) => string): void {
    const ref = this.dialog.open<SeasonDialogComponent, SeasonDialogData, SeasonDto | null>(
      SeasonDialogComponent,
      { data, width: '600px', maxWidth: '95vw', autoFocus: false }
    );
    ref.afterClosed().subscribe(saved => {
      if (saved) {
        this.snackBar.open(message(saved), 'OK', { duration: 4000 });
        void this.load();
      }
    });
  }

  private async load(): Promise<void> {
    this.loading.set(true);
    this.loadFailed.set(false);
    try {
      this.seasons.set(await firstValueFrom(this.api.list()));
    } catch {
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}
