import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { Dispatcher } from '@ngrx/signals/events';
import { userEvent } from 'vitest/browser';
import { NEVER } from 'rxjs';
import { capturePageEvents, learnApiEvents, microphoneEvents, sourceRecorderEvents } from './learn-events';
import { recordTab } from './tab-recorder';
import { NewSourceStore } from './new-source.store';
import { sourceDto } from './test-data';
import { toSource } from './learn-models';

/**
 * What the browser's picker hands back when a tab is shared: a picture and,
 * if "Share tab audio" is on, its sound. Made of a canvas and a tone, so the
 * real MediaRecorder has something to record.
 */
const contexts: AudioContext[] = [];

async function sharedTab({ withAudio = true } = {}): Promise<{ stream: MediaStream; stopped: () => boolean }> {
  const canvas = document.createElement('canvas');
  const picture = canvas.captureStream();
  const tracks = [...picture.getVideoTracks()];
  if (withAudio) {
    const context = new AudioContext();
    contexts.push(context);
    const tone = context.createOscillator();
    const sink = context.createMediaStreamDestination();
    tone.connect(sink);
    tone.start();
    // Sound needs a click first, as in the app, where "Record a tab" is one
    await userEvent.click(document.body);
    await context.resume();
    tracks.push(...sink.stream.getAudioTracks());
  }
  const stream = new MediaStream(tracks);
  return { stream, stopped: () => tracks.every(track => track.readyState === 'ended') };
}

describe('NewSourceStore', () => {
  let store: InstanceType<typeof NewSourceStore>;
  let dispatcher: Dispatcher;

  beforeEach(() => {
    TestBed.configureTestingModule({ providers: [provideHttpClient(), provideHttpClientTesting()] });
    store = TestBed.inject(NewSourceStore);
    dispatcher = TestBed.inject(Dispatcher);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(contexts.splice(0).map(context => context.close()));
  });

  function shareTab(tab: Awaited<ReturnType<typeof sharedTab>>) {
    return vi.spyOn(navigator.mediaDevices, 'getDisplayMedia').mockResolvedValue(tab.stream);
  }

  it('records the sound of a shared tab until it is stopped, and keeps it as a draft', async () => {
    const tab = await sharedTab();
    const picker = shareTab(tab);

    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());
    expect(store.recorder()).toBe('asking');
    expect(picker).toHaveBeenCalledWith({ video: { displaySurface: 'browser' }, audio: true });
    await vi.waitFor(() => expect(store.recorder()).toBe('recording'));
    expect(store.startedAt()).toBeInstanceOf(Date);
    // Only the sound is recorded: the picture is stopped at once
    expect(tab.stream.getVideoTracks()[0].readyState).toBe('ended');

    await new Promise(resolve => setTimeout(resolve, 300));
    dispatcher.dispatch(capturePageEvents.recordingStopped());

    await vi.waitFor(() =>
      expect({ draft: !!store.draft(), error: store.error(), recorder: store.recorder() }).toEqual({ draft: true, error: null, recorder: 'idle' }),
    );
    expect(store.recorder()).toBe('idle');
    expect(store.draft()?.file.size).toBeGreaterThan(0);
    expect(store.draft()?.file.type).toMatch(/^audio\//);
    expect(store.draft()?.fileName).toMatch(/^tab-recording-\d{4}-\d{2}-\d{2}-\d{4}\.(webm|m4a)$/);
    expect(tab.stopped()).toBe(true);
  });

  it('ends the recording when the user stops sharing in the browser', async () => {
    const tab = await sharedTab();
    shareTab(tab);

    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());
    await vi.waitFor(() => expect(store.recorder()).toBe('recording'));
    await new Promise(resolve => setTimeout(resolve, 200));
    const audio = tab.stream.getAudioTracks()[0];
    audio.stop();
    audio.dispatchEvent(new Event('ended'));

    await vi.waitFor(() => expect(store.draft()).not.toBeNull());
    expect(store.recorder()).toBe('idle');
  });

  it('explains what to do when the tab was shared without its sound', async () => {
    const tab = await sharedTab({ withAudio: false });
    shareTab(tab);

    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());

    await vi.waitFor(() => expect(store.error()).toBe('No sound was shared. Choose a tab and turn on "Share tab audio".'));
    expect(store.recorder()).toBe('idle');
    expect(store.draft()).toBeNull();
    expect(tab.stopped()).toBe(true);
  });

  it('says so when the user closes the picker without sharing', async () => {
    vi.spyOn(navigator.mediaDevices, 'getDisplayMedia').mockRejectedValue(new DOMException('Permission denied', 'NotAllowedError'));

    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());

    await vi.waitFor(() => expect(store.error()).toBe('No tab was shared.'));
    expect(store.recorder()).toBe('idle');
  });

  it('opens the picker once when start is pressed twice', async () => {
    const picker = shareTab(await sharedTab());

    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());
    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());

    await vi.waitFor(() => expect(store.recorder()).toBe('recording'));
    expect(picker).toHaveBeenCalledTimes(1);
    dispatcher.dispatch(capturePageEvents.recordingStopped());
    await vi.waitFor(() => expect(store.recorder()).toBe('idle'));
  });

  /** What getUserMedia hands back: the tab's tone without its picture, as a voice would come. */
  async function microphone(): Promise<{ stream: MediaStream; stopped: () => boolean }> {
    const tab = await sharedTab();
    const audio = tab.stream.getAudioTracks();
    return { stream: new MediaStream(audio), stopped: () => audio.every(track => track.readyState === 'ended') };
  }

  it('records the microphone until it is stopped, and keeps it as a draft named after the way', async () => {
    const mic = await microphone();
    const asked = vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic.stream);

    dispatcher.dispatch(capturePageEvents.microphoneRecordingStarted());
    expect({ recorder: store.recorder(), way: store.way() }).toEqual({ recorder: 'asking', way: 'microphone' });
    expect(asked).toHaveBeenCalledWith({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    await vi.waitFor(() => expect(store.recorder()).toBe('recording'));

    await new Promise(resolve => setTimeout(resolve, 300));
    dispatcher.dispatch(capturePageEvents.recordingStopped());

    await vi.waitFor(() => expect(store.draft()).not.toBeNull());
    expect({ recorder: store.recorder(), way: store.way(), error: store.error() }).toEqual({ recorder: 'idle', way: null, error: null });
    expect(store.draft()?.file.size).toBeGreaterThan(0);
    expect(store.draft()?.fileName).toMatch(/^voice-recording-\d{4}-\d{2}-\d{2}-\d{4}\.(webm|m4a)$/);
    expect(mic.stopped()).toBe(true);
  });

  it('stops the microphone when the page is left, and keeps what was recorded', async () => {
    const mic = await microphone();
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue(mic.stream);

    dispatcher.dispatch(capturePageEvents.microphoneRecordingStarted());
    await vi.waitFor(() => expect(store.recorder()).toBe('recording'));
    await new Promise(resolve => setTimeout(resolve, 300));
    dispatcher.dispatch(capturePageEvents.closed());

    await vi.waitFor(() => expect(store.draft()).not.toBeNull());
    expect(store.recorder()).toBe('idle');
    expect(mic.stopped()).toBe(true);
  });

  it('says what to do when the microphone may not be used', async () => {
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockRejectedValue(new DOMException('denied', 'NotAllowedError'));

    dispatcher.dispatch(capturePageEvents.microphoneRecordingStarted());

    await vi.waitFor(() => expect(store.error()).toBe('The microphone may not be used. Allow it for this site in the browser, then try again.'));
    // The way stays, for the page to return to its button
    expect({ recorder: store.recorder(), way: store.way() }).toEqual({ recorder: 'idle', way: 'microphone' });
  });

  it('records one way at a time: a tab started while the microphone records is ignored', async () => {
    vi.spyOn(navigator.mediaDevices, 'getUserMedia').mockResolvedValue((await microphone()).stream);
    const picker = vi.spyOn(navigator.mediaDevices, 'getDisplayMedia');

    dispatcher.dispatch(capturePageEvents.microphoneRecordingStarted());
    await vi.waitFor(() => expect(store.recorder()).toBe('recording'));
    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());

    expect(picker).not.toHaveBeenCalled();
    expect(store.way()).toBe('microphone');
    dispatcher.dispatch(capturePageEvents.recordingStopped());
    await vi.waitFor(() => expect(store.recorder()).toBe('idle'));
  });

  it('leaves a word recorded for a wish alone', () => {
    dispatcher.dispatch(microphoneEvents.started({ startedAt: new Date() }));
    dispatcher.dispatch(microphoneEvents.finished({ file: new Blob(['word']) }));

    expect({ recorder: store.recorder(), draft: store.draft() }).toEqual({ recorder: 'idle', draft: null });
  });

  it('takes a chosen file as the draft, and drops it once uploaded or discarded', () => {
    const file = new File(['reel'], 'reel.mp4', { type: 'video/mp4' });

    dispatcher.dispatch(capturePageEvents.fileChosen({ file }));
    expect(store.draft()).toEqual({ file, fileName: 'reel.mp4' });

    dispatcher.dispatch(learnApiEvents.sourceCreated(toSource(sourceDto('s1'), '/api')));
    expect(store.draft()).toBeNull();

    dispatcher.dispatch(capturePageEvents.fileChosen({ file }));
    dispatcher.dispatch(capturePageEvents.draftDiscarded());
    expect(store.draft()).toBeNull();
  });

  it('stops sharing and reports failure when the recorder cannot start', async () => {
    const tab = await sharedTab();
    shareTab(tab);
    vi.spyOn(MediaRecorder.prototype, 'start').mockImplementation(() => {
      throw new DOMException('The track ended', 'InvalidStateError');
    });

    dispatcher.dispatch(capturePageEvents.tabRecordingStarted());

    await vi.waitFor(() => expect(store.error()).toBe('The tab could not be recorded.'));
    expect(store.recorder()).toBe('idle');
    expect(tab.stopped()).toBe(true);
  });
});

describe('recordTab', () => {
  afterEach(async () => {
    vi.restoreAllMocks();
    await Promise.all(contexts.splice(0).map(context => context.close()));
  });

  it('throws the recording away and stops sharing when unsubscribed while recording', async () => {
    const tab = await sharedTab();
    vi.spyOn(navigator.mediaDevices, 'getDisplayMedia').mockResolvedValue(tab.stream);
    const seen: string[] = [];

    const subscription = recordTab(NEVER).subscribe(event => seen.push(event.type));
    await vi.waitFor(() => expect(seen).toEqual([sourceRecorderEvents.started.type]));
    subscription.unsubscribe();
    await new Promise(resolve => setTimeout(resolve, 100));

    expect(seen).toEqual([sourceRecorderEvents.started.type]);
    expect(tab.stopped()).toBe(true);
  });

  it('stops sharing at once when unsubscribed while the picker is still open', async () => {
    const tab = await sharedTab();
    let share: (stream: MediaStream) => void = () => undefined;
    vi.spyOn(navigator.mediaDevices, 'getDisplayMedia').mockReturnValue(new Promise(resolve => (share = resolve)));
    const seen: string[] = [];

    recordTab(NEVER)
      .subscribe(event => seen.push(event.type))
      .unsubscribe();
    share(tab.stream);
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(seen).toEqual([]);
    expect(tab.stopped()).toBe(true);
  });
});
