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
import { answerLanguages } from '@jost/learn/state/testing';
import { RecordPageComponent } from './record-page.component';

const LABELS: LearnLabelDto[] = [{ id: 2, name: 'Food & drink', color: 'sand' }];
const LOGGED_IN: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
const BOTH: LearnLanguagesDto = { chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [] };
/** Learns German and speaks Darija, as Mina does. */
const LEARNS_GERMAN: LearnLanguagesDto = { chosen: 'german', languages: ['german'], learns: ['german'], labelIds: [] };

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
    canWithdraw: false,
    ...overrides,
  };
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
  // Sound needs a click first, as in the app, where "Record" is one
  await userEvent.click(document.body);
  await context.resume();
  return sink.stream;
}

describe('RecordPageComponent', () => {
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

  /** `access`: what the account may, as `action type:id`; whether it records the chosen set decides what shows. */
  async function open({
    languages = { chosen: null, languages: [], learns: [], labelIds: [] } as LearnLanguagesDto,
    toRecord = [] as LearnWishDto[],
    access = [] as string[],
  } = {}) {
    const fixture = TestBed.createComponent(RecordPageComponent);
    document.body.appendChild(fixture.nativeElement);
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, languages);
    http.expectOne('/api/learn/wishes/to-record').flush(toRecord);
    (await vi.waitFor(() => http.expectOne('/api/auth/session'))).flush(LOGGED_IN);
    // Whether the page follows the language chosen is a question about that set
    if (languages.chosen) await vi.waitFor(() => expect(answerAccess(http, access)).toBe(1));
    await fixture.whenStable();
    return fixture;
  }

  it('lets a speaker who learns no set record a wish, listen to it and save it as a card', async () => {
    const mic = await microphone();
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic);
    await open({
      languages: { chosen: null, languages: [], learns: [], labelIds: [] },
      toRecord: [wish('a', 'please', { wishedBy: 'Mina', canWithdraw: false })],
    });

    await expect.element(page.getByText('1 word waits for your voice.')).toBeVisible();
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

    await expect.element(page.getByText('Saved: 3afak (please). No word waits for your voice.')).toBeVisible();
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

  it('shows an editor only the wishes of the language chosen', async () => {
    const fixture = await open({
      languages: BOTH,
      access: ['can_record set:darija', 'can_record set:german'],
      toRecord: [wish('a', 'please'), wish('b', 'thank you', { language: 'german' })],
    });
    await expect.element(page.getByRole('form', { name: 'please' })).toBeVisible();
    expect(page.getByRole('form', { name: 'thank you' }).elements()).toHaveLength(0);
    await expect.element(page.getByText('1 word waits for your voice.')).toBeVisible();

    TestBed.inject(Dispatcher).dispatch(languageSwitchEvents.languageChosen({ language: 'german' }));
    http.expectOne({ method: 'PUT', url: '/api/learn/language/german' }).flush({ ...BOTH, chosen: 'german' });
    await vi.waitFor(() => expect(answerAccess(http, ['can_record set:darija', 'can_record set:german'])).toBe(1));
    await fixture.whenStable();

    await expect.element(page.getByRole('form', { name: 'thank you' })).toBeVisible();
    expect(page.getByRole('form', { name: 'please' }).elements()).toHaveLength(0);
  });

  it('shows a learner of German who speaks Darija the Darija wishes, though German is chosen', async () => {
    await open({ languages: LEARNS_GERMAN, toRecord: [wish('a', 'please')] });
    await expect.element(page.getByRole('form', { name: 'please' })).toBeVisible();
  });

  it('says when no word waits, and shows one as soon as the stream says so', async () => {
    await open();
    await expect.element(page.getByText('No word waits for your voice.')).toBeVisible();

    stream.next('wishes-changed');
    http.expectOne('/api/learn/wishes/to-record').flush([wish('c', 'thank you', { language: 'german' })]);
    await expect.element(page.getByRole('form', { name: 'thank you' }).getByRole('textbox', { name: 'German' })).toBeVisible();
  });
});
