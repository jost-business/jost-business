import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { concatMap, filter, merge, of, switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnCardDto, LearnCardPatch, LearnWordsDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { learnApiEvents, wordsPageEvents, wordsStoreEvents } from './learn-events';
import { withLabelFilter } from './label-filter';
import { forChosenLanguage, LanguageStore } from './language.store';
import { type LearnCard, toCard } from './learn-models';
import { playClip } from './play-clip';

export type WordsStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface WordsState {
  status: WordsStatus;
  /** Every card, in the order of its word (the server sorts). */
  words: LearnCard[];
  query: string;
  /** Words without a label show, next to those with the chosen labels. */
  unlabelled: boolean;
  error: string | null;
  /** Why the labels of a word were not saved; cleared by the next change. */
  labelError: string | null;
}

/** Lower case without accents, so "Ça" finds "ca" and "Smahli" finds "smahli". */
function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Every word of the query somewhere in what the card says. */
function matches(word: LearnCard, terms: string[]): boolean {
  const text = plain([word.front, word.back, word.usage, word.example].filter(Boolean).join(' '));
  return terms.every(term => text.includes(term));
}

/**
 * The list of all words, to see what is there already before capturing more.
 * Loaded whole: one user has some hundred cards, so search and filter run
 * here, as the user types, without asking the server again. Events only
 * (ADR 0006).
 */
export const WordsStore = signalStore(
  { providedIn: 'root' },

  withState<WordsState>({ status: 'idle', words: [], query: '', unlabelled: false, error: null, labelError: null }),

  withLabelFilter({ ...wordsPageEvents, unknownLabelsDropped: wordsStoreEvents.unknownLabelsDropped }),

  withComputed(({ words, labelIds, query, unlabelled }) => ({
    shown: computed(() => {
      const labels = labelIds();
      const terms = plain(query()).split(/\s+/).filter(Boolean);
      const noLabel = unlabelled();
      const byLabel = (word: LearnCard) =>
        (labels.length === 0 && !noLabel) || word.labelIds.some(id => labels.includes(id)) || (noLabel && word.labelIds.length === 0);
      return words().filter(word => byLabel(word) && matches(word, terms));
    }),
  })),

  withReducer(
    // A fresh list each visit: words captured meanwhile are in it
    on(wordsPageEvents.opened, () => ({ status: 'loading' as const, query: '', unlabelled: false, error: null, labelError: null })),
    on(wordsPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    // Another language: the open page shows its words (ADR 0013); a closed one loads when it opens
    on(learnApiEvents.languageChanged, (_event, state) => (state.status === 'idle' ? {} : { status: 'loading' as const, error: null })),
    on(wordsPageEvents.closed, () => ({ status: 'idle' as const })),
    on(wordsPageEvents.unlabelledFiltered, ({ payload }) => ({ unlabelled: payload.unlabelled })),
    on(wordsPageEvents.searched, ({ payload }) => ({ query: payload.query })),
    on(learnApiEvents.wordsLoaded, ({ payload }) => ({ status: 'ready' as const, words: payload.words })),
    on(learnApiEvents.wordsLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    // Shown once the API has saved them, like every change (ADR 0006)
    on(wordsPageEvents.cardLabelsChanged, () => ({ labelError: null })),
    on(learnApiEvents.wordLabelsSaved, ({ payload }, state) => ({
      words: state.words.map(word => (word.id === payload.id ? payload : word)),
    })),
    on(learnApiEvents.wordLabelsSaveFailed, ({ payload }) => ({ labelError: payload.message })),
    on(learnApiEvents.labelRemoved, ({ payload }, state) => ({
      words: state.words.map(word => (word.labelIds.includes(payload.id) ? { ...word, labelIds: word.labelIds.filter(id => id !== payload.id) } : word)),
    })),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL), language = inject(LanguageStore)) => ({
    load$: merge(
      events.on(wordsPageEvents.opened, wordsPageEvents.retried),
      events.on(learnApiEvents.languageChanged).pipe(filter(() => store.status() === 'loading')),
    ).pipe(
      switchMap(() =>
        forChosenLanguage(
          events,
          language,
          set => http.get<LearnWordsDto>(`${apiBaseUrl}/learn/sets/${set}/words`),
          () => of<LearnWordsDto>({ words: [] }),
        ).pipe(
          mapResponse({
            next: dto => learnApiEvents.wordsLoaded({ words: dto.words.map(word => toCard(word, apiBaseUrl)) }),
            error: error => learnApiEvents.wordsLoadFailed({ message: apiErrorMessage(error) }),
          }),
          // Closed, the store is idle again and loads afresh when the page opens
          takeUntil(events.on(wordsPageEvents.closed)),
        ),
      ),
    ),
    // In the order the user saved them: two quick changes to one word end with the last
    saveLabels$: events.on(wordsPageEvents.cardLabelsChanged).pipe(
      concatMap(({ payload }) => {
        const body: LearnCardPatch = { labelIds: payload.labelIds };
        return http.patch<LearnCardDto>(`${apiBaseUrl}/learn/cards/${encodeURIComponent(payload.id)}`, body).pipe(
          mapResponse({
            next: dto => learnApiEvents.wordLabelsSaved(toCard(dto, apiBaseUrl)),
            error: error => learnApiEvents.wordLabelsSaveFailed({ id: payload.id, message: apiErrorMessage(error) }),
          }),
        );
      }),
    ),
    // One clip at a time: a new one stops the one playing, leaving stops it
    player$: events.on(wordsPageEvents.opened).pipe(
      switchMap(() =>
        events.on(wordsPageEvents.clipPlayed).pipe(
          switchMap(({ payload }) => playClip(payload.url)),
          takeUntil(events.on(wordsPageEvents.closed)),
        ),
      ),
    ),
  })),
);
