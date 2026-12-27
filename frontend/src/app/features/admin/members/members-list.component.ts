import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatDialog } from '@angular/material/dialog';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSnackBar } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import { format } from 'date-fns';
import { debounceTime, firstValueFrom } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';

import { MembersApi } from '../../../core/api/members.api';
import {
  MEMBER_ROLES,
  CreatedMemberDto,
  MemberDetailDto,
  MemberListItemDto,
  MemberRole
} from '../../../core/models/member.model';
import {
  ConfirmDialogComponent,
  ConfirmDialogData
} from '../../../shared/components/confirm-dialog.component';
import { LoadErrorComponent } from '../../../shared/components/load-error.component';
import { formatDayDate, formatDayDateTime } from '../../../shared/utils/date-format';
import { confirmDeactivation } from './confirm-deactivation';
import { CreateMemberDialogComponent } from './create-member-dialog.component';
import { ImportCsvDialogComponent } from './import-csv-dialog.component';
import { ImportCsvSummary } from '../../../core/api/members.api';

type StatusFilter = 'all' | 'active' | 'inactive';

function createdMessage({ email, welcomeMail }: CreatedMemberDto): string {
  switch (welcomeMail) {
    case 'Sent':
      return `Mitglied angelegt. Willkommens-Mail an ${email} verschickt.`;
    case 'Queued':
      return `Mitglied angelegt. Die Willkommens-Mail an ${email} ging noch nicht hinaus, wir versuchen es automatisch weiter.`;
    case 'Rejected':
      return `Mitglied angelegt, aber die Willkommens-Mail an ${email} wurde nicht angenommen. Bitte prüfe die E-Mail-Adresse und löse danach „Passwort zurücksetzen“ aus.`;
  }
}

@Component({
  selector: 'app-members-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    ReactiveFormsModule,
    RouterLink,
    LoadErrorComponent,
    MatButtonModule,
    MatChipsModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule
  ],
  templateUrl: './members-list.component.html',
  styleUrl: './members-list.component.scss'
})
export class MembersListComponent {
  private readonly api = inject(MembersApi);
  private readonly dialog = inject(MatDialog);
  private readonly snackBar = inject(MatSnackBar);

  /**
   * Everyone matching search and role. The status is filtered here and not by
   * the server, otherwise the counts on the status buttons would only cover
   * the status that is currently selected.
   */
  readonly members = signal<MemberListItemDto[]>([]);
  readonly loading = signal(true);
  readonly loadFailed = signal(false);
  /** Number of the latest request; answers to older ones are dropped. */
  private request = 0;
  readonly status = signal<StatusFilter>('all');
  readonly roleFilter = signal<MemberRole | null>(null);

  readonly searchControl = new FormControl('', { nonNullable: true });

  readonly availableRoles = MEMBER_ROLES;

  readonly visibleMembers = computed(() => {
    const status = this.status();
    return status === 'all'
      ? this.members()
      : this.members().filter(m => m.isActive === (status === 'active'));
  });

  readonly counts = computed(() => {
    const all = this.members();
    return {
      all: all.length,
      active: all.filter(m => m.isActive).length,
      inactive: all.filter(m => !m.isActive).length
    };
  });

  constructor() {
    void this.reload();

    this.searchControl.valueChanges
      .pipe(debounceTime(250), takeUntilDestroyed())
      .subscribe(() => void this.reload());
  }

  setStatus(status: StatusFilter): void {
    this.status.set(status);
  }

  setRole(role: MemberRole | null): void {
    this.roleFilter.set(role);
    void this.reload();
  }

  initials(m: MemberListItemDto): string {
    return (m.firstName[0] ?? '') + (m.lastName[0] ?? '');
  }

  /** Two-line rendering of "Mo, 15.04.2026 18:00"; null if never signed in. */
  lastActive(m: MemberListItemDto): { day: string; time: string; full: string } | null {
    if (!m.lastActiveAt) return null;
    const at = new Date(m.lastActiveAt);
    return { day: formatDayDate(at), time: format(at, 'HH:mm'), full: formatDayDateTime(at) };
  }

  openCreate(): void {
    const ref = this.dialog.open<
      CreateMemberDialogComponent, void, CreatedMemberDto | null
    >(CreateMemberDialogComponent, { width: '480px', autoFocus: false });
    ref.afterClosed().subscribe(created => {
      if (created) {
        this.snackBar.open(
          createdMessage(created),
          'OK',
          // Bad news stays until it is read.
          { duration: created.welcomeMail === 'Sent' ? 4000 : undefined }
        );
        void this.reload();
      }
    });
  }

  openImport(): void {
    const ref = this.dialog.open<
      ImportCsvDialogComponent, void, ImportCsvSummary | null
    >(ImportCsvDialogComponent, { width: '560px', autoFocus: false });
    ref.afterClosed().subscribe(summary => {
      if (!summary) return;
      if (summary.created > 0) {
        const skipped = summary.skippedEmails.length;
        const skippedHint = skipped > 0 ? ` ${skipped} übersprungen.` : '';
        this.snackBar.open(
          `${summary.created} neue Mitglieder importiert.${skippedHint}`,
          'OK',
          { duration: 4000 }
        );
        void this.reload();
      }
    });
  }

  async toggleActive(m: MemberListItemDto): Promise<void> {
    const nextValue = !m.isActive;
    if (!nextValue && !await confirmDeactivation(this.dialog, m)) return;

    try {
      const updated = await firstValueFrom(this.api.setActive(m.id, nextValue));
      this.applyUpdate(updated);
      this.snackBar.open(
        nextValue ? 'Mitglied aktiviert.' : 'Mitglied deaktiviert.',
        'OK',
        { duration: 3000 }
      );
    } catch (err: unknown) {
      this.snackBar.open(
        (err as { error?: { error?: string } })?.error?.error
          ?? 'Statusänderung nicht möglich.',
        'OK',
        { duration: 5000 }
      );
    }
  }

  async promoteToMember(m: MemberListItemDto): Promise<void> {
    await this.changeRole(m, 'Member',
      `${m.firstName} ${m.lastName} zum Vollmitglied befördern?`,
      `${m.firstName} darf danach alle Plätze buchen und sieht den
       Gast-Hinweis nicht mehr.`,
      'Befördern');
  }

  async demoteToGuest(m: MemberListItemDto): Promise<void> {
    await this.changeRole(m, 'Guest',
      `${m.firstName} ${m.lastName} auf Gast zurückstufen?`,
      `${m.firstName} darf danach nur noch für Gäste freigegebene Plätze
       buchen. Bestehende Buchungen bleiben erhalten.`,
      'Zurückstufen');
  }

  private async changeRole(
    m: MemberListItemDto,
    role: MemberRole,
    title: string,
    message: string,
    confirmLabel: string
  ): Promise<void> {
    const confirmed = await firstValueFrom(this.dialog.open<
      ConfirmDialogComponent, ConfirmDialogData, boolean
    >(ConfirmDialogComponent, {
      data: { title, message, confirmLabel, cancelLabel: 'Abbrechen' },
      width: '440px',
      maxWidth: '95vw'
    }).afterClosed());

    if (!confirmed) return;

    try {
      const updated = await firstValueFrom(this.api.changeRole(m.id, role));
      this.applyUpdate(updated);
      this.snackBar.open(`Rolle geändert: ${updated.role}.`, 'OK', { duration: 3000 });
    } catch (err: unknown) {
      this.snackBar.open(
        (err as { error?: { error?: string } })?.error?.error
          ?? 'Rollenwechsel nicht möglich.',
        'OK',
        { duration: 6000 }
      );
    }
  }

  /**
   * Merge a detail response into its list row. The detail DTO carries no
   * lastActiveAt, so replacing the row outright would blank that column.
   */
  private applyUpdate(updated: MemberDetailDto): void {
    this.members.update(list =>
      list.map(it => it.id === updated.id ? { ...it, ...updated } : it));
  }

  async reload(): Promise<void> {
    const request = ++this.request;
    this.loading.set(true);
    this.loadFailed.set(false);
    try {
      const list = await firstValueFrom(this.api.list({
        search: this.searchControl.value || undefined,
        role: this.roleFilter() ?? undefined
      }));
      if (request !== this.request) return;
      this.members.set(list);
    } catch {
      if (request !== this.request) return;
      this.members.set([]);
      this.loadFailed.set(true);
    }
    this.loading.set(false);
  }
}
