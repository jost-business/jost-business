import { computed, inject, Injector } from '@angular/core';
import { toObservable } from '@angular/core/rxjs-interop';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { catchError, combineLatest, EMPTY, filter, from, map, merge, Observable, of, switchMap, take } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { LEARN_CLIP_MAX_MS, LEARN_CLIP_MIN_MS } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { learnApiEvents, markingPageEvents, sourceAudioEvents } from './learn-events';
import type { LearnRange } from './learn-models';
import { LearnLibraryStore } from './library.store';

/** 'done': the recording's sound was deleted (ADR 0008); its cards remain. */
export type SourceAudioStatus = 'idle' | 'loading' | 'ready' | 'failed' | 'done';

/** How long a new range is when it starts: about one word. */
export const DEFAULT_RANGE_MS = 1500;
/** Bars the waveform is drawn from; enough for a wide screen, cheap to work out. */
const PEAK_COUNT = 1200;

interface MarkingState {
  sourceId: string | null;
  status: SourceAudioStatus;
  /** The decoded sound. Kept as it is: it is big and never changed. */
  audio: AudioBuffer | null;
  /** How far a range may go: the shorter of the decoded and the server's length, which the server checks against. */
  durationMs: number;
  range: LearnRange;
  /** The card whose range and text are being changed; null while making a new one. */
  editingCardId: string | null;
  playing: boolean;
  loop: boolean;
  /** Counts saved cards, so the card form starts empty again after each one. */
  saved: number;
  error: string | null;
}

const initialState: MarkingState = {
  sourceId: null,
  status: 'idle',
  audio: null,
  durationMs: 0,
  range: { startMs: 0, endMs: 0 },
  editingCardId: null,
  playing: false,
  loop: false,
  saved: 0,
  error: null,
};

/**
 * Marking words in one recording (ADR 0006): its sound decoded once, the
 * range the user marks, and playing that range exactly, from the decoded
 * samples rather than an <audio> element, whose seeking is only roughly right.
 * Saving a card goes through the library store like every other change.
 */
export const MarkingStore = signalStore(
  { providedIn: 'root' },

  withState(initialState),

  withComputed(({ audio }) => ({
    /** The loudest sample per bar, 0 to 1. */
    peaks: computed(() => {
      const buffer = audio();
      return buffer ? peaksOf(buffer, PEAK_COUNT) : [];
    }),
  })),

  withReducer(
    // The same recording again keeps its sound; another one starts over
    on(markingPageEvents.opened, ({ payload }, state) =>
      payload.sourceId === state.sourceId && state.status === 'ready'
        ? { editingCardId: null, playing: false, error: null }
        : { ...initialState, sourceId: payload.sourceId, status: 'loading' as const, loop: state.loop },
    ),
    on(sourceAudioEvents.decoded, ({ payload }, state) => {
      if (payload.sourceId !== state.sourceId) return {};
      const { audio, durationMs } = payload;
      return { status: 'ready' as const, audio, durationMs, range: fitRange({ startMs: 0, endMs: DEFAULT_RANGE_MS }, durationMs) };
    }),
    on(sourceAudioEvents.gone, ({ payload }, state) => (payload.sourceId === state.sourceId ? { status: 'done' as const } : {})),
    on(learnApiEvents.sourceUpdated, ({ payload }, state) =>
      // An open change of a card's range could not be saved any more
      payload.id === state.sourceId && payload.doneAt ? { status: 'done' as const, audio: null, playing: false, editingCardId: null } : {},
    ),
    on(sourceAudioEvents.loadFailed, ({ payload }, state) =>
      payload.sourceId === state.sourceId ? { status: 'failed' as const, error: payload.message } : {},
    ),

    on(markingPageEvents.rangeChanged, ({ payload }, state) => ({ range: fitRange(payload, state.durationMs) })),
    on(markingPageEvents.previewStarted, (_event, state) => (state.audio ? { playing: true } : {})),
    on(markingPageEvents.previewStopped, sourceAudioEvents.previewEnded, markingPageEvents.clipPlayed, () => ({ playing: false })),
    // A ten-minute recording decodes to about 115 MB: it is let go with the page
    on(markingPageEvents.closed, (_event, state) => ({ ...initialState, loop: state.loop })),
    on(markingPageEvents.loopToggled, (_event, state) => ({ loop: !state.loop })),

    // Without sound there is nothing to fit the range into: it stays as it was cut
    on(markingPageEvents.cardChosen, ({ payload }, state) => ({
      editingCardId: payload.id,
      range: state.status === 'ready' ? fitRange(payload.range, state.durationMs) : payload.range,
    })),
    on(markingPageEvents.cardEditCancelled, () => ({ editingCardId: null })),

    // "Save & next": the next word usually follows right after the last one
    on(learnApiEvents.cardCreated, ({ payload }, state) =>
      payload.sourceId === state.sourceId && state.status === 'ready'
        ? {
            saved: state.saved + 1,
            range: fitRange({ startMs: payload.endMs, endMs: payload.endMs + DEFAULT_RANGE_MS }, state.durationMs),
          }
        : {},
    ),
    on(learnApiEvents.cardUpdated, ({ payload }, state) => (payload.id === state.editingCardId ? { editingCardId: null, saved: state.saved + 1 } : {})),
    on(learnApiEvents.cardRemoved, ({ payload }, state) => (payload.id === state.editingCardId ? { editingCardId: null } : {})),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL)) => {
    const library = inject(LearnLibraryStore);
    const injector = inject(Injector);
    /**
     * Made on the first play, after a click: browsers start sound only after
     * one. Suspended whenever nothing plays, so it does not keep the phone's
     * audio hardware busy rendering silence.
     */
    let context: AudioContext | undefined;

    /**
     * The length the server measured, once the library is there; null when
     * it does not know the recording (then the decoded length is all there is).
     */
    const serverDuration = (sourceId: string): Observable<number | null> =>
      toObservable(
        computed(() => {
          const source = library.sources().find(existing => existing.id === sourceId);
          if (source) return source.durationMs;
          return library.status() === 'ready' || library.status() === 'failed' ? null : undefined;
        }),
        { injector },
      ).pipe(
        filter((durationMs): durationMs is number | null => durationMs !== undefined),
        take(1),
      );

    /** Plays the marked range; while it loops, the range follows the handles. */
    const playRange = (): Observable<ReturnType<typeof sourceAudioEvents.previewEnded>> =>
      new Observable(subscriber => {
        const audio = store.audio();
        if (!audio) {
          subscriber.next(sourceAudioEvents.previewEnded());
          subscriber.complete();
          return undefined;
        }
        const audioContext = (context ??= new AudioContext());
        if (audioContext.state === 'suspended') void audioContext.resume();

        const node = audioContext.createBufferSource();
        node.buffer = audio;
        node.connect(audioContext.destination);
        const setBounds = (): void => {
          node.loopStart = store.range().startMs / 1000;
          node.loopEnd = store.range().endMs / 1000;
        };
        node.onended = () => {
          subscriber.next(sourceAudioEvents.previewEnded());
          subscriber.complete();
        };
        const following = events
          .on(markingPageEvents.rangeChanged)
          .pipe(filter(() => node.loop))
          .subscribe(setBounds);
        // Cleaning up is set up before starting, so a start that throws leaves nothing connected
        subscriber.add(() => {
          following.unsubscribe();
          node.onended = null;
          node.disconnect();
          void audioContext.suspend();
        });

        const { startMs, endMs } = store.range();
        node.loop = store.loop();
        if (node.loop) setBounds();
        node.start(0, startMs / 1000, node.loop ? undefined : (endMs - startMs) / 1000);
        return () => node.stop();
      });

    /** Plays a saved card's clip to its end. */
    const playClip = (url: string): Observable<never> =>
      new Observable<never>(subscriber => {
        const clip = new Audio(url);
        clip.onended = () => subscriber.complete();
        // Refused (no sound allowed yet, file gone): there is nothing to stop
        clip.play().catch(() => subscriber.complete());
        return () => {
          clip.onended = null;
          clip.pause();
        };
      });

    return {
      load$: events.on(markingPageEvents.opened).pipe(
        // The reducer moved to 'loading' only for a recording it does not have yet
        filter(() => store.status() === 'loading'),
        switchMap(({ payload: { sourceId } }) =>
          http.get(`${apiBaseUrl}/learn/sources/${encodeURIComponent(sourceId)}/audio`, { responseType: 'arraybuffer' }).pipe(
            switchMap(data =>
              // The decoder can count a few milliseconds more than ffprobe on the
              // server, which checks each range: the shorter length is the limit
              combineLatest([from(decode(data)), serverDuration(sourceId)]).pipe(
                map(([audio, measured]) => {
                  const decoded = Math.floor(audio.duration * 1000);
                  return sourceAudioEvents.decoded({ sourceId, audio, durationMs: measured === null ? decoded : Math.min(decoded, measured) });
                }),
                catchError(() => of(sourceAudioEvents.loadFailed({ sourceId, message: 'The sound could not be read.' }))),
              ),
            ),
            // 410 Gone: the recording is done and its sound deleted (ADR 0008)
            catchError((error: unknown) =>
              of(
                error instanceof HttpErrorResponse && error.status === 410
                  ? sourceAudioEvents.gone({ sourceId })
                  : sourceAudioEvents.loadFailed({ sourceId, message: apiErrorMessage(error) }),
              ),
            ),
          ),
        ),
      ),

      // One thing plays at a time: each of these ends what played before
      player$: merge(
        events.on(markingPageEvents.previewStarted),
        // Turning the loop on or off while it plays starts it again the new way
        events.on(markingPageEvents.loopToggled).pipe(filter(() => store.playing())),
        events.on(markingPageEvents.previewStopped),
        events.on(markingPageEvents.clipPlayed),
        events.on(markingPageEvents.opened),
        events.on(markingPageEvents.closed),
        events.on(learnApiEvents.sourceUpdated).pipe(filter(({ payload }) => payload.id === store.sourceId() && payload.doneAt !== null)),
      ).pipe(
        switchMap(event => {
          if (event.type === markingPageEvents.clipPlayed.type) return playClip((event.payload as { url: string }).url);
          if (event.type === markingPageEvents.previewStarted.type || event.type === markingPageEvents.loopToggled.type) return playRange();
          return EMPTY;
        }),
        // A browser that cannot play keeps the page working; the button shows it stopped
        catchError((_error: unknown, retry) => merge(of(sourceAudioEvents.previewEnded()), retry)),
      ),
    };
  }),
);

/** Moves a range into the recording, keeping it as long as a clip may be. */
export function fitRange(range: LearnRange, durationMs: number): LearnRange {
  const minLength = Math.min(LEARN_CLIP_MIN_MS, durationMs);
  const startMs = clamp(Math.round(range.startMs), 0, durationMs - minLength);
  const endMs = clamp(Math.round(range.endMs), startMs + minLength, Math.min(durationMs, startMs + LEARN_CLIP_MAX_MS));
  return { startMs, endMs };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** The loudest sample of each of count equal parts, over all channels. */
export function peaksOf(audio: AudioBuffer, count: number): number[] {
  const channels = Array.from({ length: audio.numberOfChannels }, (_, index) => audio.getChannelData(index));
  const size = Math.max(1, Math.floor(audio.length / count));
  const peaks: number[] = [];
  for (let start = 0; start + size <= audio.length && peaks.length < count; start += size) {
    let peak = 0;
    for (const samples of channels) {
      for (let index = start; index < start + size; index++) peak = Math.max(peak, Math.abs(samples[index]));
    }
    peaks.push(Math.min(1, peak));
  }
  return peaks;
}

/**
 * Decodes without sound output: an OfflineAudioContext needs no click first.
 * It resamples to its own rate; 48 kHz is what tab recordings have.
 */
function decode(data: ArrayBuffer): Promise<AudioBuffer> {
  return new OfflineAudioContext({ numberOfChannels: 1, length: 1, sampleRate: 48_000 }).decodeAudioData(data);
}
