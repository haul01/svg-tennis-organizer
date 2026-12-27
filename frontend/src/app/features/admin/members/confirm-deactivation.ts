import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import {
  ConfirmDialogComponent,
  ConfirmDialogData
} from '../../../shared/components/confirm-dialog.component';

/** Asks before locking a member out; the same question in list and detail page. */
export async function confirmDeactivation(
  dialog: MatDialog,
  member: { firstName: string; lastName: string }
): Promise<boolean> {
  const confirmed = await firstValueFrom(dialog.open<
    ConfirmDialogComponent, ConfirmDialogData, boolean
  >(ConfirmDialogComponent, {
    data: {
      title: 'Mitglied deaktivieren?',
      message: `${member.firstName} ${member.lastName} kann sich danach nicht mehr anmelden. Bestehende Buchungen bleiben erhalten.`,
      confirmLabel: 'Deaktivieren',
      cancelLabel: 'Abbrechen',
      destructive: true
    },
    width: '440px',
    maxWidth: '95vw'
  }).afterClosed());
  return confirmed === true;
}
