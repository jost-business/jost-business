import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import { firstValueFrom, Subject } from 'rxjs';
import type { LearnLanguagesDto, SessionDto } from '@jost/models';
import { type AccountEvent, ACCOUNT_EVENTS, deviceMemory } from '@jost/shared';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { SettingsPageComponent } from './settings-page.component';

const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const BOTH: LearnLanguagesDto = { chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [] };

describe('SettingsPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(async () => {
    // Nothing saved from another test
    await firstValueFrom(deviceMemory.forget());
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: new Subject<AccountEvent>() }],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function open(languages: LearnLanguagesDto = darijaOnly()) {
    const fixture = TestBed.createComponent(SettingsPageComponent);
    document.body.appendChild(fixture.nativeElement);
    await vi.waitFor(() => expect(answerLanguages(http, languages)).toBe(1));
    // Asked once the languages are there: whose saved sets to show
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    await fixture.whenStable();
    return fixture;
  }

  it('joins a language, which then can be saved for offline use', async () => {
    await open();

    const offline = page.getByRole('region', { name: 'Offline' });
    await expect.element(offline.getByRole('region', { name: 'Darija' })).toBeVisible();
    expect(offline.getByRole('region', { name: 'German' }).elements()).toHaveLength(0);

    await userEvent.click(page.getByRole('checkbox', { name: 'German' }));
    const join = http.expectOne({ method: 'PUT', url: '/api/learn/sets/german/membership' });
    join.flush(BOTH);

    await expect.element(page.getByRole('checkbox', { name: 'German' })).toBeChecked();
    await expect.element(offline.getByRole('region', { name: 'German' })).toBeVisible();
  });

  it('says why a language was not left', async () => {
    await open(BOTH);

    await userEvent.click(page.getByRole('checkbox', { name: 'German' }));
    http
      .expectOne({ method: 'DELETE', url: '/api/learn/sets/german/membership' })
      .flush({ message: 'Keep at least one language' }, { status: 409, statusText: 'Conflict' });

    await expect.element(page.getByRole('region', { name: 'Languages' }).getByRole('alert')).toHaveTextContent('Not changed: Keep at least one language');
    await expect.element(page.getByRole('checkbox', { name: 'German' })).toBeChecked();
  });

  it('saves the language whose button was pressed, and keeps the others waiting', async () => {
    await open(BOTH);

    const german = page.getByRole('region', { name: 'German' });
    await userEvent.click(german.getByRole('button', { name: 'Save for offline' }));

    const browse = http.expectOne('/api/learn/sets/german/browse');
    await expect.element(page.getByRole('region', { name: 'Darija' }).getByRole('button', { name: 'Save for offline' })).toBeDisabled();
    browse.flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });
    // forkJoin dropped the other three with the first failure
    expect(http.match(() => true).every(request => request.cancelled)).toBe(true);

    await expect.element(german.getByText('Not saved: Not found')).toHaveAttribute('role', 'alert');
    await expect.element(page.getByRole('region', { name: 'Darija' }).getByRole('button', { name: 'Save for offline' })).toBeEnabled();
  });

  it('offers to try again when the languages could not be loaded', async () => {
    const fixture = TestBed.createComponent(SettingsPageComponent);
    document.body.appendChild(fixture.nativeElement);
    (await vi.waitFor(() => http.expectOne('/api/learn/languages'))).flush({ message: 'Down' }, { status: 503, statusText: 'Unavailable' });

    await userEvent.click(page.getByRole('button', { name: 'Try again' }));

    await vi.waitFor(() => expect(answerLanguages(http, darijaOnly())).toBe(1));
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    await expect.element(page.getByRole('checkbox', { name: 'Darija' })).toBeChecked();
  });
});
