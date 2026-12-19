import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import type { LearnCardDto, LearnLabelDto, LearnSourceDto } from '@jost/models';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';
import { page, userEvent } from 'vitest/browser';
import { MarkingPageComponent } from './marking-page.component';

const SOURCE: LearnSourceDto = {
  id: 's1',
  language: 'darija',
  durationMs: 4000,
  // In local time, as the heading shows it
  createdAt: new Date(2026, 11, 12, 10, 0).toISOString(),
  doneAt: null,
  cardCount: 1,
  labelIds: [],
};

const LABELS: LearnLabelDto[] = [
  { id: 2, name: 'Greetings', color: 'mint' },
  { id: 5, name: 'Market', color: 'amber' },
];

function cardDto(id: string, overrides: Partial<LearnCardDto> = {}): LearnCardDto {
  return {
    id,
    language: 'darija',
    front: 'smahli',
    back: 'excuse me',
    usage: null,
    example: null,
    sourceId: 's1',
    startMs: 2000,
    endMs: 2800,
    clip: `${id}-1.m4a`,
    due: '2026-12-13T10:00:00.000Z',
    status: 'new',
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    createdAt: '2026-12-12T10:00:00.000Z',
    labelIds: [],
    ...overrides,
  };
}

/** A WAV file of silence: decodes in every browser, no codec needed. */
function silentWav(seconds: number, sampleRate = 48_000): ArrayBuffer {
  const bytes = Math.round(seconds * sampleRate) * 2;
  const view = new DataView(new ArrayBuffer(44 + bytes));
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + bytes, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, bytes, true);
  return view.buffer;
}

describe('MarkingPageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    // The page's own route, so links relative to it resolve as in the app
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'capture/:language/:sourceId', component: MarkingPageComponent }], withComponentInputBinding()),
      ],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  /** Opens the page by its address and answers what it asks for. */
  async function open(cards: LearnCardDto[] = [cardDto('a')], source = SOURCE) {
    const fixture = TestBed.createComponent(MarkingPageComponent);
    fixture.componentRef.setInput('language', source.language);
    fixture.componentRef.setInput('sourceId', 's1');
    fixture.detectChanges();
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne(`/api/learn/sets/${source.language}/sources`).flush([source]);
    http.expectOne(`/api/learn/sets/${source.language}/cards`).flush(cards);
    http.expectOne('/api/learn/labels').flush(LABELS);
    http.expectOne('/api/learn/sources/s1/audio').flush(silentWav(4));
    await expect.element(page.getByRole('slider', { name: 'Start' })).toBeVisible();
    return fixture;
  }

  it('goes back to the list of recordings', async () => {
    const harness = await RouterTestingHarness.create();
    await harness.navigateByUrl('/capture/darija/s1');
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/sources').flush([SOURCE]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);
    http.expectOne('/api/learn/labels').flush(LABELS);
    http.expectOne('/api/learn/sources/s1/audio').flush(silentWav(1));

    await expect.element(page.getByRole('link', { name: '← Recordings' })).toHaveAttribute('href', '/capture');
  });

  it('shows the recording with its waveform and its cards', async () => {
    await open();

    await expect.element(page.getByRole('heading', { level: 1, name: 'Recording of 12 Dec 2026, 10:00' })).toBeVisible();
    await expect.element(page.getByRole('slider', { name: 'End' })).toHaveAttribute('aria-valuetext', '1.50 s');
    await expect.element(page.getByRole('button', { name: 'Play smahli' })).toBeVisible();
    await expect.element(page.getByRole('link', { name: '← Recordings' })).toBeVisible();
  });

  it('shows a recording of another set than the one chosen, from its address', async () => {
    // Darija is chosen; the address names the German set, whose recordings load
    await open([], { ...SOURCE, language: 'german' });

    await expect.element(page.getByRole('heading', { level: 1, name: 'Recording of 12 Dec 2026, 10:00' })).toBeVisible();
    await expect.element(page.getByLabelText('German')).toBeVisible();
    await expect.element(page.getByLabelText('German')).toHaveAttribute('lang', 'de');
    expect(page.getByLabelText('Darija (Arabizi)').elements()).toEqual([]);
  });

  it('saves a marked word as a card and goes on where it ended', async () => {
    await open([]);

    // Mark 0.20–1.50 s with the keyboard
    page.getByRole('slider', { name: 'Start' }).element().focus();
    await userEvent.keyboard('{Shift>}{ArrowRight}{ArrowRight}{/Shift}');
    await userEvent.fill(page.getByLabelText('Darija (Arabizi)'), 'salam');
    await userEvent.fill(page.getByLabelText('English'), 'hello');
    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));

    const create = http.expectOne('/api/learn/sources/s1/cards');
    expect(create.request.method).toBe('POST');
    expect(create.request.body).toEqual({ startMs: 200, endMs: 1500, front: 'salam', back: 'hello', usage: null, example: null, labelIds: [] });
    create.flush(cardDto('b', { front: 'salam', back: 'hello', startMs: 200, endMs: 1500 }));

    await expect.element(page.getByRole('button', { name: 'Play salam' })).toBeVisible();
    // Ready for the next word: empty form, keyboard in it, range after the last one
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveValue('');
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveFocus();
    await expect.element(page.getByRole('slider', { name: 'Start' })).toHaveAttribute('aria-valuetext', '1.50 s');
  });

  it('changes a card, cutting it again only when its range moved', async () => {
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Edit smahli' }));
    await expect.element(page.getByRole('heading', { name: 'Change "smahli"' })).toBeVisible();
    await expect.element(page.getByLabelText('English')).toHaveValue('excuse me');
    await expect.element(page.getByRole('slider', { name: 'Start' })).toHaveAttribute('aria-valuetext', '2.00 s');

    await userEvent.fill(page.getByLabelText('English'), 'sorry');
    await userEvent.click(page.getByRole('button', { name: 'Save', exact: true }));
    const textOnly = http.expectOne('/api/learn/cards/a');
    expect(textOnly.request.body).toEqual({ front: 'smahli', back: 'sorry', usage: null, example: null, labelIds: [] });
    textOnly.flush(cardDto('a', { back: 'sorry' }));
    await expect.element(page.getByRole('heading', { name: 'New card' })).toBeVisible();

    await userEvent.click(page.getByRole('button', { name: 'Edit smahli' }));
    page.getByRole('slider', { name: 'End' }).element().focus();
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.click(page.getByRole('button', { name: 'Save', exact: true }));
    expect(http.expectOne('/api/learn/cards/a').request.body).toMatchObject({ startMs: 2000, endMs: 2810 });
  });

  it('labels a new card like the one made last, and keeps the labels of a card changed', async () => {
    await open([
      cardDto('old', { front: 'labas', labelIds: [2], createdAt: '2026-12-12T09:00:00.000Z' }),
      cardDto('new', { front: 'b-shhal', startMs: 3000, endMs: 3500, labelIds: [5], createdAt: '2026-12-12T11:00:00.000Z' }),
    ]);

    await expect.element(page.getByRole('checkbox', { name: 'Market' })).toBeChecked();
    await expect.element(page.getByRole('checkbox', { name: 'Greetings' })).not.toBeChecked();
    await userEvent.click(page.getByRole('checkbox', { name: 'Greetings' }));
    await userEvent.fill(page.getByLabelText('Darija (Arabizi)'), 'khobz');
    await userEvent.fill(page.getByLabelText('English'), 'bread');
    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));
    const create = http.expectOne('/api/learn/sources/s1/cards');
    expect(create.request.body).toMatchObject({ front: 'khobz', labelIds: [2, 5] });
    create.flush(cardDto('khobz', { front: 'khobz', back: 'bread', startMs: 3500, endMs: 4000, labelIds: [2, 5], createdAt: '2026-12-12T12:00:00.000Z' }));
    await expect.element(page.getByRole('checkbox', { name: 'Greetings' })).toBeChecked();

    await userEvent.click(page.getByRole('button', { name: 'Edit labas' }));
    await expect.element(page.getByRole('checkbox', { name: 'Greetings' })).toBeChecked();
    await expect.element(page.getByRole('checkbox', { name: 'Market' })).not.toBeChecked();
  });

  it('locks the range and the card while it is saved', async () => {
    await open([]);

    await userEvent.fill(page.getByLabelText('Darija (Arabizi)'), 'wakha');
    await userEvent.fill(page.getByLabelText('English'), 'okay');
    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));

    await expect.element(page.getByLabelText('Darija (Arabizi)')).toBeDisabled();
    await expect.element(page.getByRole('slider', { name: 'Start' })).toHaveAttribute('aria-disabled', 'true');
    http.expectOne('/api/learn/sources/s1/cards').flush(cardDto('b', { front: 'wakha', back: 'okay', startMs: 0, endMs: 1500 }));
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toBeEnabled();
  });

  it('gives the keyboard back to the card when its change is cancelled, and to the list after deleting', async () => {
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Edit smahli' }));
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveFocus();
    await userEvent.click(page.getByRole('button', { name: 'Cancel' }));
    await expect.element(page.getByRole('button', { name: 'Edit smahli' })).toHaveFocus();

    await userEvent.click(page.getByRole('button', { name: 'Delete smahli' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete' }));
    http.expectOne('/api/learn/cards/a').flush(null);
    await expect.element(page.getByRole('heading', { name: 'Cards from this recording' })).toHaveFocus();
    await expect.element(page.getByText('No cards yet. Mark a word above and save it.')).toBeVisible();
  });

  it('says when the cards cannot be loaded, and tries again', async () => {
    const fixture = TestBed.createComponent(MarkingPageComponent);
    fixture.componentRef.setInput('language', 'darija');
    fixture.componentRef.setInput('sourceId', 's1');
    fixture.detectChanges();
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/sources').flush({ message: 'Bad gateway' }, { status: 502, statusText: 'Bad Gateway' });
    expect(http.expectOne('/api/learn/sets/darija/cards').cancelled).toBe(true);
    http.expectOne('/api/learn/sources/s1/audio').flush(silentWav(1));

    await expect.element(page.getByRole('alert')).toHaveTextContent('Bad gateway');
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/sources').flush([SOURCE]);
    http.expectOne('/api/learn/sets/darija/cards').flush([cardDto('a')]);
    await expect.element(page.getByRole('button', { name: 'Play smahli' })).toBeVisible();
  });

  it('marks the recording done after asking, keeping its cards', async () => {
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Done with this recording' }));
    const dialog = page.getByRole('dialog', { name: 'Done with this recording?' });
    // Enter must not delete: the safe choice has the keyboard
    await expect.element(dialog.getByRole('button', { name: 'Keep it' })).toHaveFocus();
    await expect.element(dialog.getByText('The card keeps its sound', { exact: false })).toBeVisible();
    await userEvent.click(dialog.getByRole('button', { name: 'Keep it' }));

    await userEvent.click(page.getByRole('button', { name: 'Done with this recording' }));
    await userEvent.click(dialog.getByRole('button', { name: 'Delete the sound' }));
    const done = http.expectOne('/api/learn/sources/s1/done');
    expect(done.request.method).toBe('POST');
    done.flush({ ...SOURCE, doneAt: '2026-12-13T12:00:00.000Z' });

    // No note on screen, only an announcement for a screen reader
    await expect.element(page.getByRole('status')).toHaveTextContent('This recording is done: its sound was deleted.');
    await expect.element(page.getByRole('status')).toHaveClass('visually-hidden');

    await expect.element(page.getByRole('slider', { name: 'Start' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('heading', { name: 'New card' })).not.toBeInTheDocument();
    await expect.element(page.getByRole('button', { name: 'Play smahli' })).toBeVisible();
    await expect.element(page.getByRole('heading', { name: 'Cards from this recording' })).toHaveFocus();
  });

  it('offers done only once there is a card to keep', async () => {
    await open([]);

    await expect.element(page.getByRole('heading', { name: 'New card' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Done with this recording' })).not.toBeInTheDocument();
  });

  it('changes only what a card of a done recording says', async () => {
    const fixture = TestBed.createComponent(MarkingPageComponent);
    fixture.componentRef.setInput('language', 'darija');
    fixture.componentRef.setInput('sourceId', 's1');
    fixture.detectChanges();
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/sources').flush([{ ...SOURCE, doneAt: '2026-12-13T12:00:00.000Z' }]);
    http.expectOne('/api/learn/sets/darija/cards').flush([cardDto('a')]);
    http.expectOne('/api/learn/sources/s1/audio').flush(new ArrayBuffer(0), { status: 410, statusText: 'Gone' });

    await userEvent.click(page.getByRole('button', { name: 'Edit smahli' }));
    await userEvent.fill(page.getByLabelText('English'), 'sorry');
    await userEvent.click(page.getByRole('button', { name: 'Save', exact: true }));
    const change = http.expectOne('/api/learn/cards/a');
    expect(change.request.body).toEqual({ front: 'smahli', back: 'sorry', usage: null, example: null, labelIds: [] });
    change.flush(cardDto('a', { back: 'sorry' }));

    // The form goes; the keyboard goes back to the card
    await expect.element(page.getByRole('button', { name: 'Edit smahli' })).toHaveFocus();
  });

  it('keeps what was typed when the card could not be saved', async () => {
    await open([]);

    await userEvent.fill(page.getByLabelText('Darija (Arabizi)'), 'wakha');
    await userEvent.fill(page.getByLabelText('English'), 'okay');
    await userEvent.click(page.getByRole('button', { name: 'Save & next' }));
    http
      .expectOne('/api/learn/sources/s1/cards')
      .flush({ message: 'A clip must be between 0.2 and 15 seconds long' }, { status: 400, statusText: 'Bad Request' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('A clip must be between 0.2 and 15 seconds long');
    await expect.element(page.getByLabelText('Darija (Arabizi)')).toHaveValue('wakha');
  });

  it('says when the sound cannot be loaded, and tries again', async () => {
    const fixture = TestBed.createComponent(MarkingPageComponent);
    fixture.componentRef.setInput('language', 'darija');
    fixture.componentRef.setInput('sourceId', 's1');
    fixture.detectChanges();
    http.expectOne('/api/learn/labels').flush(LABELS);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/sources').flush([SOURCE]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);
    // Asked for as bytes, the error answer comes as bytes too
    const notFound = new TextEncoder().encode(JSON.stringify({ message: 'Not found' })).buffer;
    http.expectOne('/api/learn/sources/s1/audio').flush(notFound, { status: 404, statusText: 'Not Found' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('Not found');
    await userEvent.click(page.getByRole('button', { name: 'Try again' }));
    http.expectOne('/api/learn/sources/s1/audio').flush(silentWav(1));
    await expect.element(page.getByRole('slider', { name: 'Start' })).toBeVisible();
  });
});
