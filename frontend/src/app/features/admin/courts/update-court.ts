import { HttpErrorResponse } from '@angular/common/http';
import { MatDialog } from '@angular/material/dialog';
import { firstValueFrom } from 'rxjs';

import { CourtsApi } from '../../../core/api/courts.api';
import { CourtDto, UpdateCourtRequest } from '../../../core/models/court.model';
import { ApiError } from '../../../core/models/result.model';
import {
  ConfirmDialogComponent,
  ConfirmDialogData
} from '../../../shared/components/confirm-dialog.component';

/**
 * Saves a court. Deactivating one that still has bookings is answered with
 * 409; the admin then decides whether to cancel them. Resolves to null if the
 * admin decides against it, in which case nothing was changed.
 */
export async function updateCourt(
  api: CourtsApi, dialog: MatDialog, id: number, req: UpdateCourtRequest
): Promise<CourtDto | null> {
  try {
    return await firstValueFrom(api.update(id, req));
  } catch (err) {
    if (!(err instanceof HttpErrorResponse) || err.status !== 409) throw err;

    const reason = (err.error as ApiError | null)?.error
      ?? 'Auf diesem Platz sind noch Buchungen eingetragen.';
    const confirmed = await firstValueFrom(dialog.open<
      ConfirmDialogComponent, ConfirmDialogData, boolean
    >(ConfirmDialogComponent, {
      data: {
        title: 'Bestehende Buchungen stornieren?',
        message: `${reason} Beim Deaktivieren werden sie storniert und die `
          + 'betroffenen Mitglieder per E-Mail verständigt.',
        confirmLabel: 'Stornieren & deaktivieren',
        cancelLabel: 'Abbrechen',
        destructive: true
      },
      width: '480px',
      maxWidth: '95vw'
    }).afterClosed());

    return confirmed
      ? await firstValueFrom(api.update(id, { ...req, forceCancelConflicts: true }))
      : null;
  }
}
