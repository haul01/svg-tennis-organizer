import { TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { of } from 'rxjs';

import { CourtBlocksApi } from '../../../core/api/court-blocks.api';
import { CourtsApi } from '../../../core/api/courts.api';
import { SeasonsApi } from '../../../core/api/seasons.api';
import { CourtBlockListItemDto } from '../../../core/models/court-block.model';
import { settle } from '../../../testing/jwt';
import { CourtBlocksAdminComponent } from './court-blocks-admin.component';

describe('CourtBlocksAdminComponent', () => {
  const block = (
    courtId: number, day: number, seriesId: string | null, seriesDates: number
  ): CourtBlockListItemDto => ({
    id: `${courtId}-${day}`, courtId, courtName: `Platz ${courtId}`, reason: 'Kurs',
    startsAt: `2027-05-0${day}T08:00:00+00:00`, endsAt: `2027-05-0${day}T09:00:00+00:00`,
    seriesId, seriesDates
  });

  async function open(blocks: CourtBlockListItemDto[]) {
    const deleteSeries = vi.fn(() => of(undefined));
    TestBed.configureTestingModule({
      providers: [
        { provide: CourtBlocksApi, useValue: { list: () => of(blocks), deleteSeries } },
        { provide: CourtsApi, useValue: { list: () => of([]) } },
        { provide: SeasonsApi, useValue: { list: () => of([]) } }
      ]
    });
    const fixture = TestBed.createComponent(CourtBlocksAdminComponent);
    await settle();
    fixture.detectChanges();
    const page = fixture.nativeElement as HTMLElement;
    const badges = [...page.querySelectorAll('.badge')].map(b => b.textContent!.trim());
    /** Clicks the button for the whole group and returns the question asked. */
    const removeGroup = async (label: string) => {
      const dialog = vi.spyOn(TestBed.inject(MatDialog), 'open')
        .mockReturnValue({ afterClosed: () => of(true) } as never);
      page.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click();
      await settle();
      return (dialog.mock.calls[0][1]!.data as { message: string }).message;
    };
    return { page, badges, removeGroup, deleteSeries };
  }

  it('one court, one date', async () => {
    const { page, badges } = await open([block(1, 1, null, 1)]);
    expect(badges).toEqual(['Einmalig']);
    expect(page.querySelectorAll('tbody button').length).toBe(1);
  });

  it('one date on several courts is not a weekly series', async () => {
    const { badges, removeGroup, deleteSeries } =
      await open([block(1, 1, 's', 1), block(2, 1, 's', 1), block(3, 1, 's', 1)]);
    expect(new Set(badges)).toEqual(new Set(['Einmalig · 3 Plätze']));
    expect(await removeGroup('Auf allen Plätzen entfernen')).toContain('auf 3 Plätzen entfernt');
    expect(deleteSeries).toHaveBeenCalledWith('s');
  });

  it('weekly series count dates, not rows', async () => {
    const { badges, removeGroup } = await open(
      [block(1, 1, 's', 5), block(2, 1, 's', 5), block(1, 8, 's', 5), block(2, 8, 's', 5)]);
    expect(new Set(badges)).toEqual(new Set(['Wöchentlich · 2 Termine · 2 Plätze']));
    expect(await removeGroup('Serie entfernen')).toBe('2 Termine der Serie „Kurs“ auf 2 Plätzen werden entfernt.');
  });

  it('the last date of a weekly series stays weekly', async () => {
    const { badges, removeGroup } = await open([block(1, 1, 's', 5)]);
    expect(badges).toEqual(['Wöchentlich · 1 Termin']);
    expect(await removeGroup('Serie entfernen')).toBe('1 Termin der Serie „Kurs“ auf Platz 1 wird entfernt.');
  });
});
