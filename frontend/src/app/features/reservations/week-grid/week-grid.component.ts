import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  signal,
  untracked,
  viewChildren
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatDialog } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { addDays, endOfDay, format, isSameDay, startOfDay, startOfWeek } from 'date-fns';
import { de } from 'date-fns/locale';
import { firstValueFrom } from 'rxjs';

import { AuthService } from '../../../core/auth/auth.service';
import {
  ConfirmDialogComponent,
  ConfirmDialogData
} from '../../../shared/components/confirm-dialog.component';
import { LoadErrorComponent } from '../../../shared/components/load-error.component';

import { CourtBlocksApi } from '../../../core/api/court-blocks.api';
import { CourtsApi } from '../../../core/api/courts.api';
import { SeasonsApi } from '../../../core/api/seasons.api';
import { SettingsApi } from '../../../core/api/settings.api';
import { CourtBlockDto } from '../../../core/models/court-block.model';
import { CourtDto } from '../../../core/models/court.model';
import { SeasonDto } from '../../../core/models/season.model';
import { PublicSettingsDto } from '../../../core/models/settings.model';
import { formatDayDate, fromIsoDate, relativeDayPhrase } from '../../../shared/utils/date-format';
import { nextSeasonAfter, seasonForDate } from '../../../shared/utils/season-utils';
import {
  BookingDialogComponent,
  BookingDialogData,
  BookingDialogResult
} from '../booking-dialog/booking-dialog.component';
import { WeekReservationDto } from '../reservation.model';
import { ReservationsService } from '../reservations.service';

// Two-layer grid model.
//
// Layer 1 (slot grid): one SlotCell per (slot row x court). Knows only
// time-based state - is the slot in the past or open for booking?
// Reservations and blocks are NOT considered here, except that no slot is
// called free before they have arrived.
//
// Layer 2 (booking tiles): one BookingTile per reservation/block,
// placed in the same CSS-grid container via grid-row span. Tiles sit
// on top of the slot layer (z-index) and visually cover the slots
// underneath, so multi-slot bookings appear as one continuous block.

// 'closed' marks rows outside the opening hours. They only exist to give a
// place to bookings made before the hours were shortened.
type SlotState = 'free' | 'past' | 'guest-blocked' | 'closed' | 'loading';

interface SlotCell {
  state: SlotState;
  startsAt: Date;
  endsAt: Date;
  courtId: number;
}

type TileState = 'mine' | 'busy' | 'blocked';

interface BookingTile {
  state: TileState;
  /** 0-based slot index where the tile starts. */
  rowStart: number;
  /** Number of slot rows the tile covers. */
  rowSpan: number;
  /** 0-based court column index. */
  courtCol: number;
  courtId: number;
  /** Real booking/block start, used for the label time range. */
  startsAt: Date;
  /** Real booking/block end. */
  endsAt: Date;
  reservation?: WeekReservationDto;
  blockReason?: string;
}

@Component({
  selector: 'app-week-grid',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [LoadErrorComponent, MatButtonModule, MatIconModule, MatProgressSpinnerModule],
  templateUrl: './week-grid.component.html',
  styleUrl: './week-grid.component.scss'
})
export class WeekGridComponent {
  private readonly reservations = inject(ReservationsService);
  private readonly courtsApi = inject(CourtsApi);
  private readonly seasonsApi = inject(SeasonsApi);
  private readonly blocksApi = inject(CourtBlocksApi);
  private readonly settingsApi = inject(SettingsApi);
  private readonly snackBar = inject(MatSnackBar);
  private readonly dialog = inject(MatDialog);
  private readonly auth = inject(AuthService);

  // State
  readonly courts = signal<CourtDto[]>([]);
  private readonly seasons = signal<SeasonDto[]>([]);
  readonly settings = signal<PublicSettingsDto | null>(null);
  readonly blocks = signal<CourtBlockDto[]>([]);
  readonly bootstrapping = signal(true);
  /** Courts, seasons or settings could not be loaded. */
  readonly loadFailed = signal(false);
  readonly selectedDate = signal<Date>(startOfDay(new Date()));

  /** Monday the loaded blocks belong to; null while there are none. */
  private readonly blocksWeekMs = signal<number | null>(null);
  private readonly blocksFailed = signal(false);
  /** Number of the latest blocks request; answers to older ones are dropped. */
  private blocksRequest = 0;

  /**
   * Season of the selected day - the same rule the backend applies to a
   * booking, so the first days of an upcoming season are already bookable.
   */
  readonly season = computed(() => seasonForDate(this.seasons(), this.selectedDate()));

  /** Empty-state text for a day outside every season. */
  readonly noSeasonMessage = computed(() => {
    const day = this.selectedDate();
    const when = relativeDayPhrase(day); // "Heute" / "Morgen" / "Am Di, 29.12.2026"
    const next = nextSeasonAfter(this.seasons(), day);
    return next
      ? `Saison startet am ${formatDayDate(fromIsoDate(next.startDate))}. ${when} sind keine Buchungen möglich.`
      : `${when} ist keine Saison eingerichtet. Buchungen sind nicht möglich.`;
  });

  // Expose service signals to the template
  readonly weekReservations = this.reservations.weekReservations;

  /**
   * Bookings and blocks of the shown week are both here. Anything less must
   * not be drawn as "Frei": members would try to book taken courts.
   */
  readonly weekReady = computed(() => {
    const week = this.selectedWeekStartMs();
    return this.reservations.weekLoaded()
      && this.reservations.weekStart()?.getTime() === week
      && this.blocksWeekMs() === week;
  });
  readonly weekFailed = computed(() => this.reservations.weekFailed() || this.blocksFailed());

  readonly isGuest = computed(() =>
    this.auth.currentUser()?.roles.includes('Guest') ?? false);

  // Derived
  /**
   * Rolling day strip starting at today: today + N forward days, where
   * N = MaxAdvanceBookingDays. Matches the backend rule: the latest
   * bookable StartsAt is now + MaxAdvanceBookingDays.
   */
  readonly visibleDays = computed<Date[]>(() => {
    const today = startOfDay(new Date());
    const max = this.settings()?.maxAdvanceBookingDays ?? 7;
    const count = Math.max(1, max + 1);
    return Array.from({ length: count }, (_, i) => addDays(today, i));
  });

  readonly selectedDayIndex = computed<number>(() => {
    const sel = this.selectedDate().getTime();
    const idx = this.visibleDays().findIndex(d => d.getTime() === sel);
    return idx >= 0 ? idx : 0;
  });

  readonly selectedDateLabel = computed(() => {
    const d = this.selectedDate();
    const today = startOfDay(new Date());
    const prefix = isSameDay(d, today)
      ? 'Heute, '
      : isSameDay(d, addDays(today, 1))
        ? 'Morgen, '
        : '';
    return prefix + format(d, "EEEE, d. MMMM yyyy", { locale: de });
  });

  /** Comma-separated names of guest-bookable courts, for the guest info banner. */
  readonly guestBookableCourtNames = computed<string>(() =>
    this.courts().filter(c => c.isGuestBookable).map(c => c.name).join(', '));

  readonly hasGuestBookableCourts = computed(() =>
    this.courts().some(c => c.isGuestBookable));

  private readonly openSlots = computed<string[]>(() => {
    const s = this.season();
    if (!s) return [];
    return buildSlotLabels(s.openingTime, s.closingTime, s.slotDurationMinutes);
  });

  /**
   * Row labels: the opening hours, extended up and down as far as needed to
   * show every booking of the day. Bookings survive a change of the opening
   * hours, so they can lie outside of them.
   */
  readonly timeSlots = computed<string[]>(() => {
    const open = this.openSlots();
    const season = this.season();
    if (!season || open.length === 0) return open;

    const step = season.slotDurationMinutes;
    const dayStart = startOfDay(this.selectedDate());
    const dayEnd = endOfDay(dayStart);
    const onDay = this.weekReservations()
      .map(r => ({ starts: new Date(r.startsAt), ends: new Date(r.endsAt) }))
      .filter(r => r.starts < dayEnd && r.ends > dayStart);

    let first = toMinutes(open[0]);
    let end = toMinutes(open[open.length - 1]) + step;
    const before: string[] = [];
    const after: string[] = [];
    for (const r of onDay) {
      const from = r.starts <= dayStart ? 0 : minutesOfDay(r.starts);
      const to = r.ends >= dayEnd ? MINUTES_PER_DAY : minutesOfDay(r.ends);
      while (first > from && first - step >= 0) {
        first -= step;
        before.unshift(toLabel(first));
      }
      while (end < to && end < MINUTES_PER_DAY) {
        after.push(toLabel(end));
        end += step;
      }
    }
    return [...before, ...open, ...after];
  });

  /** Slot-state grid per (row x court). Booking-agnostic. */
  readonly grid = computed<SlotCell[][]>(() => {
    const season = this.season();
    const courts = this.courts();
    if (!season || courts.length === 0) return [];

    const day = this.selectedDate();
    const now = new Date();
    const labels = this.timeSlots();
    const open = new Set(this.openSlots());
    const slotMinutes = season.slotDurationMinutes;
    const guest = this.isGuest();
    const ready = this.weekReady();

    return labels.map(label => {
      const [h, m] = label.split(':').map(Number);
      const rowStart = new Date(day);
      rowStart.setHours(h, m, 0, 0);
      const rowEnd = new Date(rowStart.getTime() + slotMinutes * 60_000);
      const inPast = rowEnd <= now;

      return courts.map<SlotCell>(court => {
        const state: SlotState = !open.has(label)
          ? 'closed'
          : inPast
            ? 'past'
            : guest && !court.isGuestBookable
              ? 'guest-blocked'
              : ready
                ? 'free'
                : 'loading';
        return {
          state,
          startsAt: rowStart,
          endsAt: rowEnd,
          courtId: court.id
        };
      });
    });
  });

  /** Overlay tiles for reservations + blocks. Flat list, one per booking. */
  readonly tiles = computed<BookingTile[]>(() => {
    const season = this.season();
    const courts = this.courts();
    if (!season || courts.length === 0) return [];

    const day = this.selectedDate();
    const labels = this.timeSlots();
    const slotMinutes = season.slotDurationMinutes;

    const dayStart = startOfDay(day);
    const dayEnd = endOfDay(day);

    // Lookup: courtId -> column index.
    const courtColById = new Map<number, number>();
    courts.forEach((c, i) => courtColById.set(c.id, i));

    // Slot-row start times for placing tiles on the grid.
    const rowStarts = labels.map(label => {
      const [h, m] = label.split(':').map(Number);
      const d = new Date(day);
      d.setHours(h, m, 0, 0);
      return d;
    });

    const result: BookingTile[] = [];

    const place = (
      courtId: number,
      starts: Date,
      ends: Date,
      state: TileState,
      extras: { reservation?: WeekReservationDto; blockReason?: string }
    ): void => {
      const courtCol = courtColById.get(courtId);
      if (courtCol === undefined) return;
      if (ends <= dayStart || starts >= dayEnd) return;
      // Over before the first row (a block outside the opening hours).
      // Without this it would be drawn onto the first slot.
      if (rowStarts.length === 0 || ends <= rowStarts[0]) return;

      // First slot row that the booking enters - any slot whose end is
      // after `starts` works. Clamps to row 0 when the booking begins
      // before the first row.
      let rowStart = -1;
      for (let i = 0; i < rowStarts.length; i++) {
        const slotEnd = new Date(rowStarts[i].getTime() + slotMinutes * 60_000);
        if (starts < slotEnd) {
          rowStart = i;
          break;
        }
      }
      if (rowStart < 0) return;

      // Count how many subsequent slot rows the booking still covers.
      let rowSpan = 1;
      for (let i = rowStart + 1; i < rowStarts.length; i++) {
        if (rowStarts[i] < ends) rowSpan++;
        else break;
      }

      result.push({
        state,
        rowStart,
        rowSpan,
        courtCol,
        courtId,
        startsAt: starts,
        endsAt: ends,
        ...extras
      });
    };

    for (const r of this.weekReservations()) {
      place(
        r.courtId,
        new Date(r.startsAt),
        new Date(r.endsAt),
        r.isMine ? 'mine' : 'busy',
        { reservation: r }
      );
    }

    for (const b of this.blocks()) {
      if (b.courtId === undefined) continue;
      place(
        b.courtId,
        new Date(b.startsAt),
        new Date(b.endsAt),
        'blocked',
        { blockReason: b.reason }
      );
    }

    return result;
  });

  /**
   * Formats a tile's time range using date-fns directly. Avoids the
   * Angular DatePipe which would need the de-AT locale data registered
   * to render `HH:mm` strings without throwing NG0701.
   */
  tileTimeRange(tile: BookingTile): string {
    return `${format(tile.startsAt, 'HH:mm')}–${format(tile.endsAt, 'HH:mm')}`;
  }

  private readonly dayTabs = viewChildren<ElementRef<HTMLElement>>('dayTab');

  constructor() {
    // Courts + seasons + settings; repeated only by retry().
    void this.bootstrap();

    // Reload reservations + blocks only when the calendar week changes.
    // Within-week day switches keep the same data and skip the roundtrip.
    effect(() => {
      this.selectedWeekStartMs();
      untracked(() => this.reloadWeek());
    });

    // Keep the active day tab horizontally in view as it changes.
    effect(() => {
      const tabs = this.dayTabs();
      const idx = this.selectedDayIndex();
      const tab = tabs[idx];
      if (tab) {
        tab.nativeElement.scrollIntoView({
          inline: 'center',
          block: 'nearest',
          behavior: 'smooth'
        });
      }
    });
  }

  /** Numeric timestamp dedupes the loadWeek effect across same-week day changes. */
  private readonly selectedWeekStartMs = computed(() =>
    startOfWeek(this.selectedDate(), { weekStartsOn: 1 }).getTime());

  /** Loads bookings and blocks of the shown week. */
  reloadWeek(): void {
    const weekStart = new Date(this.selectedWeekStartMs());
    void this.reservations.loadWeek(weekStart);
    void this.loadBlocks(weekStart);
  }

  private async loadBlocks(weekStart: Date): Promise<void> {
    const request = ++this.blocksRequest;
    this.blocksFailed.set(false);
    try {
      const blocks = await firstValueFrom(this.blocksApi.forWeek(weekStart));
      if (request !== this.blocksRequest) return;
      this.blocks.set(blocks);
      this.blocksWeekMs.set(weekStart.getTime());
    } catch {
      if (request !== this.blocksRequest) return;
      this.blocksWeekMs.set(null);
      this.blocksFailed.set(true);
    }
  }

  dayTabLabel(date: Date): string {
    const today = startOfDay(new Date());
    if (isSameDay(date, today)) return 'Heute';
    if (isSameDay(date, addDays(today, 1))) return 'Morgen';
    return format(date, 'EEE, d.M.', { locale: de });
  }

  slotAriaLabel(cell: SlotCell, label: string): string {
    switch (cell.state) {
      case 'free':
        return `Slot buchen: Platz ${cell.courtId} um ${label}`;
      case 'guest-blocked':
        return `Platz ${cell.courtId} um ${label} ist für Gäste nicht buchbar`;
      case 'past':
        return `Vergangener Slot: Platz ${cell.courtId} um ${label}`;
      case 'closed':
        return `Außerhalb der Öffnungszeiten: Platz ${cell.courtId} um ${label}`;
      case 'loading':
        return `Wird geladen: Platz ${cell.courtId} um ${label}`;
    }
  }

  selectDay(date: Date): void {
    this.selectedDate.set(startOfDay(date));
  }

  goToday(): void {
    this.selectedDate.set(startOfDay(new Date()));
  }

  /** Loads everything again after a failed start (server asleep, offline). */
  retry(): void {
    void this.bootstrap();
    this.reloadWeek();
  }

  /**
   * How many slots in a row can be booked from here on: until closing time
   * or the next booking or block on this court.
   */
  private freeSlotsFrom(cell: SlotCell, season: SeasonDto): number {
    const closing = startOfDay(cell.startsAt);
    closing.setHours(0, toMinutes(season.closingTime));
    const end = this.tiles()
      .filter(t => t.courtId === cell.courtId && t.startsAt >= cell.startsAt)
      .reduce((earliest, t) => Math.min(earliest, t.startsAt.getTime()), closing.getTime());
    const slots = (end - cell.startsAt.getTime()) / (season.slotDurationMinutes * 60_000);
    return Math.max(1, Math.floor(slots));
  }

  onSlotClick(cell: SlotCell): void {
    if (cell.state === 'guest-blocked') {
      this.snackBar.open(
        'Dieser Platz ist für Gäste nicht buchbar.',
        'OK',
        { duration: 4000 }
      );
      return;
    }
    if (cell.state !== 'free') return;

    const court = this.courts().find(c => c.id === cell.courtId);
    const season = this.season();
    if (!season) return;

    const data: BookingDialogData = {
      courtId: cell.courtId,
      courtName: court?.name ?? `Platz ${cell.courtId}`,
      startsAt: cell.startsAt,
      slotMinutes: season.slotDurationMinutes,
      maxSlots: Math.min(
        this.settings()?.maxSlotsPerBooking ?? 4, this.freeSlotsFrom(cell, season)),
      minCancellationHours: this.settings()?.minCancellationHours ?? 0,
      guestMembershipPromptText: this.settings()?.guestMembershipPromptText ?? ''
    };

    const ref = this.dialog.open<
      BookingDialogComponent,
      BookingDialogData,
      BookingDialogResult
    >(BookingDialogComponent, {
      data,
      width: '480px',
      maxWidth: '95vw', // prevent overflow on phones < 480px wide
      autoFocus: false
    });

    ref.afterClosed().subscribe(result => {
      if (result?.ok) {
        this.snackBar.open('Buchung bestätigt. Bestätigungsmail unterwegs.', 'OK', {
          duration: 4000
        });
      } else {
        // Possibly rejected because someone was faster: show that booking.
        this.reloadWeek();
      }
    });
  }

  async onTileClick(tile: BookingTile): Promise<void> {
    // Only my own bookings are cancel-able from the grid. Foreign +
    // blocked tiles have nothing to do on click.
    if (tile.state !== 'mine' || !tile.reservation) return;

    const dateLabel = format(tile.startsAt, 'EEEE, d. MMMM', { locale: de });
    const timeRange = `${format(tile.startsAt, 'HH:mm')}–${format(tile.endsAt, 'HH:mm')}`;

    const confirmed = await firstValueFrom(this.dialog.open<
      ConfirmDialogComponent, ConfirmDialogData, boolean
    >(ConfirmDialogComponent, {
      data: {
        title: 'Buchung stornieren?',
        message: `Möchtest du deine Buchung am ${dateLabel} um ${timeRange} wirklich stornieren? Der Slot wird danach wieder freigegeben.`,
        confirmLabel: 'Stornieren',
        cancelLabel: 'Zurück',
        destructive: true
      },
      width: '440px',
      maxWidth: '95vw'
    }).afterClosed());

    if (!confirmed) return;

    const result = await this.reservations.cancel(tile.reservation.id);
    if (result.ok) {
      // ReservationsService.cancel already drops the reservation from
      // weekReservations(), so tiles() recomputes and the tile vanishes.
      this.snackBar.open('Buchung storniert.', 'OK', { duration: 4000 });
    } else {
      this.snackBar.open(result.message, 'OK', { duration: 6000 });
    }
  }

  private async bootstrap(): Promise<void> {
    this.bootstrapping.set(true);
    this.loadFailed.set(false);
    try {
      const [courts, seasons, settings] = await Promise.all([
        firstValueFrom(this.courtsApi.list()),
        firstValueFrom(this.seasonsApi.list()),
        firstValueFrom(this.settingsApi.getPublic())
      ]);
      this.courts.set(courts);
      this.seasons.set(seasons);
      this.settings.set(settings);
    } catch {
      // Must not fall through to "no season": that would tell members the
      // club is closed when only the server is unreachable.
      this.loadFailed.set(true);
    } finally {
      this.bootstrapping.set(false);
    }
  }
}

const MINUTES_PER_DAY = 24 * 60;

function buildSlotLabels(openingTime: string, closingTime: string, slotMinutes: number): string[] {
  const closeMinutes = toMinutes(closingTime);
  const slots: string[] = [];
  for (let t = toMinutes(openingTime); t + slotMinutes <= closeMinutes; t += slotMinutes) {
    slots.push(toLabel(t));
  }
  return slots;
}

/** "HH:mm" or "HH:mm:ss" as minutes since midnight. */
function toMinutes(time: string): number {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
}

function minutesOfDay(date: Date): number {
  return date.getHours() * 60 + date.getMinutes();
}

function toLabel(minutes: number): string {
  const h = Math.floor(minutes / 60).toString().padStart(2, '0');
  const m = (minutes % 60).toString().padStart(2, '0');
  return `${h}:${m}`;
}
