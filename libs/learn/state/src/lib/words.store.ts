import { computed, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { switchMap, takeUntil } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnWordsDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage } from './api-error';
import { learnApiEvents, wordsPageEvents, wordsStoreEvents } from './learn-events';
import { withLabelFilter } from './label-filter';
import { type LearnWord, toWord } from './learn-models';
import { playClip } from './play-clip';

export type WordsStatus = 'idle' | 'loading' | 'ready' | 'failed';

interface WordsState {
  status: WordsStatus;
  /** Every card, in the order of its word (the server sorts). */
  words: LearnWord[];
  query: string;
  error: string | null;
}

/** Lower case without accents, so "Ça" finds "ca" and "Smahli" finds "smahli". */
function plain(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
}

/** Every word of the query somewhere in what the card says or where it is from. */
function matches(word: LearnWord, terms: string[]): boolean {
  const text = plain([word.front, word.back, word.usage, word.example, word.sourceTitle].filter(Boolean).join(' '));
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

  withState<WordsState>({ status: 'idle', words: [], query: '', error: null }),

  withLabelFilter({ ...wordsPageEvents, unknownLabelsDropped: wordsStoreEvents.unknownLabelsDropped }),

  withComputed(({ words, labelIds, query }) => ({
    shown: computed(() => {
      const labels = labelIds();
      const terms = plain(query()).split(/\s+/).filter(Boolean);
      return words().filter(word => (labels.length === 0 || word.labelIds.some(id => labels.includes(id))) && matches(word, terms));
    }),
  })),

  withReducer(
    // A fresh list each visit: words captured meanwhile are in it
    on(wordsPageEvents.opened, () => ({ status: 'loading' as const, query: '', error: null })),
    on(wordsPageEvents.retried, () => ({ status: 'loading' as const, error: null })),
    on(wordsPageEvents.searched, ({ payload }) => ({ query: payload.query })),
    on(learnApiEvents.wordsLoaded, ({ payload }) => ({ status: 'ready' as const, words: payload.words })),
    on(learnApiEvents.wordsLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),
  ),

  withEventHandlers((store, events = inject(Events), http = inject(HttpClient), apiBaseUrl = inject(API_BASE_URL)) => ({
    load$: events.on(wordsPageEvents.opened, wordsPageEvents.retried).pipe(
      switchMap(() =>
        http.get<LearnWordsDto>(`${apiBaseUrl}/learn/words`).pipe(
          mapResponse({
            next: dto => learnApiEvents.wordsLoaded({ words: dto.words.map(word => toWord(word, apiBaseUrl)) }),
            error: error => learnApiEvents.wordsLoadFailed({ message: apiErrorMessage(error) }),
          }),
        ),
      ),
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
