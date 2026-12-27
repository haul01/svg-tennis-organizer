import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Type } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { appConfig } from './app.config';
import { CourtBlocksAdminComponent } from './features/admin/court-blocks/court-blocks-admin.component';
import { CourtsAdminComponent } from './features/admin/courts/courts-admin.component';
import { MemberEditComponent } from './features/admin/members/member-edit.component';
import { MembersListComponent } from './features/admin/members/members-list.component';
import { ReservationsReportComponent } from './features/admin/reports/reservations-report.component';
import { MyReservationsComponent } from './features/reservations/my-reservations/my-reservations.component';
import { settle } from './testing/jwt';

// "Nothing there" and "could not be loaded" must never look the same: an
// admin who reads "Keine Mitglieder gefunden." starts to enter them again.
describe('lists tell a failed request from an empty result', () => {
  const FAILED = /konnten? nicht geladen werden/;

  async function open(type: Type<unknown>, inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({
      providers: [
        ...appConfig.providers, provideHttpClient(), provideHttpClientTesting(), provideRouter([])
      ]
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(type);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    const page = fixture.nativeElement as HTMLElement;

    /** Answers everything asked for, in rounds: some pages load step by step. */
    const answer = async (status: number) => {
      for (let round = 0; round < 3; round++) {
        fixture.detectChanges();
        await settle();
        for (const r of http.match(() => true)) {
          if (status !== 200) r.flush(null, { status, statusText: 'x' });
          else r.flush(r.request.url.includes('/reports/') ? { items: [], totalCount: 0 } : []);
        }
      }
      await settle();
      fixture.detectChanges();
      return page.textContent!;
    };
    const retry = () => [...page.querySelectorAll('button')]
      .find(b => b.textContent!.includes('Erneut versuchen'))!.click();
    return { answer, retry };
  }

  it.each<[string, Type<unknown>, string]>([
    ['members', MembersListComponent, 'Keine Mitglieder gefunden.'],
    ['courts', CourtsAdminComponent, 'Noch keine Plätze.'],
    ['court blocks', CourtBlocksAdminComponent, 'Keine aktiven oder künftigen Sperren.'],
    ['report', ReservationsReportComponent, 'Keine Buchungen im gewählten Zeitraum.'],
    ['my bookings', MyReservationsComponent, 'Noch keine Buchungen vorhanden.']
  ])('%s', async (_, type, empty) => {
    const { answer, retry } = await open(type);

    const failed = await answer(500);
    expect(failed).toMatch(FAILED);
    expect(failed).not.toContain(empty);

    retry();
    const loaded = await answer(200);
    expect(loaded).toContain(empty);
    expect(loaded).not.toMatch(FAILED);
  });

  it.each([[500, true], [404, false]])('single member, status %i', async (status, failed) => {
    const { answer } = await open(MemberEditComponent, { id: '1' });
    const text = await answer(status);
    expect(FAILED.test(text)).toBe(failed);
    expect(text.includes('Mitglied nicht gefunden.')).toBe(!failed);
  });
});
