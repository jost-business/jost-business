import { TestBed } from '@angular/core/testing';
import { HttpEventType, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import type { LearnSourceDto } from '@jost/models';
import { page, userEvent } from 'vitest/browser';
import { CapturePageComponent } from './capture-page.component';

const SOURCE: LearnSourceDto = {
  id: 's1',
  title: 'Excuse me',
  reelUrl: 'https://www.instagram.com/reel/abc',
  creator: 'darija.daily',
  durationMs: 30_000,
  createdAt: '2026-12-12T10:00:00.000Z',
  doneAt: null,
  cardCount: 2,
};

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
  async function open(sources: LearnSourceDto[] = [SOURCE]): Promise<void> {
    TestBed.createComponent(CapturePageComponent).detectChanges();
    http.expectOne('/api/learn/sources').flush(sources);
    http.expectOne('/api/learn/cards').flush([]);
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

    const upload = http.expectOne('/api/learn/sources');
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

    http.expectOne('/api/learn/sources').flush({ message: 'No audio found in this file' }, { status: 415, statusText: 'Unsupported Media Type' });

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

  it('deletes a recording after asking', async () => {
    await open();

    await userEvent.click(page.getByRole('button', { name: 'Delete Excuse me' }));
    await userEvent.click(page.getByRole('dialog').getByRole('button', { name: 'Delete' }));

    const request = http.expectOne('/api/learn/sources/s1');
    expect(request.request.method).toBe('DELETE');
    request.flush(null);
    await expect.element(page.getByText('No recordings yet. Record a tab or choose a file above.')).toBeVisible();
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

    http.expectOne('/api/learn/sources').flush({ message: 'No audio found in this file' }, { status: 415, statusText: 'Unsupported Media Type' });

    const panel = page.getByRole('region', { name: 'New recording' });
    await expect.element(panel.getByRole('alert')).toHaveTextContent('No audio found in this file');
  });
});
