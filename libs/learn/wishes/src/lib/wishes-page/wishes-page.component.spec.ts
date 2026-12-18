import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { page, userEvent } from 'vitest/browser';
import { Subject } from 'rxjs';
import type { LearnLabelDto, LearnLanguagesDto, LearnWishDto } from '@jost/models';
import { type AccountEvent, ACCOUNT_EVENTS } from '@jost/shared';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { WishesPageComponent } from './wishes-page.component';

const LABELS: LearnLabelDto[] = [{ id: 2, name: 'Food & drink', color: 'sand' }];

function wish(id: string, meaning: string, overrides: Partial<LearnWishDto> = {}): LearnWishDto {
  return { id, language: 'darija', meaning, labelIds: [], wishedBy: 'Jost', createdAt: '2026-12-18T10:00:00.000Z', canWithdraw: true, ...overrides };
}

const contexts: AudioContext[] = [];

/** A tone where the voice would be, so the real MediaRecorder records something. */
async function microphone(): Promise<MediaStream> {
  const context = new AudioContext();
  contexts.push(context);
  const tone = context.createOscillator();
  const sink = context.createMediaStreamDestination();
  tone.connect(sink);
  tone.start();
  await context.resume();
  return sink.stream;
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
    await Promise.all(contexts.splice(0).map(context => context.close()));
  });

  async function open({ languages = darijaOnly(), wishes = [] as LearnWishDto[], toRecord = [] as LearnWishDto[] } = {}) {
    const fixture = TestBed.createComponent(WishesPageComponent);
    document.body.appendChild(fixture.nativeElement);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, languages);
    answer(languages, wishes, toRecord);
    await fixture.whenStable();
    return fixture;
  }

  function answer(languages: LearnLanguagesDto, wishes: LearnWishDto[], toRecord: LearnWishDto[]) {
    if (languages.chosen) http.expectOne(`/api/learn/sets/${languages.chosen}/wishes`).flush(wishes);
    http.expectOne('/api/learn/wishes/to-record').flush(toRecord);
  }

  it('lets a learner ask for a word by its English meaning, with labels', async () => {
    await open({ wishes: [wish('a', 'water', { wishedBy: 'Mina', canWithdraw: false })] });

    await expect.element(page.getByRole('heading', { name: 'Ask for a Darija word' })).toBeVisible();
    await expect.element(page.getByText('water')).toBeVisible();
    await expect.element(page.getByText('asked by Mina')).toBeVisible();
    expect(page.getByRole('button', { name: /Withdraw/ }).elements()).toHaveLength(0);

    await userEvent.fill(page.getByRole('textbox', { name: 'Word in English' }), ' bread ');
    await userEvent.click(page.getByRole('checkbox', { name: 'Food & drink' }));
    await userEvent.click(page.getByRole('button', { name: 'Ask for it' }));

    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    expect(request.request.body).toEqual({ meaning: 'bread', labelIds: [2] });
    request.flush(wish('b', 'bread', { labelIds: [2] }));

    await expect.element(page.getByRole('button', { name: 'Withdraw “bread”' })).toBeVisible();
    // Empty again for the next wish
    await expect.element(page.getByRole('textbox', { name: 'Word in English' })).toHaveValue('');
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

  it('withdraws a wish', async () => {
    await open({ wishes: [wish('a', 'milk')] });
    await userEvent.click(page.getByRole('button', { name: 'Withdraw “milk”' }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/wishes/a' }).flush(null, { status: 204, statusText: 'No Content' });

    await expect.element(page.getByText('No open wishes in Darija.')).toBeVisible();
  });

  it('lets a speaker who learns no set record a wish, listen to it and save it as a card', async () => {
    const mic = await microphone();
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic);
    await open({ languages: { chosen: null, languages: [], labelIds: [] }, toRecord: [wish('a', 'please', { wishedBy: 'Mina', canWithdraw: false })] });

    expect(page.getByRole('heading', { name: /Ask for/ }).elements()).toHaveLength(0);
    await expect.element(page.getByText('1 word waits for your voice')).toBeVisible();
    const please = page.getByRole('form', { name: 'please' });
    await userEvent.fill(please.getByRole('textbox', { name: 'Darija (Arabizi)' }), '3afak');

    await userEvent.click(please.getByRole('button', { name: 'Record' }));
    await expect.element(please.getByRole('status')).toHaveTextContent('Recording. Say the word, then stop.');
    await new Promise(resolve => setTimeout(resolve, 300));
    await userEvent.click(please.getByRole('button', { name: 'Stop' }));

    // Listen before saving, or record again
    await expect.element(please.getByLabelText('Your recording of please')).toBeInTheDocument();
    await expect.element(please.getByRole('button', { name: 'Record again' })).toBeVisible();
    await userEvent.click(please.getByRole('button', { name: 'Save card' }));

    const request = http.expectOne({ method: 'POST', url: '/api/learn/wishes/a/card' });
    expect((request.request.body as FormData).get('front')).toBe('3afak');
    request.flush({ cardId: 'c1', front: '3afak', back: 'please', durationMs: 700 });

    await expect.element(page.getByText('Saved: 3afak (please). 0 words wait for your voice')).toBeVisible();
  });

  it('needs the word written before a take is saved', async () => {
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(await microphone());
    await open({ toRecord: [wish('a', 'please')] });
    const please = page.getByRole('form', { name: 'please' });

    await userEvent.click(please.getByRole('button', { name: 'Record' }));
    await userEvent.click(please.getByRole('button', { name: 'Stop' }));
    await userEvent.click(please.getByRole('button', { name: 'Save card' }));

    await expect.element(please.getByText('Write the word as you say it.')).toBeVisible();
    http.expectNone('/api/learn/wishes/a/card');
  });

  it('shows what others wished or recorded as soon as the stream says so', async () => {
    await open({ wishes: [wish('a', 'water')] });

    stream.next('wishes-changed');
    answer(darijaOnly(), [wish('a', 'water'), wish('b', 'salt', { wishedBy: 'Mina', canWithdraw: false })], [wish('c', 'thank you', { language: 'german' })]);

    await expect.element(page.getByText('salt')).toBeVisible();
    await expect.element(page.getByRole('form', { name: 'thank you' }).getByRole('textbox', { name: 'German' })).toBeVisible();
  });
});
