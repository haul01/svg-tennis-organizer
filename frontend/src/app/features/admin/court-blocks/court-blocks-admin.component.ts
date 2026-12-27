import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { format } from 'date-fns';
import { de } from 'date-fns/locale';
import { firstValueFrom } from 'rxjs';

import { CourtBlocksApi } from '../../../core/api/court-blocks.api';
import { CourtsApi } from '../../../core/api/courts.api';
import { SeasonsApi } from '../../../core/api/seasons.api';
import { CourtBlockListItemDto } from '../../../core/models/court-block.model';
import { CourtDto } from '../../../core/models/court.model';
import {
  ConfirmDialogComponent,
  ConfirmDialogData
} from '../../../shared/components/confirm-dialog.component';
import { LoadErrorComponent } from '../../../shared/components/load-error.component';
import { nextSeasonAfter, seasonForDate } from '../../../shared/utils/season-utils';
import {
  CreateBlockDialogComponent,
  CreateBlockDialogData
} from './create-block-dialog.component';

/**
 * What a row belongs to: nothing else, the same date on other courts, or a
 * weekly series. The last two share a seriesId and can be removed together.
 */
type BlockKind = 'single' | 'courts' | 'weekly';

interface BlockRow {
  block: CourtBlockListItemDto;
  date: string;
  timeRange: string;
  kind: BlockKind;
  frequency: string;
  /** Listed dates and courts sharing the seriesId of this row. */
  dates: number;
  courts: number;
}

@Component({
  selector: 'app-court-blocks-admin',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadErrorComponent, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './court-blocks-admin.component.html',
  styleUrl: './court-blocks-admin.component.scss'
})
export class CourtBlocksAdminComponent {
  private readonly api = inject(CourtBlocksApi);
  private readonly courtsApi = inject(CourtsApi);
  private readonly seasonsApi = inject(SeasonsApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  readonly blocks = signal<CourtBlockListItemDto[]>([]);
  readonly courts = signal<CourtDto[]>([]);
  readonly seasonEndDate = signal<string>('');
  readonly loading = signal(true);
  readonly loadFailed = signal(false);

  readonly rows = computed<BlockRow[]>(() => {
    const all = this.blocks();
    const groups = new Map<string, { dates: Set<string>; courts: Set<number> }>();
    for (const b of all) {
      if (!b.seriesId) continue;
      const group = groups.get(b.seriesId) ?? { dates: new Set(), courts: new Set() };
      groups.set(b.seriesId, group);
      group.dates.add(b.startsAt);
      group.courts.add(b.courtId);
    }
    return all.map(b => {
      const group = b.seriesId ? groups.get(b.seriesId) : undefined;
      const dates = group?.dates.size ?? 1;
      const courts = group?.courts.size ?? 1;
      const kind: BlockKind = b.seriesDates > 1 ? 'weekly' : courts > 1 ? 'courts' : 'single';
      return {
        block: b,
        date: format(new Date(b.startsAt), 'EEE, d. MMM yyyy', { locale: de }),
        timeRange: `${format(new Date(b.startsAt), 'HH:mm')} – ${format(new Date(b.endsAt), 'HH:mm')}`,
        kind,
        frequency: (kind === 'weekly' ? `Wöchentlich · ${dateCount(dates)}` : 'Einmalig')
          + (courts > 1 ? ` · ${courts} Plätze` : ''),
        dates,
        courts
      };
    });
  });

  constructor() {
    void this.load();
  }

  async openCreate(): Promise<void> {
    const ref = this.dialog.open<
      CreateBlockDialogComponent, CreateBlockDialogData, boolean
    >(CreateBlockDialogComponent, {
      data: {
        courts: this.courts().filter(c => c.isActive),
        defaultEndDate: this.seasonEndDate()
      },
      width: '560px',
      autoFocus: false
    });
    const created = await firstValueFrom(ref.afterClosed());
    if (created) {
      this.snackBar.open('Platzsperre angelegt.', 'OK', { duration: 3000 });
      void this.load();
    }
  }

  async deleteSingle(row: BlockRow): Promise<void> {
    const confirmed = await firstValueFrom(this.dialog.open<
      ConfirmDialogComponent, ConfirmDialogData, boolean
    >(ConfirmDialogComponent, {
      data: {
        title: 'Sperre entfernen?',
        message: `${row.block.courtName} am ${row.date} ${row.timeRange} wird wieder freigegeben.`,
        confirmLabel: 'Entfernen',
        cancelLabel: 'Abbrechen',
        destructive: true
      },
      width: '440px'
    }).afterClosed());
    if (!confirmed) return;

    try {
      await firstValueFrom(this.api.delete(row.block.id));
      this.snackBar.open('Sperre entfernt.', 'OK', { duration: 3000 });
      void this.load();
    } catch {
      this.snackBar.open('Entfernen fehlgeschlagen.', 'OK', { duration: 4000 });
    }
  }

  /** Removes the weekly series, or the one-off block on all its courts. */
  async deleteGroup(row: BlockRow): Promise<void> {
    if (!row.block.seriesId) return;

    const weekly = row.kind === 'weekly';
    const where = row.courts > 1 ? `${row.courts} Plätzen` : row.block.courtName;

    const confirmed = await firstValueFrom(this.dialog.open<
      ConfirmDialogComponent, ConfirmDialogData, boolean
    >(ConfirmDialogComponent, {
      data: {
        title: weekly ? 'Gesamte Serie entfernen?' : 'Sperre auf allen Plätzen entfernen?',
        message: weekly
          ? `${dateCount(row.dates)} der Serie „${row.block.reason}“ auf ${where} ${row.dates === 1 ? 'wird' : 'werden'} entfernt.`
          : `„${row.block.reason}“ am ${row.date} ${row.timeRange} wird auf ${where} entfernt.`,
        confirmLabel: weekly ? 'Serie entfernen' : 'Überall entfernen',
        cancelLabel: 'Abbrechen',
        destructive: true
      },
      width: '440px'
    }).afterClosed());
    if (!confirmed) return;

    try {
      await firstValueFrom(this.api.deleteSeries(row.block.seriesId));
      this.snackBar.open(weekly ? 'Serie entfernt.' : 'Sperre entfernt.', 'OK', { duration: 3000 });
      void this.load();
    } catch {
      this.snackBar.open('Entfernen fehlgeschlagen.', 'OK', { duration: 4000 });
    }
  }

  async load(): Promise<void> {
    this.loading.set(true);
    this.loadFailed.set(false);
    try {
      const [blocks, courts, seasons] = await Promise.all([
        firstValueFrom(this.api.list()),
        firstValueFrom(this.courtsApi.list(true)),
        // Only a default value in the dialog depends on the seasons.
        firstValueFrom(this.seasonsApi.list()).catch(() => [])
      ]);
      this.blocks.set(blocks);
      this.courts.set(courts);
      // Default end for weekly series: the running season, or - during the
      // winter break - the season being prepared.
      const today = new Date();
      const season = seasonForDate(seasons, today) ?? nextSeasonAfter(seasons, today);
      this.seasonEndDate.set(season?.endDate ?? '');
    } catch {
      this.loadFailed.set(true);
    } finally {
      this.loading.set(false);
    }
  }
}

function dateCount(dates: number): string {
  return dates === 1 ? '1 Termin' : `${dates} Termine`;
}
