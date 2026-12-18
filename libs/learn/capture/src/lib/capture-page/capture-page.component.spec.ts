import { TestBed } from '@angular/core/testing';
import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { LearnCardDto, LearnLabelDto, LearnSourceDto } from '@jost/models';
import { page, userEvent } from 'vitest/browser';
import { CapturePageComponent } from './capture-page.component';
import { answerLanguages, darijaOnly } from '@jost/learn/state/testing';

const SOURCE: LearnSourceDto = {
  id: 's1',
  language: 'darija',
  title: 'Excuse me',
  reelUrl: 'https://www.instagram.com/reel/abc',
  creator: 'darija.daily',
  durationMs: 30_000,
  createdAt: '2026-12-12T10:00:00.000Z',
  doneAt: null,
  cardCount: 2,
  labelIds: [3],
};
const MARKET: LearnSourceDto = { ...SOURCE, id: 's2', title: 'At the souk', cardCount: 1, labelIds: [2] };
const LABELS: LearnLabelDto[] = [
  { id: 3, name: 'Food & drink', color: 'sand' },
  { id: 2, name: 'Shopping & souk', color: 'coral' },
];

/** Labels sit on cards (ADR 0010): a recording shows those of its cards. */
function cardDto(id: string, sourceId: string, labelIds: number[]): LearnCardDto {
  return {
    id,
    language: 'darija',
    front: `word ${id}`,
    back: 'meaning',
    usage: null,
    example: null,
    sourceId,
    startMs: 0,
    endMs: 800,
    clip: `${id}-1.m4a`,
    due: '2026-12-13T10:00:00.000Z',
    status: 'new',
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    createdAt: '2026-12-12T10:00:00.000Z',
    labelIds,
  };
}
const CARDS = [cardDto('a', 's1', [3]), cardDto('b', 's1', [3]), cardDto('c', 's2', [2])];

describe('CapturePageComponent', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])] });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    http.verify();
  });

  /** Opens the page and answers the library it asks for. */
  async function open(sources: LearnSourceDto[] = [SOURCE], labels = LABELS, cards = CARDS): Promise<void> {
    TestBed.createComponent(CapturePageComponent).detectChanges();
    http.expectOne('/api/learn/labels').flush(labels);
    answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));
    http.expectOne('/api/learn/sets/darija/sources').flush(sources);
    http.expectOne('/api/learn/sets/darija/cards').flush(cards.filter(card => sources.some(source => source.id === card.sourceId)));
    await expect.element(page.getByRole('heading', { name: 'Recordings' })).toBeVisible();
  }

  it('lists the recordings', async () => {
    await open();

    await expect.element(page.getByRole('heading', { name: 'Excuse me' })).toBeVisible();
  });

  it('uploads a chosen file with its details and shows how far it got', async () => {
    await open([]);

    const file = new File(['not really a video'], 'smahli-reel.mp4', { type: 'video/mp4' });
    await userEvent.upload(page.getByLabelText('Choose a file'), file);
    await expect.element(page.getByText('Ready to upload: smahli-reel.mp4')).toBeVisible();
    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveValue('smahli-reel');

    await userEvent.fill(page.getByRole('textbox', { name: 'Title' }), 'Excuse me');
    await userEvent.fill(page.getByRole('textbox', { name: 'Creator (optional)' }), 'darija.daily');
    await userEvent.click(page.getByRole('button', { name: 'Upload' }));

    const upload = http.expectOne('/api/learn/sets/darija/sources');
    const body = upload.request.body as FormData;
    expect(body.get('title')).toBe('Excuse me');
    expect(body.get('creator')).toBe('darija.daily');
    expect(body.get('reelUrl')).toBeNull();
    expect((body.get('file') as File).name).toBe('smahli-reel.mp4');

    upload.event({ type: HttpEventType.UploadProgress, loaded: 40, total: 100 });
    await expect.element(page.getByText('Uploading… 40 %')).toBeVisible();
    upload.event({ type: HttpEventType.UploadProgress, loaded: 100, total: 100 });
    await expect.element(page.getByRole('status')).toHaveTextContent('Converting the sound…');

    upload.flush({ ...SOURCE, cardCount: 0 });
    await expect.element(page.getByRole('heading', { name: 'Excuse me' })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Record a tab' })).toBeVisible();
  });

  it('keeps the file to try again when the upload fails', async () => {
    await open([]);
    await userEvent.upload(page.getByLabelText('Choose a file'), new File(['x'], 'reel.mp4', { type: 'video/mp4' }));
    await userEvent.click(page.getByRole('button', { name: 'Upload' }));

    http.expectOne('/api/learn/sets/darija/sources').flush({ message: 'No audio found in this file' }, { status: 415, statusText: 'Unsupported Media Type' });

    await expect.element(page.getByRole('alert')).toHaveTextContent('No audio found in this file');
    await expect.element(page.getByText('Ready to upload: reel.mp4')).toBeVisible();
  });

  it('records a tab: waits for the browser, and explains a share without sound', async () => {
    let share: (stream: MediaStream) => void = () => undefined;
    vi.spyOn(navigator.mediaDevices, 'getDisplayMedia').mockReturnValue(new Promise(resolve => (share = resolve)));
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Record a tab' }));
    await expect.element(page.getByRole('status')).toHaveTextContent('Choose the tab in your browser\'s window and turn on "Share tab audio".');

    // Shared without sound: the page says what to do instead
    share(new MediaStream(document.createElement('canvas').captureStream().getVideoTracks()));
    await expect.element(page.getByRole('alert')).toHaveTextContent('No sound was shared. Choose a tab and turn on "Share tab audio".');
    await expect.element(page.getByRole('button', { name: 'Record a tab' })).toBeVisible();
  });

  it('records the microphone: waits for the browser, then names the draft after the way', async () => {
    let allow: (stream: MediaStream) => void = () => undefined;
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockReturnValue(new Promise(resolve => (allow = resolve)));
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Record with the microphone' }));
    await expect.element(page.getByRole('status')).toHaveTextContent('Allow the microphone when your browser asks.');

    // A tone for the voice, after a click as sound needs one
    await userEvent.click(document.body);
    const context = new AudioContext();
    await context.resume();
    const tone = context.createOscillator();
    const sink = context.createMediaStreamDestination();
    tone.connect(sink);
    tone.start();
    allow(sink.stream);

    await expect.element(page.getByRole('button', { name: 'Stop recording' })).toHaveFocus();
    await new Promise(resolve => setTimeout(resolve, 300));
    await userEvent.click(page.getByRole('button', { name: 'Stop recording' }));

    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    expect((page.getByRole('textbox', { name: 'Title' }).element() as HTMLInputElement).value).toMatch(/^voice-recording-\d{4}-\d{2}-\d{2}-\d{4}$/);
    await context.close();
  });

  it('gives the keyboard back to the button when the microphone is refused after asking', async () => {
    let refuse: (error: unknown) => void = () => undefined;
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)));
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Record with the microphone' }));
    // While the browser asks, the buttons are gone and with them the keyboard's place
    await expect.element(page.getByRole('status')).toHaveTextContent('Allow the microphone when your browser asks.');
    refuse(new DOMException('denied', 'NotAllowedError'));

    await expect.element(page.getByRole('alert')).toHaveTextContent('The microphone may not be used. Allow it for this site in the browser, then try again.');
    await expect.element(page.getByRole('button', { name: 'Record with the microphone' })).toHaveFocus();
  });

  it('deletes a recording after asking', async () => {
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Delete Excuse me' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete' }));

    const request = http.expectOne('/api/learn/sources/s1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await expect.element(page.getByText('No recordings yet. Record or choose a file above.')).toBeVisible();
  });

  it('records a tab: the keyboard moves to Stop, the time runs, and after stopping to the title', async () => {
    // A tab with sound: a tone, after a click as sound needs one
    await userEvent.click(document.body);
    const context = new AudioContext();
    await context.resume();
    const tone = context.createOscillator();
    const sink = context.createMediaStreamDestination();
    tone.connect(sink);
    tone.start();
    const video = document.createElement('canvas').captureStream().getVideoTracks();
    vi.spyOn(navigator.mediaDevices, 'getDisplayMedia').mockResolvedValue(new MediaStream([...video, ...sink.stream.getAudioTracks()]));
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Record a tab' }));

    await expect.element(page.getByRole('button', { name: 'Stop recording' })).toHaveFocus();
    await expect.element(page.getByRole('status')).toHaveTextContent('Recording…');
    await expect.element(page.getByRole('timer')).toHaveTextContent('0:00');
    await new Promise(resolve => setTimeout(resolve, 300));
    await userEvent.click(page.getByRole('button', { name: 'Stop recording' }));

    await expect.element(page.getByRole('textbox', { name: 'Title' })).toHaveFocus();
    expect((page.getByRole('textbox', { name: 'Title' }).element() as HTMLInputElement).value).toMatch(/^tab-recording-\d{4}-\d{2}-\d{2}-\d{4}$/);
    await context.close();
  });

  it('shows a failed upload where it was started', async () => {
    await open();
    await userEvent.upload(page.getByLabelText('Choose a file'), new File(['x'], 'reel.mp4', { type: 'video/mp4' }));
    await userEvent.click(page.getByRole('button', { name: 'Upload' }));

    http.expectOne('/api/learn/sets/darija/sources').flush({ message: 'No audio found in this file' }, { status: 415, statusText: 'Unsupported Media Type' });

    const panel = page.getByRole('region', { name: 'New recording' });
    await expect.element(panel.getByRole('alert')).toHaveTextContent('No audio found in this file');
  });

  describe('labels', () => {
    it('shows only the recordings with the labels chosen', async () => {
      await open([SOURCE, MARKET]);

      await userEvent.click(page.getByText(/^Show recordings with the labels:/));
      await userEvent.click(page.getByRole('group', { name: 'Show recordings with the labels' }).getByRole('button', { name: 'Shopping & souk' }));

      await expect.element(page.getByRole('heading', { name: 'At the souk' })).toBeVisible();
      await expect.element(page.getByRole('heading', { name: 'Excuse me' })).not.toBeInTheDocument();
    });

    it('says when no recording has the labels chosen', async () => {
      await open([SOURCE]);

      await userEvent.click(page.getByText(/^Show recordings with the labels:/));
      await userEvent.click(page.getByRole('button', { name: 'Shopping & souk' }));

      await expect.element(page.getByText('No recordings have these labels.')).toBeVisible();
      await expect.element(page.getByRole('button', { name: 'Shopping & souk' })).toHaveFocus();
    });

    it('puts a label on every card of a recording', async () => {
      await open([SOURCE]);

      await userEvent.click(page.getByRole('button', { name: 'Labels of the cards of Excuse me' }));
      await userEvent.click(page.getByRole('checkbox', { name: 'Shopping & souk' }));
      await userEvent.click(page.getByRole('button', { name: 'Save' }));

      const request = http.expectOne('/api/learn/sources/s1/card-labels');
      expect(request.request.method).toBe('PATCH');
      expect(request.request.body).toEqual({ add: [2], remove: [] });
      request.flush({ ...SOURCE, labelIds: [2, 3] });
      const labels = page.getByRole('list', { name: 'Labels' });
      await expect.element(labels.getByText('Shopping & souk')).toBeVisible();
    });

    it('makes a new label under "Manage labels"', async () => {
      await open([SOURCE]);

      await userEvent.click(page.getByText('Manage labels'));
      await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'Animals');
      await userEvent.click(page.getByRole('button', { name: 'Add label' }));
      http.expectOne('/api/learn/labels').flush({ id: 11, name: 'Animals', color: 'mint' });
      answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));

      await expect.element(page.getByRole('button', { name: 'Edit Animals' })).toBeVisible();
      await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('');
    });

    it('says why a label could not be made', async () => {
      await open([SOURCE]);

      await userEvent.click(page.getByText('Manage labels'));
      await userEvent.fill(page.getByRole('textbox', { name: 'Name' }), 'food & drink');
      await userEvent.click(page.getByRole('button', { name: 'Add label' }));
      http.expectOne('/api/learn/labels').flush({ message: 'There is a label with this name already' }, { status: 409, statusText: 'Conflict' });
      answerLanguages(http, darijaOnly(LABELS.map(label => label.id)));

      await expect.element(page.getByRole('alert')).toHaveTextContent('There is a label with this name already');
      await expect.element(page.getByRole('textbox', { name: 'Name' })).toHaveValue('food & drink');
    });
  });
});
