import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { concatMap, filter, map, merge, type Observable, of, switchMap, take, throwError } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnLanguage, LearnLanguagesDto } from '@jost/models';
import { ACCOUNT_EVENTS, API_BASE_URL } from '@jost/shared';
import { apiErrorMessage, LearnError } from './api-error';
import { LabelStore } from './label.store';
import type { LearnCard } from './learn-models';
import {
  accountStreamEvents,
  browsePageEvents,
  listenPageEvents,
  capturePageEvents,
  languageSwitchEvents,
  learnApiEvents,
  markingPageEvents,
  reviewPageEvents,
  recordPageEvents,
  settingsPageEvents,
  wishesPageEvents,
  wordsPageEvents,
} from './learn-events';

export type LanguagesStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface LanguageState {
  status: LanguagesStatus;
  /** The set the pages show; null while the account is in none. */
  chosen: LearnLanguage | null;
  /** The sets the account may choose, in catalog order. */
  languages: LearnLanguage[];
  /** The sets the account learns (ADR 0019); an editor may choose others too. */
  learns: LearnLanguage[];
  /** A language being joined or left, until the API answered. */
  changing: LearnLanguage | null;
  /** Why joining or leaving failed; cleared by the next change. */
  membershipError: string | null;
  /** The labels the cards of the chosen language use, for the label filters. */
  labelIds: number[];
  /** A choice was sent and not answered yet: the switch waits. */
  saving: boolean;
  error: string | null;
}

// Opening a page, or trying again after it failed: the languages load if they are not there
const pageOpened = [
  capturePageEvents.opened,
  markingPageEvents.opened,
  reviewPageEvents.opened,
  reviewPageEvents.retried,
  browsePageEvents.opened,
  browsePageEvents.retried,
  listenPageEvents.opened,
  listenPageEvents.retried,
  wordsPageEvents.opened,
  wordsPageEvents.retried,
  wishesPageEvents.opened,
  wishesPageEvents.retried,
  recordPageEvents.opened,
  recordPageEvents.retried,
  settingsPageEvents.opened,
  settingsPageEvents.retried,
] as const;

/**
 * The language the learn pages show (ADR 0013), chosen per account and kept
 * by the API, so it follows the person to other devices. Loaded with the
 * first page; a new choice shows once the API has saved it (ADR 0006), and
 * the pages then load the cards of that language.
 */
export const LanguageStore = signalStore(
  { providedIn: 'root' },

  withState<LanguageState>({
    status: 'idle',
    chosen: null,
    languages: [],
    learns: [],
    changing: null,
    membershipError: null,
    labelIds: [],
    saving: false,
    error: null,
  }),

  withComputed(({ languages, labelIds }, labels = inject(LabelStore)) => ({
    /** Only with a choice to make. */
    showsSwitch: computed(() => languages().length > 1),
    /** The labels to filter the cards of the chosen language by: those its cards have (labels are shared by all sets). */
    filterLabels: computed(() => labels.labels().filter(label => labelIds().includes(label.id))),
  })),

  withReducer(
    on(...pageOpened, (_event, state) => (state.status === 'idle' || state.status === 'failed' ? { status: 'loading' as const, error: null } : {})),
    on(learnApiEvents.languagesLoaded, learnApiEvents.languageChanged, ({ payload }) => ({ status: 'ready' as const, ...payload, saving: false })),
    on(learnApiEvents.languagesLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),
    on(languageSwitchEvents.languageChosen, () => ({ saving: true, error: null })),
    on(learnApiEvents.languageChangeFailed, ({ payload }) => ({ saving: false, error: payload.message })),
    // Shown once the API has saved it, like every change (ADR 0006)
    on(settingsPageEvents.languageJoined, settingsPageEvents.languageLeft, ({ payload }) => ({ changing: payload.language, membershipError: null })),
    on(learnApiEvents.membershipChanged, ({ payload }) => ({ status: 'ready' as const, ...payload, changing: null })),
    on(learnApiEvents.membershipChangeFailed, ({ payload }) => ({ changing: null, membershipError: payload.message })),
    // A label put on a card of the chosen language belongs in its filters from now on
    on(learnApiEvents.cardCreated, learnApiEvents.cardUpdated, learnApiEvents.wordLabelsSaved, ({ payload }, state) => withLabelsOf(payload, state)),
    on(learnApiEvents.sourceCardsLabelled, ({ payload }, state) => withLabelsOf(payload.source, state)),
    on(learnApiEvents.labelRemoved, ({ payload }, state) => ({ labelIds: state.labelIds.filter(id => id !== payload.id) })),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL), accountEvents = inject(ACCOUNT_EVENTS)) => ({
    // Once loaded, they follow changes made elsewhere: in another tab (ADR 0019) or by the
    // admin. A stream that was away may have missed one
    stream$: events.on(learnApiEvents.languagesLoaded).pipe(
      take(1),
      switchMap(() => accountEvents),
      filter(event => event === 'access-changed' || event === 'reconnected'),
      map(() => accountStreamEvents.languagesChanged()),
    ),
    // The reducer moved to 'loading' only when they were not there yet
    load$: merge(events.on(...pageOpened).pipe(filter(() => store.status() === 'loading')), events.on(accountStreamEvents.languagesChanged)).pipe(
      switchMap(() =>
        http.get<LearnLanguagesDto>(`${apiBaseUrl}/learn/languages`).pipe(
          mapResponse({
            next: dto => learnApiEvents.languagesLoaded(dto),
            error: error => learnApiEvents.languagesLoadFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
    // One change at a time, in the order made
    membership$: events.on(settingsPageEvents.languageJoined, settingsPageEvents.languageLeft).pipe(
      concatMap(({ type, payload }) => {
        const url = `${apiBaseUrl}/learn/sets/${encodeURIComponent(payload.language)}/membership`;
        const request = type === settingsPageEvents.languageJoined.type ? http.put<LearnLanguagesDto>(url, null) : http.delete<LearnLanguagesDto>(url);
        return request.pipe(
          mapResponse({
            next: dto => learnApiEvents.membershipChanged(dto),
            error: error => learnApiEvents.membershipChangeFailed({ language: payload.language, message: apiErrorMessage(error) }),
          }),
        );
      }),
    ),
    // The last choice wins
    choose$: events.on(languageSwitchEvents.languageChosen).pipe(
      switchMap(({ payload }) =>
        http.put<LearnLanguagesDto>(`${apiBaseUrl}/learn/language/${encodeURIComponent(payload.language)}`, null).pipe(
          mapResponse({
            next: dto => learnApiEvents.languageChanged(dto),
            error: error => learnApiEvents.languageChangeFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
    ),
  })),
);

/**
 * A request for the set of the chosen language (ADR 0013), made once that is
 * known: the API names the set in the path, so each tab gets what it shows.
 * Without a set, `none` answers; when the languages cannot be loaded, it fails.
 */
export function forChosenLanguage<T>(
  events: Events,
  language: InstanceType<typeof LanguageStore>,
  request: (set: LearnLanguage) => Observable<T>,
  none: () => Observable<T>,
): Observable<T> {
  const settled = () => language.status() === 'ready' || language.status() === 'failed';
  return merge(of(null), events.on(learnApiEvents.languagesLoaded, learnApiEvents.languagesLoadFailed)).pipe(
    filter(settled),
    take(1),
    switchMap(() => {
      if (language.status() === 'failed') return throwError(() => new LearnError(language.error() ?? 'The languages could not be loaded'));
      const chosen = language.chosen();
      return chosen ? request(chosen) : none();
    }),
  );
}

/** The set of a chosen language, to ask the PDP about; none without one. */
export function chosenSet(language: LearnLanguage | null): { type: 'set'; id: LearnLanguage } | undefined {
  return language ? { type: 'set', id: language } : undefined;
}

/** A card, or a recording with the labels of its cards. */
function withLabelsOf(labelled: Pick<LearnCard, 'language' | 'labelIds'>, state: LanguageState): Partial<LanguageState> {
  if (labelled.language !== state.chosen) return {};
  const added = labelled.labelIds.filter(id => !state.labelIds.includes(id));
  return added.length === 0 ? {} : { labelIds: [...state.labelIds, ...added].sort((a, b) => a - b) };
}
