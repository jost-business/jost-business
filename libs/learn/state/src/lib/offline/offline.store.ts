import { computed, DOCUMENT, inject } from '@angular/core';
import { HttpClient, HttpContext } from '@angular/common/http';
import {
  catchError,
  concat,
  defer,
  EMPTY,
  exhaustMap,
  filter,
  forkJoin,
  from,
  fromEvent,
  ignoreElements,
  map,
  merge,
  mergeMap,
  of,
  scan,
  switchMap,
  take,
  takeUntil,
  tap,
  timer,
} from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import type { LearnBrowseDto, LearnLabelDto, LearnLanguage, LearnLanguagesDto, LearnWordsDto } from '@jost/models';
import { API_BASE_URL, AuthStore, deviceMemory } from '@jost/shared';
import { apiErrorMessage } from '../api-error';
import { learnApiEvents, networkEvents, offlinePanelEvents, offlineStorageEvents } from '../learn-events';
import { clipUrlOf } from '../learn-models';
import { LanguageStore } from '../language.store';
import { FROM_NETWORK_ONLY } from './offline.interceptor';
import { type OfflineSet, OfflineStorage, type OfflineSummary, summaryOf } from './offline-storage';

interface OfflineState {
  /** What the browser says; on a plane, false. */
  online: boolean;
  /** The sets the logged-in account saved. */
  saved: OfflineSummary[];
  /** While saving: which language, and how many clips of how many are there (0 of 0 while the cards are fetched). */
  saving: { language: LearnLanguage; done: number; total: number } | null;
  /** Why saving a language failed; cleared by the next save. */
  error: { language: LearnLanguage; message: string } | null;
}

/** Every clip a set plays, once: the words list has the same cards as the browse list. */
function clipsOf(set: OfflineSet, apiBaseUrl: string): string[] {
  const clips = new Set([...set.browse.cards.map(card => card.clip), ...set.words.words.map(card => card.clip)]);
  return [...clips].map(clip => clipUrlOf(clip, apiBaseUrl));
}

/** Clips fetched at once: enough to fill the line, few enough to leave room for the page's own requests. */
const PARALLEL_CLIPS = 4;

/** Time enough for a write that was on its way when saving stopped. */
const LATE_WRITES_MS = 2000;

/** A message for the user; a full device says so. */
function savingErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') return 'The device has no room left for the clips';
  return apiErrorMessage(error);
}

/**
 * The cards of a language saved on the device for learning without a
 * connection (ADR 0018): Cards, Listen and Words, with their clips. Saved on
 * request, a language at a time, on the settings page; read back by offlineInterceptor when the
 * API cannot be reached. Events only (ADR 0006).
 *
 * Whenever the languages load, sets of another account or of a language the
 * account may no longer learn are removed, with their clips. When a logout
 * (in any app or tab) made the device forget, saving stops and nothing
 * shows as saved.
 */
export const OfflineStore = signalStore(
  { providedIn: 'root' },

  withState<OfflineState>(() => ({ online: navigator.onLine, saved: [], saving: null, error: null })),

  withComputed(({ saved }, language = inject(LanguageStore)) => ({
    /** What is saved of the language the pages show. */
    savedChosen: computed(() => saved().find(set => set.language === language.chosen())),
  })),

  withReducer(
    on(networkEvents.wentOffline, () => ({ online: false })),
    on(networkEvents.cameOnline, () => ({ online: true })),
    on(offlineStorageEvents.setsRead, ({ payload }) => ({ saved: payload.sets })),
    // One language at a time: a press while one is saved is dropped (save$)
    on(offlinePanelEvents.saveChosen, ({ payload }, state) => (state.saving ? {} : { saving: { language: payload.language, done: 0, total: 0 }, error: null })),
    on(offlineStorageEvents.savingProgressed, ({ payload }, state) => (state.saving ? { saving: { ...state.saving, ...payload } } : {})),
    on(offlineStorageEvents.setSaved, ({ payload }, state) => ({
      saving: null,
      saved: [...state.saved.filter(set => set.language !== payload.language), payload],
    })),
    on(offlineStorageEvents.savingFailed, ({ payload }) => ({ saving: null, error: payload })),
    on(offlineStorageEvents.savingStopped, () => ({ saving: null })),
    on(offlineStorageEvents.forgotten, () => ({ saved: [], saving: null, error: null })),
  ),

  withEventHandlers(
    (
      store,
      events = inject(Events),
      http = inject(HttpClient),
      apiBaseUrl = inject(API_BASE_URL),
      storage = inject(OfflineStorage),
      auth = inject(AuthStore),
      window = inject(DOCUMENT).defaultView as Window,
    ) => {
      const keepClipsOf = (sets: OfflineSet[]) => storage.keepOnlyClips(sets.flatMap(set => clipsOf(set, apiBaseUrl)));

      const save = (chosen: LearnLanguage) => {
        const account = auth.user()?.id;
        if (!account) return of(offlineStorageEvents.savingFailed({ language: chosen, message: 'Log in first' }));
        // From the API, never from what is saved already
        const context = new HttpContext().set(FROM_NETWORK_ONLY, true);
        return forkJoin({
          languages: http.get<LearnLanguagesDto>(`${apiBaseUrl}/learn/languages`, { context }),
          labels: http.get<LearnLabelDto[]>(`${apiBaseUrl}/learn/labels`, { context }),
          browse: http.get<LearnBrowseDto>(`${apiBaseUrl}/learn/sets/${chosen}/browse`, { context }),
          words: http.get<LearnWordsDto>(`${apiBaseUrl}/learn/sets/${chosen}/words`, { context }),
        }).pipe(
          switchMap(answers => {
            // The answer names the language the account chose, which need not be this one, and
            // keeps it: offline the app starts there (offlineInterceptor). This one's label
            // filters are the labels its cards have, as the API works them out
            const labelIds = [...new Set(answers.browse.cards.flatMap(card => card.labelIds))].sort((a, b) => a - b);
            const languages = { ...answers.languages, labelIds };
            const set: OfflineSet = { language: chosen, account, savedAt: new Date().toISOString(), ...answers, languages };
            const clips = clipsOf(set, apiBaseUrl);
            const progress = (done: number) => offlineStorageEvents.savingProgressed({ done, total: clips.length });
            // The cards only once every clip is there: a saved set always plays
            return concat(
              storage.missingClips(clips).pipe(
                switchMap(missing =>
                  concat(
                    of(clips.length - missing.length),
                    from(missing).pipe(
                      // The session cookie goes along: clips are behind the login (ADR 0004)
                      mergeMap(url => http.get(url, { responseType: 'blob', context }).pipe(switchMap(clip => storage.putClip(url, clip))), PARALLEL_CLIPS),
                      scan(done => done + 1, clips.length - missing.length),
                    ),
                  ),
                ),
                map(progress),
              ),
              storage.put(set).pipe(
                switchMap(() => storage.sets()),
                switchMap(sets => keepClipsOf(sets)),
                // Asked after saving: browsers grant it more readily to a site that keeps something
                switchMap(() => storage.persist()),
                map(() => offlineStorageEvents.setSaved(summaryOf(set))),
              ),
            );
          }),
          catchError((error: unknown) => of(offlineStorageEvents.savingFailed({ language: chosen, message: savingErrorMessage(error) }))),
        );
      };

      return {
        network$: merge(
          fromEvent(window, 'offline').pipe(map(() => networkEvents.wentOffline())),
          fromEvent(window, 'online').pipe(map(() => networkEvents.cameOnline())),
        ),
        // Offline the languages come from the saved sets, so none is removed then
        read$: events.on(learnApiEvents.languagesLoaded, learnApiEvents.languageChanged, learnApiEvents.membershipChanged).pipe(
          switchMap(({ payload }) =>
            storage.sets().pipe(
              switchMap(sets => {
                const account = auth.user()?.id;
                const kept = sets.filter(set => set.account === account && payload.languages.includes(set.language));
                const gone = sets.filter(set => !kept.includes(set));
                // The clips of a set being saved are in no saved set yet: saving tidies up when done
                const tidied = () => (store.saving() ? of(undefined) : keepClipsOf(kept));
                const cleared = gone.length === 0 ? of(undefined) : storage.remove(gone.map(set => set.language)).pipe(switchMap(tidied));
                return cleared.pipe(map(() => offlineStorageEvents.setsRead({ sets: kept.map(summaryOf) })));
              }),
              // Storage turned off: nothing is saved, and saving will say why
              catchError(() => of(offlineStorageEvents.setsRead({ sets: [] }))),
            ),
          ),
        ),
        // A second press while saving changes nothing; a logout ends it, and so
        // does leaving the language meanwhile (ADR 0019): then nothing of it
        // stays, once the writes on their way are done
        save$: events.on(offlinePanelEvents.saveChosen).pipe(
          exhaustMap(({ payload }) => {
            let left = false;
            const left$ = events.on(learnApiEvents.languagesLoaded, learnApiEvents.membershipChanged).pipe(
              filter(loaded => !loaded.payload.languages.includes(payload.language)),
              take(1),
              tap(() => (left = true)),
            );
            const tidied = defer(() =>
              left
                ? timer(LATE_WRITES_MS).pipe(
                    switchMap(() => storage.remove([payload.language])),
                    switchMap(() => storage.sets()),
                    switchMap(sets => keepClipsOf(sets)),
                    catchError(() => of(undefined)),
                    map(() => offlineStorageEvents.savingStopped({ language: payload.language })),
                  )
                : EMPTY,
            );
            return concat(save(payload.language).pipe(takeUntil(left$)), tidied).pipe(takeUntil(events.on(offlineStorageEvents.forgotten)));
          }),
        ),
        // A logout in the header (its own app), another tab or this one made the device forget
        forgotten$: deviceMemory.forgotten().pipe(map(() => offlineStorageEvents.forgotten())),
        // Again, for what the save it cut off wrote meanwhile, and once more
        // when writes already on their way (a promise is not cancelled) are done
        forget$: events.on(offlineStorageEvents.forgotten).pipe(
          switchMap(() =>
            concat(deviceMemory.forget({ announce: false }), timer(LATE_WRITES_MS).pipe(switchMap(() => deviceMemory.forget({ announce: false })))),
          ),
          ignoreElements(),
        ),
      };
    },
  ),
);
