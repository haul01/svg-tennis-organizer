import { ComponentFixture, TestBed } from '@angular/core/testing';
import { MatDialog } from '@angular/material/dialog';
import { MatSnackBar } from '@angular/material/snack-bar';
import { provideRouter } from '@angular/router';
import { Observable, of, Subject, throwError } from 'rxjs';

import { MembersApi } from '../../../core/api/members.api';
import { EmailOutcome, ListMembersOptions, MemberListItemDto } from '../../../core/models/member.model';
import { settle } from '../../../testing/jwt';
import { MemberEditComponent } from './member-edit.component';
import { MembersListComponent } from './members-list.component';

const member = (id: string, isActive: boolean): MemberListItemDto => ({
  id, email: `${id}@b.at`, firstName: id, lastName: 'X', role: 'Member', isActive,
  createdAt: '2026-01-01T00:00:00Z', lastActiveAt: null
});

const triggerPasswordReset = vi.fn<(id: string) => Observable<{ mail: EmailOutcome }>>();
const setActive = vi.fn((id: string, isActive: boolean) => of(member(id, isActive)));
const list = vi.fn<(options: ListMembersOptions) => Observable<MemberListItemDto[]>>(
  () => of([member('Anna', true), member('Bert', true), member('Cleo', false)]));

function providers() {
  return [
    provideRouter([]),
    { provide: MembersApi, useValue: { list, setActive, triggerPasswordReset, get: () => of(member('Anna', true)) } }
  ];
}

/** Answers the confirmation; undefined = closed with Escape. */
function decide(answer: boolean | undefined) {
  return vi.spyOn(TestBed.inject(MatDialog), 'open')
    .mockReturnValue({ afterClosed: () => of(answer) } as never);
}

beforeEach(() => vi.clearAllMocks());

describe('MembersListComponent', () => {
  let fixture: ComponentFixture<MembersListComponent>;
  let page: HTMLElement;

  beforeEach(async () => {
    TestBed.configureTestingModule({ providers: providers() });
    fixture = TestBed.createComponent(MembersListComponent);
    page = fixture.nativeElement;
    await update();
  });

  const update = async () => { await settle(); fixture.detectChanges(); };
  const pills = () => [...page.querySelectorAll('[aria-label="Status-Filter"] button')]
    .map(b => b.textContent!.trim());
  const names = () => [...page.querySelectorAll('.member__name')].map(a => a.textContent!.trim());
  const click = (label: string) => page.querySelector<HTMLElement>(`[aria-label="${label}"]`)!.click();

  it.each<['all' | 'active' | 'inactive', string[]]>([
    ['all', ['Anna X', 'Bert X', 'Cleo X']],
    ['active', ['Anna X', 'Bert X']],
    ['inactive', ['Cleo X']]
  ])('status %s keeps all counts', async (status, expected) => {
    fixture.componentInstance.setStatus(status);
    await update();
    expect(names()).toEqual(expected);
    expect(pills()).toEqual(['Alle · 3', 'Aktiv · 2', 'Inaktiv · 1']);
  });

  it('keeps the result of the latest filter when an older answer comes late', async () => {
    const slow = new Subject<MemberListItemDto[]>();
    list.mockReturnValueOnce(slow);
    fixture.componentInstance.setRole('Trainer');
    list.mockReturnValueOnce(of([member('Dora', true)]));
    fixture.componentInstance.setRole('Admin');
    await update();
    slow.next([]);
    slow.complete();
    await update();
    expect(names()).toEqual(['Dora X']);
  });

  it.each([false, undefined])('does not deactivate when the question is answered with %s', async answer => {
    const open = decide(answer);
    click('Deaktivieren');
    await update();
    expect(open).toHaveBeenCalledTimes(1);
    expect(setActive).not.toHaveBeenCalled();
  });

  it('deactivates after confirmation and updates the counts', async () => {
    decide(true);
    click('Deaktivieren');
    await update();
    expect(setActive).toHaveBeenCalledWith('Anna', false);
    expect(pills()).toEqual(['Alle · 3', 'Aktiv · 1', 'Inaktiv · 2']);
  });

  it('activates without asking', async () => {
    const open = decide(true);
    click('Aktivieren');
    await update();
    expect(open).not.toHaveBeenCalled();
    expect(setActive).toHaveBeenCalledWith('Cleo', true);
  });

  it.each<[EmailOutcome, string, boolean]>([
    ['Sent', 'Willkommens-Mail an neu@b.at verschickt.', true],
    ['Queued', 'ging noch nicht hinaus', false],
    ['Rejected', 'Bitte prüfe die E-Mail-Adresse', false]
  ])('after creating a member with mail %s says so', (welcomeMail, message, hides) => {
    const snack = vi.spyOn(TestBed.inject(MatSnackBar), 'open');
    vi.spyOn(TestBed.inject(MatDialog), 'open').mockReturnValue({
      afterClosed: () => of({ ...member('Neu', true), email: 'neu@b.at', welcomeMail })
    } as never);

    fixture.componentInstance.openCreate();

    expect(snack).toHaveBeenCalledTimes(1);
    const [text, , config] = snack.mock.calls[0];
    expect(text).toContain(message);
    expect(!!config?.duration).toBe(hides);
  });
});

describe('MemberEditComponent password reset', () => {
  it.each<[EmailOutcome, string]>([
    ['Sent', 'Reset-Mail verschickt.'],
    ['Queued', 'Der Mailversand klappt gerade nicht.']
  ])('says %s honestly', async (mail, message) => {
    TestBed.configureTestingModule({ providers: providers() });
    const fixture = TestBed.createComponent(MemberEditComponent);
    fixture.componentRef.setInput('id', 'Anna');
    fixture.detectChanges();
    await settle();
    decide(true);
    const snack = vi.spyOn(TestBed.inject(MatSnackBar), 'open');
    triggerPasswordReset.mockReturnValueOnce(of({ mail }));

    await fixture.componentInstance.triggerPasswordReset();

    expect(triggerPasswordReset).toHaveBeenCalledWith('Anna');
    expect(snack.mock.calls[0][0]).toContain(message);
  });
});

describe('MemberEditComponent switch', () => {
  async function flip(answer: boolean) {
    TestBed.configureTestingModule({ providers: providers() });
    const fixture = TestBed.createComponent(MemberEditComponent);
    fixture.componentRef.setInput('id', 'Anna');
    fixture.detectChanges();
    await settle();
    fixture.detectChanges();
    decide(answer);
    const button = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>('button[role=switch]')!;
    expect(button.getAttribute('aria-checked')).toBe('true');
    button.click();
    await settle();
    fixture.detectChanges();
    return button.getAttribute('aria-checked');
  }

  it('stays on when the question is cancelled', async () => {
    expect(await flip(false)).toBe('true');
    expect(setActive).not.toHaveBeenCalled();
  });

  it('stays on when the server refuses', async () => {
    setActive.mockReturnValueOnce(throwError(() => new Error('x')));
    expect(await flip(true)).toBe('true');
  });

  it('goes off once saved', async () => {
    expect(await flip(true)).toBe('false');
  });
});
