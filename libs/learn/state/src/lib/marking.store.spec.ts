import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { userEvent } from 'vitest/browser';
import { learnApiEvents, markingPageEvents } from './learn-events';
import { toCard, toSource } from './learn-models';
import { DEFAULT_RANGE_MS, fitRange, MarkingStore } from './marking.store';
import { cardDto, languagesKnown, noLabels, sourceDto, wavFile } from './test-data';

describe('MarkingStore', () => {
  let store: InstanceType<typeof MarkingStore>;
  let http: HttpTestingController;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(MarkingStore);
    http = TestBed.inject(HttpTestingController);
    dispatcher = TestBed.inject(Dispatcher);
    languagesKnown(dispatcher);
    noLabels(dispatcher);
  });

  afterEach(() => {
    dispatcher.dispatch(markingPageEvents.closed());
    http.verify();
  });

  /** The library the page loads along, with the length the server measured. */
  function answerLibrary(durationMs = 4000, sourceId = 'source-1') {
    http.expectOne('/api/learn/sets/darija/sources').flush([sourceDto(sourceId, { durationMs })]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);
  }

  async function open(seconds = 4, sourceId = 'source-1') {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId, language: 'darija' }));
    answerLibrary(seconds * 1000, sourceId);
    http.expectOne(`/api/learn/sources/${sourceId}/audio`).flush(wavFile(seconds, seconds / 2));
    await expect.poll(() => store.status()).toBe('ready');
  }

  it('loads and decodes the recording, with a first range of about a word', async () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    expect(store.status()).toBe('loading');
    const request = http.expectOne('/api/learn/sources/source-1/audio');
    expect(request.request.responseType).toBe('arraybuffer');
    request.flush(wavFile(4, 2));
    answerLibrary();

    await expect.poll(() => store.status()).toBe('ready');
    expect(store.durationMs()).toBe(4000);
    expect(store.range()).toEqual({ startMs: 0, endMs: DEFAULT_RANGE_MS });
    // Quiet first half, loud second half
    const peaks = store.peaks();
    expect(peaks.length).toBeGreaterThan(100);
    expect(peaks[0]).toBe(0);
    expect(peaks[peaks.length - 1]).toBeGreaterThan(0.7);
  });

  it('keeps the sound when the same recording opens again, and loads another one', async () => {
    await open();
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectNone('/api/learn/sources/source-1/audio');
    expect(store.status()).toBe('ready');

    // Not in the library loaded before: the decoded length is all there is
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-2', language: 'darija' }));
    expect(store.audio()).toBeNull();
    http.expectOne('/api/learn/sources/source-2/audio').flush(wavFile(1));
    await expect.poll(() => store.durationMs()).toBe(1000);
  });

  it('lets a range go no further than the length the server measured', async () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectOne('/api/learn/sources/source-1/audio').flush(wavFile(4));
    // The decoder counts 4000 ms, ffprobe 3960 ms: the server checks against its own
    answerLibrary(3960);
    await expect.poll(() => store.status()).toBe('ready');

    expect(store.durationMs()).toBe(3960);
    dispatcher.dispatch(markingPageEvents.rangeChanged({ startMs: 3700, endMs: 4000 }));
    expect(store.range()).toEqual({ startMs: 3700, endMs: 3960 });
  });

  it('knows a done recording by its sound being gone', async () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectOne('/api/learn/sets/darija/sources').flush([sourceDto('source-1', { doneAt: '2026-12-13T09:00:00.000Z' })]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);
    http.expectOne('/api/learn/sources/source-1/audio').flush(null, { status: 410, statusText: 'Gone' });
    expect(store.status()).toBe('done');
  });

  it('lets the sound go when the recording is marked done, ending what plays and an open change', async () => {
    await open();
    await userEvent.click(document.body);
    dispatcher.dispatch(markingPageEvents.cardChosen({ id: 'a', range: { startMs: 2000, endMs: 2600 } }));
    dispatcher.dispatch(markingPageEvents.loopToggled());
    dispatcher.dispatch(markingPageEvents.previewStarted());
    expect(store.playing()).toBe(true);

    dispatcher.dispatch(learnApiEvents.sourceUpdated(toSource(sourceDto('source-1', { doneAt: '2026-12-13T09:00:00.000Z' }), '/api')));
    expect(store.status()).toBe('done');
    expect(store.audio()).toBeNull();
    expect(store.playing()).toBe(false);
    expect(store.editingCardId()).toBeNull();
  });

  it('keeps the range of a card chosen in a done recording as it was cut', async () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    http.expectOne('/api/learn/sets/darija/sources').flush([sourceDto('source-1', { doneAt: '2026-12-13T09:00:00.000Z' })]);
    http.expectOne('/api/learn/sets/darija/cards').flush([]);
    http.expectOne('/api/learn/sources/source-1/audio').flush(null, { status: 410, statusText: 'Gone' });

    dispatcher.dispatch(markingPageEvents.cardChosen({ id: 'a', range: { startMs: 2000, endMs: 2600 } }));
    expect(store.range()).toEqual({ startMs: 2000, endMs: 2600 });
  });

  it('lets the sound go when the page closes', async () => {
    await open();
    dispatcher.dispatch(markingPageEvents.closed());
    expect(store.audio()).toBeNull();
    expect(store.status()).toBe('idle');
  });

  it('says why the sound could not be loaded or read', async () => {
    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-1', language: 'darija' }));
    answerLibrary();
    const notFound = new TextEncoder().encode(JSON.stringify({ message: 'Recording not found' })).buffer;
    http.expectOne('/api/learn/sources/source-1/audio').flush(notFound, { status: 404, statusText: 'Not Found' });
    expect(store.status()).toBe('failed');
    expect(store.error()).toBe('Recording not found');

    dispatcher.dispatch(markingPageEvents.opened({ sourceId: 'source-2', language: 'darija' }));
    http.expectOne('/api/learn/sources/source-2/audio').flush(new TextEncoder().encode('not audio').buffer);
    await expect.poll(() => store.status()).toBe('failed');
    expect(store.error()).toBe('The sound could not be read.');
  });

  it('keeps a range inside the recording and as long as a clip may be', () => {
    expect(fitRange({ startMs: -50, endMs: 600.4 }, 4000)).toEqual({ startMs: 0, endMs: 600 });
    expect(fitRange({ startMs: 3950, endMs: 5000 }, 4000)).toEqual({ startMs: 3800, endMs: 4000 });
    expect(fitRange({ startMs: 1000, endMs: 1100 }, 4000)).toEqual({ startMs: 1000, endMs: 1200 });
    expect(fitRange({ startMs: 0, endMs: 60_000 }, 120_000)).toEqual({ startMs: 0, endMs: 15_000 });
    // Shorter than the shortest clip: all of it
    expect(fitRange({ startMs: 0, endMs: 1500 }, 150)).toEqual({ startMs: 0, endMs: 150 });
  });

  it('starts the next range where the saved card ends', async () => {
    await open();
    dispatcher.dispatch(markingPageEvents.rangeChanged({ startMs: 500, endMs: 1300 }));
    expect(store.range()).toEqual({ startMs: 500, endMs: 1300 });

    dispatcher.dispatch(learnApiEvents.cardCreated(toCard(cardDto('a', { startMs: 500, endMs: 1300 }), '/api')));
    expect(store.saved()).toBe(1);
    expect(store.range()).toEqual({ startMs: 1300, endMs: 1300 + DEFAULT_RANGE_MS });

    // A card of another recording, saved meanwhile, changes nothing here
    dispatcher.dispatch(learnApiEvents.cardCreated(toCard(cardDto('b', { sourceId: 'source-9' }), '/api')));
    expect(store.saved()).toBe(1);
  });

  it('edits a card with its range and ends the edit once it is saved', async () => {
    await open();
    dispatcher.dispatch(markingPageEvents.cardChosen({ id: 'a', range: { startMs: 2000, endMs: 2600 } }));
    expect(store.editingCardId()).toBe('a');
    expect(store.range()).toEqual({ startMs: 2000, endMs: 2600 });

    dispatcher.dispatch(learnApiEvents.cardUpdated(toCard(cardDto('b'), '/api')));
    expect(store.editingCardId()).toBe('a');
    dispatcher.dispatch(learnApiEvents.cardUpdated(toCard(cardDto('a'), '/api')));
    expect(store.editingCardId()).toBeNull();
    expect(store.saved()).toBe(1);

    dispatcher.dispatch(markingPageEvents.cardChosen({ id: 'a', range: { startMs: 2000, endMs: 2600 } }));
    dispatcher.dispatch(markingPageEvents.cardEditCancelled());
    expect(store.editingCardId()).toBeNull();
  });

  describe('preview', () => {
    // Browsers play sound only after the user did something on the page
    beforeEach(() => userEvent.click(document.body));

    it('plays the range once and stops by itself', async () => {
      await open();
      dispatcher.dispatch(markingPageEvents.rangeChanged({ startMs: 2000, endMs: 2200 }));
      dispatcher.dispatch(markingPageEvents.previewStarted());
      expect(store.playing()).toBe(true);
      await expect.poll(() => store.playing(), { timeout: 3000 }).toBe(false);
    });

    it('loops until it is stopped', async () => {
      await open();
      dispatcher.dispatch(markingPageEvents.rangeChanged({ startMs: 2000, endMs: 2200 }));
      dispatcher.dispatch(markingPageEvents.loopToggled());
      dispatcher.dispatch(markingPageEvents.previewStarted());
      await new Promise(resolve => setTimeout(resolve, 600));
      expect(store.playing()).toBe(true);

      dispatcher.dispatch(markingPageEvents.previewStopped());
      expect(store.playing()).toBe(false);
    });

    it('starts again the new way when the loop is turned off while it plays, and then ends', async () => {
      await open();
      dispatcher.dispatch(markingPageEvents.rangeChanged({ startMs: 2000, endMs: 2200 }));
      dispatcher.dispatch(markingPageEvents.loopToggled());
      dispatcher.dispatch(markingPageEvents.previewStarted());
      await new Promise(resolve => setTimeout(resolve, 500));

      dispatcher.dispatch(markingPageEvents.loopToggled());
      expect(store.playing()).toBe(true);
      await expect.poll(() => store.playing(), { timeout: 3000 }).toBe(false);
    });

    it("ends the preview when a card's clip is played, or the page closes", async () => {
      await open();
      dispatcher.dispatch(markingPageEvents.loopToggled());
      dispatcher.dispatch(markingPageEvents.previewStarted());
      dispatcher.dispatch(markingPageEvents.clipPlayed({ url: '/api/learn/clips/missing.m4a' }));
      expect(store.playing()).toBe(false);

      dispatcher.dispatch(markingPageEvents.previewStarted());
      dispatcher.dispatch(markingPageEvents.closed());
      expect(store.playing()).toBe(false);
    });

    it('does not start without sound', () => {
      dispatcher.dispatch(markingPageEvents.previewStarted());
      expect(store.playing()).toBe(false);
    });
  });
});
