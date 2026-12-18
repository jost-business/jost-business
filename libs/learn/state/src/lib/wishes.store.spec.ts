import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { userEvent } from 'vitest/browser';
import { Subject } from 'rxjs';
import type { LearnWishDto } from '@jost/models';
import { type AccountEvent, ACCOUNT_EVENTS } from '@jost/shared';
import { microphoneEvents, wishesPageEvents } from './learn-events';
import { recordMicrophone } from './microphone-recorder';
import { languagesKnown, noLabels } from './test-data';
import { WishesStore } from './wishes.store';

function wishDto(id: string, overrides: Partial<LearnWishDto> = {}): LearnWishDto {
  return {
    id,
    language: 'darija',
    meaning: `meaning ${id}`,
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

const contexts: AudioContext[] = [];

/** What getUserMedia hands back: a tone instead of a voice, so the real MediaRecorder has something to record. */
async function microphone(): Promise<{ stream: MediaStream; stopped: () => boolean }> {
  const context = new AudioContext();
  contexts.push(context);
  const tone = context.createOscillator();
  const sink = context.createMediaStreamDestination();
  tone.connect(sink);
  tone.start();
  // Sound needs a click first, as in the app, where "Record" is one
  await userEvent.click(document.body);
  await context.resume();
  const tracks = sink.stream.getAudioTracks();
  return { stream: sink.stream, stopped: () => tracks.every(track => track.readyState === 'ended') };
}

describe('WishesStore', () => {
  let store: InstanceType<typeof WishesStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;
  let stream: Subject<AccountEvent>;

  beforeEach(() => {
    stream = new Subject<AccountEvent>();
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting(), { provide: ACCOUNT_EVENTS, useValue: stream }] });
    store = TestBed.inject(WishesStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    noLabels(dispatcher);
  });

  afterEach(async () => {
    http.verify();
    vi.restoreAllMocks();
    await Promise.all(contexts.splice(0).map(context => context.close()));
  });

  function open(wishes = [wishDto('a')], toRecord = [wishDto('r', { canWithdraw: false })]) {
    dispatcher.dispatch(wishesPageEvents.opened());
    answer(wishes, toRecord);
  }

  function answer(wishes: LearnWishDto[], toRecord: LearnWishDto[]) {
    http.expectOne('/api/learn/sets/darija/wishes').flush(wishes);
    http.expectOne('/api/learn/wishes/to-record').flush(toRecord);
  }

  it('loads the wishes of the chosen set and those to record', () => {
    open();
    expect(store.status()).toBe('ready');
    expect(store.wishes().map(wish => wish.id)).toEqual(['a']);
    expect(store.toRecord().map(wish => wish.id)).toEqual(['r']);
  });

  it('loads again when the stream says something changed, only while the page is open', () => {
    open();
    stream.next('wishes-changed');
    answer([wishDto('a'), wishDto('b')], []);
    expect(store.wishes().map(wish => wish.id)).toEqual(['a', 'b']);
    expect(store.toRecord()).toEqual([]);
    // The lists stay shown while they load again
    stream.next('reconnected');
    expect(store.status()).toBe('ready');
    answer([], []);

    dispatcher.dispatch(wishesPageEvents.closed());
    stream.next('wishes-changed');
    http.expectNone('/api/learn/wishes/to-record');
  });

  it('sends a wish for the chosen set and shows it once saved; a refusal says why', () => {
    open([]);
    dispatcher.dispatch(wishesPageEvents.wished({ meaning: 'please', labelIds: [2], front: null, usage: null, example: null }));
    expect(store.wishing()).toBe(true);
    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    expect(request.request.body).toEqual({ meaning: 'please', labelIds: [2] });
    request.flush(wishDto('p', { meaning: 'please' }));
    expect(store.wishes().map(wish => wish.meaning)).toEqual(['please']);
    expect(store.wishesMade()).toBe(1);

    dispatcher.dispatch(wishesPageEvents.wished({ meaning: 'goodbye', labelIds: [], front: null, usage: null, example: null }));
    http
      .expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' })
      .flush({ message: 'Darija has this word already: bslama (goodbye)' }, { status: 409, statusText: 'Conflict' });
    expect(store.wishError()).toBe('Darija has this word already: bslama (goodbye)');
    expect(store.wishing()).toBe(false);
    expect(store.wishesMade()).toBe(1);
  });

  it('sends the word written ahead, with its notes', () => {
    open([]);
    dispatcher.dispatch(wishesPageEvents.wished({ meaning: 'water', labelIds: [], front: 'Wasser', usage: null, example: 'Ein Glas Wasser, bitte.' }));
    const request = http.expectOne({ method: 'POST', url: '/api/learn/sets/darija/wishes' });
    // Empty ones are left out, as the API takes no null for the word
    expect(request.request.body).toEqual({ meaning: 'water', labelIds: [], front: 'Wasser', example: 'Ein Glas Wasser, bitte.' });
  });

  it('withdraws a wish', () => {
    open();
    dispatcher.dispatch(wishesPageEvents.withdrawn({ id: 'a' }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/wishes/a' }).flush(null, { status: 204, statusText: 'No Content' });
    expect(store.wishes()).toEqual([]);
  });

  it('records a take with the microphone and saves it with the word as the wish card', async () => {
    const mic = await microphone();
    const asked = vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic.stream);
    open();

    dispatcher.dispatch(wishesPageEvents.recordingStarted({ wishId: 'r' }));
    expect(store.recordingWish()?.id).toBe('r');
    await vi.waitFor(() => expect(store.microphone()).toBe('recording'));
    expect(asked).toHaveBeenCalledWith({ audio: expect.objectContaining({ echoCancellation: true }) });
    await new Promise(resolve => setTimeout(resolve, 300));
    dispatcher.dispatch(wishesPageEvents.recordingStopped());
    await vi.waitFor(() => expect(store.take()).not.toBeNull());
    expect(store.microphone()).toBe('idle');
    expect(mic.stopped()).toBe(true);

    dispatcher.dispatch(wishesPageEvents.takeSaved({ wishId: 'r', front: '3afak', usage: null, example: 'Atini lma 3afak' }));
    expect(store.saving()).toBe(true);
    const request = http.expectOne({ method: 'POST', url: '/api/learn/wishes/r/card' });
    const body = request.request.body as FormData;
    expect([...body.keys()]).toEqual(['front', 'example', 'file']);
    expect(body.get('front')).toBe('3afak');
    expect((body.get('file') as File).size).toBeGreaterThan(0);
    request.flush({ cardId: 'c1', front: '3afak', back: 'meaning r', durationMs: 640 });

    expect(store.toRecord()).toEqual([]);
    expect(store.take()).toBeNull();
    expect(store.recorded()).toEqual({ cardId: 'c1', front: '3afak', back: 'meaning r', durationMs: 640 });
  });

  /** The recorder's own events, without a microphone: the browser never answers. */
  function noMicrophone() {
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockReturnValue(new Promise(() => undefined));
  }

  it('keeps the take when saving fails, to try again', () => {
    noMicrophone();
    open();
    dispatcher.dispatch(wishesPageEvents.recordingStarted({ wishId: 'r' }));
    dispatcher.dispatch(microphoneEvents.started({ startedAt: new Date() }));
    dispatcher.dispatch(microphoneEvents.finished({ file: new Blob(['x'], { type: 'audio/webm' }) }));

    dispatcher.dispatch(wishesPageEvents.takeSaved({ wishId: 'r', front: '3afak', usage: null, example: null }));
    http
      .expectOne('/api/learn/wishes/r/card')
      .flush({ message: 'Nothing was heard in the recording: record the word again' }, { status: 422, statusText: 'Unprocessable' });

    expect(store.recordError()).toBe('Nothing was heard in the recording: record the word again');
    expect(store.take()).not.toBeNull();
    expect(store.saving()).toBe(false);
  });

  it('drops a take whose wish someone else recorded meanwhile', () => {
    noMicrophone();
    open();
    dispatcher.dispatch(wishesPageEvents.recordingStarted({ wishId: 'r' }));
    dispatcher.dispatch(microphoneEvents.finished({ file: new Blob(['x']) }));
    stream.next('wishes-changed');
    answer([], []);
    expect(store.recordingFor()).toBeNull();
    expect(store.take()).toBeNull();
  });

  it('ends a recording whose wish someone else recorded meanwhile, letting go of the microphone', async () => {
    const mic = await microphone();
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic.stream);
    open(undefined, [wishDto('r'), wishDto('s')]);
    dispatcher.dispatch(wishesPageEvents.recordingStarted({ wishId: 'r' }));
    await vi.waitFor(() => expect(store.microphone()).toBe('recording'));

    stream.next('wishes-changed');
    answer([], [wishDto('s')]);
    expect(store.recordingFor()).toBeNull();
    expect(store.microphone()).toBe('idle');
    await vi.waitFor(() => expect(mic.stopped()).toBe(true));

    // The next wish records afresh, not with the old take
    const next = await microphone();
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(next.stream);
    dispatcher.dispatch(wishesPageEvents.recordingStarted({ wishId: 's' }));
    await vi.waitFor(() => expect(store.microphone()).toBe('recording'));
    expect(store.recordingFor()).toBe('s');
    dispatcher.dispatch(wishesPageEvents.closed());
  });

  it('counts a wish that is gone already as withdrawn, as after a second tap', () => {
    open();
    dispatcher.dispatch(wishesPageEvents.withdrawn({ id: 'a' }));
    http.expectOne({ method: 'DELETE', url: '/api/learn/wishes/a' }).flush({ message: 'Not found' }, { status: 404, statusText: 'Not Found' });
    expect(store.wishes()).toEqual([]);
    expect(store.withdrawError()).toBeNull();
  });

  it('says so when the microphone may not be used', async () => {
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockRejectedValue(new DOMException('denied', 'NotAllowedError'));
    open();
    dispatcher.dispatch(wishesPageEvents.recordingStarted({ wishId: 'r' }));
    await vi.waitFor(() => expect(store.recordError()).toBe('The microphone may not be used. Allow it for this site in the browser, then try again.'));
    expect(store.microphone()).toBe('idle');
  });
});

describe('recordMicrophone', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(contexts.splice(0).map(context => context.close()));
  });

  it('throws the take away and lets go of the microphone when unsubscribed', async () => {
    const mic = await microphone();
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic.stream);
    const seen: string[] = [];
    const subscription = recordMicrophone(new Subject()).subscribe(event => seen.push(event.type));
    await vi.waitFor(() => expect(seen).toEqual([microphoneEvents.started.type]));
    subscription.unsubscribe();
    await new Promise(resolve => setTimeout(resolve, 100));
    expect(seen).toEqual([microphoneEvents.started.type]);
    expect(mic.stopped()).toBe(true);
  });
});
