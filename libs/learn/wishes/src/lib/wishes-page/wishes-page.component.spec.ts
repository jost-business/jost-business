import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { page, userEvent } from 'vitest/browser';
import { Subject } from 'rxjs';
import type { LearnLabelDto, LearnLanguagesDto, LearnWishDto, SessionDto } from '@jost/models';
import { type AccountEvent, ACCOUNT_EVENTS } from '@jost/shared';
import { answerAccess } from '@jost/shared/testing';
import { languageSwitchEvents } from '@jost/learn/state';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { WishesPageComponent } from './wishes-page.component';

const LABELS: LearnLabelDto[] = [{ id: 2, name: 'Food & drink', color: 'sand' }];
const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };

function wish(id: string, meaning: string, overrides: Partial<LearnWishDto> = {}): LearnWishDto {
  return {
    id,
    language: 'darija',
    meaning,
    front: null,
    usage: null,
    example: null,
    labelIds: [],
    wishedBy: 'Jost',
    createdAt: '2026-12-18T10:00:00.000Z',
    canWithdraw: true,
    ...overrides,
  };
}

describe('WishesPageComponent', () => {
  let http: HttpTestingController;
  let stream: Subject<AccountEvent>;

  beforeEach(() => {
    stream = new Subject<AccountEvent>();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: stream }] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(async () => {
    http.verify();
    vi.restoreAllMocks();
  });

  /** `access`: what the account may, as `action type:id`; a learner by default, who may not write the word ahead. */
  async function open({ languages = darijaOnly(), wishes = [] as LearnWishDto[], access = [] as string[] } = {}) {
    const fixture = TestBed.createComponent(WishesPageComponent);
    document.body.appendChild(fixture.nativeElement);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, languages);
    answer(languages, wishes);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    // Whether the word fields are offered is a question about the chosen set
    if (languages.chosen) await vi.waitFor(() => expect(answerAccess(http, access)).toBe(1));
    await fixture.whenStable();
    return fixture;
  }

  function answer(languages: LearnLanguagesDto, wishes: LearnWishDto[]) {
    if (languages.chosen) http.expectOne(`/api/learn/sets/${languages.chosen}/wishes`).flush(wishes);
  }

  it('lets a learner ask for a word by its English meaning, with labels, and shows their wishes', async () => {
    await open();

    await expect.element(page.getByRole('heading', { name: 'Ask for a Darija word' })).toBeVisible();
    // Nothing asked for yet: no list to show
    expect(page.getByRole('heading', { name: 'Your wishes' }).elements()).toHaveLength(0);
    // Nor anyone else's: those are for the set's speakers and editors
    expect(page.getByRole('heading', { name: 'Waiting for a speaker' }).elements()).toHaveLength(0);

    await userEvent.fill(page.getByRole('textbox', { name: 'Word in English' }), ' bread ');
    await userEvent.click(page.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Ask for it' }));

    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    expect(request.request.body).toEqual({ meaning: 'bread', labelIds: [2] });
    request.flush(wish('b', 'bread', { labelIds: [2] }));

    await expect.element(page.getByRole('region', { name: 'Your wishes' }).getByRole('button', { name: 'Withdraw “bread”' })).toBeVisible();
    // Empty again for the next wish
    await expect.element(page.getByRole('textbox', { name: 'Word in English' })).toHaveValue('');
  });

  it('lets a speaker or editor of the set write the word ahead, with its notes', async () => {
    await open({ access: ['can_record set:darija'] });

    await userEvent.fill(page.getByRole('textbox', { name: 'Word in English' }), 'please');
    await userEvent.fill(page.getByRole('textbox', { name: 'How it is used (optional)' }), 'When you ask for something');
    await expect.element(page.getByRole('textbox', { name: 'Example (optional)' })).toHaveAttribute('lang', 'ary-Latn');
    await userEvent.fill(page.getByRole('textbox', { name: 'Word in Darija (optional, Arabizi)' }), ' 3afak ');
    await userEvent.click(page.getByRole('button', { name: 'Ask for it' }));
    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    expect(request.request.body).toEqual({ meaning: 'please', labelIds: [], front: '3afak', usage: 'When you ask for something' });
    request.flush(wish('p', 'please', { front: '3afak', usage: 'When you ask for something' }));

    // In the list with the word, and the form empty again for the next one
    await expect.element(page.getByText('3afak')).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: 'Word in Darija (optional, Arabizi)' })).toHaveValue('');
    await expect.element(page.getByRole('textbox', { name: 'How it is used (optional)' })).toHaveValue('');
  });

  it('starts the form empty again when the language changes, so no word goes to the wrong set', async () => {
    const both = { chosen: 'darija' as const, languages: ['darija' as const, 'german' as const], learns: ['darija' as const, 'german' as const], labelIds: [] };
    const fixture = await open({ languages: both, access: ['can_record set:darija', 'can_record set:german'] });
    await userEvent.fill(page.getByRole('textbox', { name: 'Word in English' }), 'please');
    await userEvent.fill(page.getByRole('textbox', { name: 'Word in Darija (optional, Arabizi)' }), '3afak');

    TestBed.inject(Dispatcher).dispatch(languageSwitchEvents.languageChosen({ language: 'german' }));
    http.expectOne({ method: 'PUT', url: '/api/learn/language/german' }).flush({ ...both, chosen: 'german' });
    await vi.waitFor(() => http.expectOne('/api/learn/sets/german/wishes')).then(request => request.flush([]));
    await vi.waitFor(() => expect(answerAccess(http, ['can_record set:darija', 'can_record set:german'])).toBe(1));
    await fixture.whenStable();

    await expect.element(page.getByRole('textbox', { name: 'Word in German (optional)' })).toHaveValue('');
    await expect.element(page.getByRole('textbox', { name: 'Word in English' })).toHaveValue('');
  });

  it('asks a learner only for the meaning', async () => {
    await open();
    await expect.element(page.getByRole('textbox', { name: 'Word in English' })).toBeVisible();
    expect(page.getByRole('textbox', { name: /Word in Darija/ }).elements()).toHaveLength(0);
    expect(page.getByRole('textbox', { name: /How it is used/ }).elements()).toHaveLength(0);
  });

  it('says why a wish was refused', async () => {
    await open();
    await userEvent.fill(page.getByRole('textbox', { name: 'Word in English' }), 'goodbye');
    await userEvent.click(page.getByRole('button', { name: 'Ask for it' }));
    http
      .expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' })
      .flush({ message: 'Darija has this word already: bslama (goodbye)' }, { status: 409, statusText: 'Conflict' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Darija has this word already: bslama (goodbye)');
  });

  it("withdraws a learner's wish, and leaves no empty list behind", async () => {
    await open({ wishes: [wish('a', 'milk', { wishedBy: 'Me' })] });
    await userEvent.click(page.getByRole('region', { name: 'Your wishes' }).getByRole('button', { name: 'Withdraw “milk”' }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/wishes/a' }).flush(null, { status: 204, statusText: 'No Content' });

    await expect.element(page.getByRole('heading', { name: 'Your wishes' })).not.toBeInTheDocument();
    expect(page.getByText(/Nothing waiting/).elements()).toHaveLength(0);
  });

  it('shows a speaker or editor of the set every wish waiting for a speaker, and says so when there is none', async () => {
    await open({ access: ['can_record set:darija'], wishes: [wish('a', 'water', { wishedBy: 'Mina', canWithdraw: false })] });
    const waiting = page.getByRole('region', { name: 'Waiting for a speaker' });
    await expect.element(waiting.getByText('water')).toBeVisible();
    await expect.element(waiting.getByText('asked by Mina')).toBeVisible();
    expect(page.getByRole('button', { name: /Withdraw/ }).elements()).toHaveLength(0);
    expect(page.getByRole('heading', { name: 'Your wishes' }).elements()).toHaveLength(0);

    stream.next('wishes-changed');
    answer(darijaOnly(), []);
    await expect.element(waiting.getByText('Nothing waiting for a speaker in Darija.')).toBeVisible();
  });

  it('shows what others wished or recorded as soon as the stream says so', async () => {
    await open({ access: ['can_record set:darija'], wishes: [wish('a', 'water')] });

    stream.next('wishes-changed');
    answer(darijaOnly(), [wish('a', 'water'), wish('b', 'salt', { wishedBy: 'Mina', canWithdraw: false })]);

    await expect.element(page.getByText('salt')).toBeVisible();
  });
});
