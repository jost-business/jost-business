import { computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { HttpClient, type HttpEvent, HttpEventType, type HttpProgressEvent, HttpRequest, type HttpResponse } from '@angular/common/http';
import { concatMap, exhaustMap, filter, forkJoin, ignoreElements, map, merge, type Observable, switchMap, throwError } from 'rxjs';
import { signalStore, withComputed, withState } from '@ngrx/signals';
import { Events, on, withEventHandlers, withReducer } from '@ngrx/signals/events';
import { mapResponse } from '@ngrx/operators';
import type { LearnCardCreate, LearnCardDto, LearnLanguage, LearnSourceCardLabelsRequest, LearnSourceDto } from '@jost/models';
import { API_BASE_URL } from '@jost/shared';
import { apiErrorMessage, LearnError } from './api-error';
import { forChosenLanguage, LanguageStore } from './language.store';
import { capturePageEvents, learnApiEvents, type LearnLibraryChange, markingPageEvents } from './learn-events';
import { type LearnCard, type LearnSource, toCard, toSource } from './learn-models';

export type LibraryStatus = 'idle' | 'loading' | 'ready' | 'failed';

/**
 * One upload at a time: 'processing' once the file is sent and the server
 * converts it, which can take a while for a long recording.
 */
export type UploadStatus = 'idle' | 'uploading' | 'processing' | 'failed';

/** A recording with the labels of its cards (ADR 0010). */
export interface LabelledSource extends LearnSource {
  /** Labels any of its cards has. */
  labelIds: number[];
  /** Labels all of its cards have; none without cards. */
  sharedLabelIds: number[];
}

interface LibraryState {
  status: LibraryStatus;
  /** Newest first, as the API sends them. */
  sources: LearnSource[];
  cards: LearnCard[];
  upload: { status: UploadStatus; percent: number };
  /** Changes sent and not answered yet. */
  pending: number;
  error: string | null;
  /** The list shows recordings with any of these labels; all when empty. */
  labelFilter: number[];
  /** The capture page that is open, if one is. */
  page: 'capture' | 'marking' | null;
  /** The set the recordings and cards are of; null before the first load. */
  language: LearnLanguage | null;
}

/**
 * The user's sources and cards (ADR 0006), for the capture pages. Changes
 * show once the API has saved them, so the list never shows what is not
 * stored. Reviews done elsewhere update the cards here too.
 */
export const LearnLibraryStore = signalStore(
  { providedIn: 'root' },

  withState<LibraryState>({
    status: 'idle',
    sources: [],
    cards: [],
    upload: { status: 'idle', percent: 0 },
    pending: 0,
    error: null,
    labelFilter: [],
    page: null,
    language: null,
  }),

  withComputed(({ cards }) => ({
    /** Each source's cards in the order they appear in the recording. */
    cardsBySource: computed(() => {
      const bySource = new Map<string, LearnCard[]>();
      for (const card of cards()) {
        if (card.sourceId) bySource.set(card.sourceId, [...(bySource.get(card.sourceId) ?? []), card]);
      }
      for (const list of bySource.values()) list.sort((a, b) => a.startMs - b.startMs);
      return bySource;
    }),
  })),

  withComputed(({ sources, cardsBySource, labelFilter }) => {
    /**
     * Labels sit on cards (ADR 0010): a recording has those of its cards,
     * worked out here, so they are right after every change to a card.
     */
    const labelledSources = computed<LabelledSource[]>(() => sources().map(source => ({ ...source, ...labelsOfCards(cardsBySource().get(source.id) ?? []) })));
    return {
      labelledSources,
      /** The recordings the list shows: those with a card of any of the chosen labels, or all. */
      shownSources: computed(() => {
        const chosen = labelFilter();
        return chosen.length === 0 ? labelledSources() : labelledSources().filter(source => source.labelIds.some(id => chosen.includes(id)));
      }),
    };
  }),

  withComputed(({ pending, upload }) => ({
    isSaving: computed(() => pending() > 0),
    isUploading: computed(() => isBusy(upload().status)),
  })),

  withReducer(
    on(capturePageEvents.opened, () => ({ status: 'loading' as const, error: null, page: 'capture' as const })),
    // Coming from the list, everything is there; opened by its address, it is loaded first
    // (of the recording's set, from the address: not necessarily the chosen one)
    on(markingPageEvents.opened, ({ payload }, state) => ({
      page: 'marking' as const,
      ...(state.status === 'ready' && state.language === payload.language ? {} : { status: 'loading' as const, error: null }),
    })),
    on(capturePageEvents.closed, markingPageEvents.closed, () => ({ page: null })),
    // Another language (ADR 0013): the list shows its recordings. The marking
    // page goes back to that list, as its recording is of the other language;
    // otherwise the library loads when a capture page opens
    on(learnApiEvents.languageChanged, ({ payload }, state) => ({
      ...(state.page === 'capture' ? { status: 'loading' as const, error: null } : { status: 'idle' as const }),
      labelFilter: state.labelFilter.filter(id => payload.labelIds.includes(id)),
    })),
    on(learnApiEvents.libraryLoaded, ({ payload }) => ({ status: 'ready' as const, ...payload })),
    on(learnApiEvents.libraryLoadFailed, ({ payload }) => ({ status: 'failed' as const, error: payload.message })),

    // A second recording while one is on its way is dropped, here and by the handler
    on(capturePageEvents.recordingSubmitted, (_event, state) =>
      isBusy(state.upload.status) ? {} : { upload: { status: 'uploading' as const, percent: 0 }, error: null },
    ),
    on(learnApiEvents.uploadProgressed, ({ payload }) => ({
      upload: { status: payload.percent >= 100 ? ('processing' as const) : ('uploading' as const), percent: payload.percent },
    })),
    // Listed only with the recordings of its set: the language may have changed while it uploaded
    on(learnApiEvents.sourceCreated, ({ payload }, state) => ({
      sources: payload.language === state.language ? upsert(state.sources, payload, 'start') : state.sources,
      upload: { status: 'idle' as const, percent: 0 },
    })),
    on(learnApiEvents.uploadFailed, ({ payload }) => ({ upload: { status: 'failed' as const, percent: 0 }, error: payload.message })),

    // Every change is answered by exactly one of the events counted down below
    on(
      capturePageEvents.sourceEdited,
      capturePageEvents.sourceDeleted,
      capturePageEvents.sourceCardLabelsChanged,
      markingPageEvents.cardSubmitted,
      markingPageEvents.cardEdited,
      markingPageEvents.cardDeleted,
      markingPageEvents.sourceMarkedDone,
      (_event, state) => ({ pending: state.pending + 1, error: null }),
    ),
    on(
      learnApiEvents.sourceUpdated,
      learnApiEvents.sourceRemoved,
      learnApiEvents.cardCreated,
      learnApiEvents.cardUpdated,
      learnApiEvents.cardRemoved,
      learnApiEvents.sourceCardsLabelled,
      learnApiEvents.changeFailed,
      (_event, state) => ({ pending: state.pending - 1 }),
    ),
    on(learnApiEvents.sourceUpdated, ({ payload }, state) => ({ sources: upsert(state.sources, payload) })),
    on(learnApiEvents.sourceRemoved, ({ payload }, state) => ({
      sources: state.sources.filter(source => source.id !== payload.id),
      // The API keeps the cards and their clips, without the source
      cards: state.cards.map(card => (card.sourceId === payload.id ? { ...card, sourceId: null } : card)),
    })),
    // A reload while saving may already have brought the card: no double, no double count
    on(learnApiEvents.cardCreated, ({ payload }, state) =>
      payload.language !== state.language
        ? {}
        : {
            cards: upsert(state.cards, payload),
            sources: state.cards.some(card => card.id === payload.id) ? state.sources : countCards(state.sources, payload.sourceId, +1),
          },
    ),
    on(learnApiEvents.cardUpdated, ({ payload }, state) => ({ cards: upsert(state.cards, payload) })),
    on(learnApiEvents.cardRemoved, ({ payload }, state) => {
      const removed = state.cards.find(card => card.id === payload.id);
      return {
        cards: state.cards.filter(card => card.id !== payload.id),
        sources: removed ? countCards(state.sources, removed.sourceId, -1) : state.sources,
      };
    }),
    on(learnApiEvents.sourceCardsLabelled, ({ payload }, state) => ({
      sources: upsert(state.sources, payload.source),
      cards: state.cards.map(card => (card.sourceId === payload.source.id ? { ...card, labelIds: relabel(card.labelIds, payload.add, payload.remove) } : card)),
    })),
    // Only a card already here: the library may not be loaded on the words page
    on(learnApiEvents.wordLabelsSaved, ({ payload }, state) => ({
      cards: state.cards.map(card => (card.id === payload.id ? payload : card)),
    })),
    on(learnApiEvents.changeFailed, ({ payload }) => ({ error: payload.message })),

    on(capturePageEvents.labelsFiltered, ({ payload }) => ({ labelFilter: payload.labelIds })),
    // The API dropped the deleted label from every card
    on(learnApiEvents.labelRemoved, ({ payload }, state) => ({
      cards: state.cards.map(card => (card.labelIds.includes(payload.id) ? { ...card, labelIds: card.labelIds.filter(id => id !== payload.id) } : card)),
      labelFilter: state.labelFilter.filter(id => id !== payload.id),
    })),

    // A review in the learning session changes the card's schedule
    on(learnApiEvents.cardRated, ({ payload }, state) => {
      const { nextDue, ...card } = payload.card;
      return { cards: state.cards.map(existing => (existing.id === card.id ? card : existing)) };
    }),
  ),

  withEventHandlers(
    (
      store,
      events = inject(Events),
      http = inject(HttpClient),
      apiBaseUrl = inject(API_BASE_URL),
      router = inject(Router),
      language = inject(LanguageStore),
    ) => {
      const api = `${apiBaseUrl}/learn`;

      /** The request for a change, answering with the event for its result. */
      const save = (change: LearnLibraryChange): Observable<ReturnType<(typeof learnApiEvents)[keyof typeof learnApiEvents]>> => {
        switch (change.type) {
          case capturePageEvents.sourceEdited.type: {
            const { id, changes } = change.payload;
            return http
              .patch<LearnSourceDto>(`${api}/sources/${encodeURIComponent(id)}`, changes)
              .pipe(map(dto => learnApiEvents.sourceUpdated(toSource(dto, apiBaseUrl))));
          }
          case capturePageEvents.sourceDeleted.type: {
            const { id } = change.payload;
            return http.delete(`${api}/sources/${encodeURIComponent(id)}`).pipe(map(() => learnApiEvents.sourceRemoved({ id })));
          }
          case capturePageEvents.sourceCardLabelsChanged.type: {
            const { id, add, remove } = change.payload;
            const body: LearnSourceCardLabelsRequest = { add, remove };
            return http
              .patch<LearnSourceDto>(`${api}/sources/${encodeURIComponent(id)}/card-labels`, body)
              .pipe(map(dto => learnApiEvents.sourceCardsLabelled({ source: toSource(dto, apiBaseUrl), add, remove })));
          }
          case markingPageEvents.cardSubmitted.type: {
            // Cut from the recording, into its set
            const { sourceId, ...card } = change.payload;
            const body: LearnCardCreate = card;
            return http
              .post<LearnCardDto>(`${api}/sources/${encodeURIComponent(sourceId)}/cards`, body)
              .pipe(map(dto => learnApiEvents.cardCreated(toCard(dto, apiBaseUrl))));
          }
          case markingPageEvents.cardEdited.type: {
            const { id, changes } = change.payload;
            return http
              .patch<LearnCardDto>(`${api}/cards/${encodeURIComponent(id)}`, changes)
              .pipe(map(dto => learnApiEvents.cardUpdated(toCard(dto, apiBaseUrl))));
          }
          case markingPageEvents.cardDeleted.type: {
            const { id } = change.payload;
            return http.delete(`${api}/cards/${encodeURIComponent(id)}`).pipe(map(() => learnApiEvents.cardRemoved({ id })));
          }
          case markingPageEvents.sourceMarkedDone.type: {
            const { id } = change.payload;
            return http
              .post<LearnSourceDto>(`${api}/sources/${encodeURIComponent(id)}/done`, null)
              .pipe(map(dto => learnApiEvents.sourceUpdated(toSource(dto, apiBaseUrl))));
          }
        }
      };

      return {
        // The capture page lists the chosen set; the marking page loads the set
        // of its recording, from its address. A newer load drops the older one.
        load$: merge(
          merge(events.on(capturePageEvents.opened), events.on(learnApiEvents.languageChanged).pipe(filter(() => store.status() === 'loading'))).pipe(
            map(() => null),
          ),
          // The reducer already moved to 'loading' when the library was not there
          events.on(markingPageEvents.opened).pipe(
            filter(() => store.status() === 'loading'),
            map(({ payload }) => payload.language),
          ),
        ).pipe(
          switchMap(set => {
            const load = (language: LearnLanguage) =>
              forkJoin({
                sources: http.get<LearnSourceDto[]>(`${api}/sets/${language}/sources`),
                cards: http.get<LearnCardDto[]>(`${api}/sets/${language}/cards`),
              }).pipe(map(({ sources, cards }) => ({ language, sources, cards })));
            const loaded = set
              ? load(set)
              : forChosenLanguage(events, language, load, () => throwError(() => new LearnError('This account records for no language')));
            return loaded.pipe(
              mapResponse({
                next: loaded =>
                  learnApiEvents.libraryLoaded({
                    language: loaded.language,
                    sources: loaded.sources.map(source => toSource(source, apiBaseUrl)),
                    cards: loaded.cards.map(card => toCard(card, apiBaseUrl)),
                  }),
                error: error => learnApiEvents.libraryLoadFailed({ message: apiErrorMessage(error) }),
              }),
            );
          }),
        ),

        // The recording being marked is of the language left (see the reducer)
        backToList$: events.on(learnApiEvents.languageChanged).pipe(
          filter(() => store.page() === 'marking'),
          switchMap(() => router.navigate(['/capture'])),
          ignoreElements(),
        ),

        // The API reads the text fields before the file, so they go first.
        // Upload progress needs withXhr() in the app: fetch cannot report it.
        upload$: events.on(capturePageEvents.recordingSubmitted).pipe(
          exhaustMap(({ payload }) => {
            const body = new FormData();
            body.append('title', payload.title);
            if (payload.reelUrl) body.append('reelUrl', payload.reelUrl);
            if (payload.creator) body.append('creator', payload.creator);
            body.append('file', payload.file, payload.fileName);
            // Into the set the page shows
            return forChosenLanguage(
              events,
              language,
              set => http.request<LearnSourceDto>(new HttpRequest('POST', `${api}/sets/${set}/sources`, body, { reportProgress: true })),
              () => throwError(() => new LearnError('Choose a language to record for')),
            ).pipe(
              filter(isProgressOrResponse<LearnSourceDto>),
              mapResponse({
                next: event =>
                  event.type === HttpEventType.Response
                    ? learnApiEvents.sourceCreated(toSource(event.body as LearnSourceDto, apiBaseUrl))
                    : learnApiEvents.uploadProgressed({ percent: event.total ? Math.round((event.loaded / event.total) * 100) : 0 }),
                error: error => learnApiEvents.uploadFailed({ message: apiErrorMessage(error) }),
              }),
            );
          }),
        ),

        // All changes in one line, in the order the user made them: editing a
        // card and then deleting it must not reach the server the other way round
        changes$: merge(
          events.on(capturePageEvents.sourceEdited),
          events.on(capturePageEvents.sourceDeleted),
          events.on(capturePageEvents.sourceCardLabelsChanged),
          events.on(markingPageEvents.cardSubmitted),
          events.on(markingPageEvents.cardEdited),
          events.on(markingPageEvents.cardDeleted),
          events.on(markingPageEvents.sourceMarkedDone),
        ).pipe(
          concatMap(change =>
            save(change).pipe(
              mapResponse({
                next: answer => answer,
                error: error => learnApiEvents.changeFailed({ cause: change, message: apiErrorMessage(error) }),
              }),
            ),
          ),
        ),
      };
    },
  ),
);

function isBusy(status: UploadStatus): boolean {
  return status === 'uploading' || status === 'processing';
}

/** Replaces the item with the same id, or adds it (at the start or the end). */
function upsert<T extends { id: string }>(items: T[], item: T, where: 'start' | 'end' = 'end'): T[] {
  if (items.some(existing => existing.id === item.id)) return items.map(existing => (existing.id === item.id ? item : existing));
  return where === 'start' ? [item, ...items] : [...items, item];
}

function countCards(sources: LearnSource[], sourceId: string | null, change: number): LearnSource[] {
  return sources.map(source => (source.id === sourceId ? { ...source, cardCount: source.cardCount + change } : source));
}

/** Labels any of the cards has, and those all of them have; sorted. */
function labelsOfCards(cards: LearnCard[]): { labelIds: number[]; sharedLabelIds: number[] } {
  const any = [...new Set(cards.flatMap(card => card.labelIds))].sort((a, b) => a - b);
  const shared = cards.length === 0 ? [] : any.filter(id => cards.every(card => card.labelIds.includes(id)));
  return { labelIds: any, sharedLabelIds: shared };
}

function relabel(labelIds: number[], add: number[], remove: number[]): number[] {
  return [...new Set([...labelIds, ...add])].filter(id => !remove.includes(id)).sort((a, b) => a - b);
}

function isProgressOrResponse<T>(event: HttpEvent<T>): event is HttpProgressEvent | HttpResponse<T> {
  return event.type === HttpEventType.UploadProgress || event.type === HttpEventType.Response;
}
