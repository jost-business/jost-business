import { inject } from '@angular/core';
import { HttpContextToken, type HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { catchError, map, type Observable, throwError } from 'rxjs';
import { LEARN_LANGUAGE_CODES, type LearnBrowseDto, type LearnLanguagesDto } from '@jost/models';
import { API_BASE_URL, AuthStore, BYPASS_SERVICE_WORKER, isOffline } from '@jost/shared';
import { type OfflineSet, OfflineStorage } from './offline-storage';

/** Set on a request that must come from the API: what is saved for offline use is saved from it. */
export const FROM_NETWORK_ONLY = new HttpContextToken<boolean>(() => false);

/** What a saved set answers for a path below /learn, or undefined for a path it does not know. */
type Answer = (sets: OfflineSet[], params: URLSearchParams) => unknown;

function answerFor(path: string): Answer | undefined {
  if (path === '/learn/languages') return languages;
  if (path === '/learn/labels') return sets => newest(sets)?.labels;
  const match = /^\/learn\/sets\/([a-z]+)\/(browse|words)$/.exec(path);
  if (!match) return undefined;
  const [, language, list] = match;
  return (sets, params) => {
    const set = sets.find(saved => saved.language === language);
    if (!set) return undefined;
    return list === 'words' ? set.words : browse(set.browse, params);
  };
}

function newest(sets: OfflineSet[]): OfflineSet | undefined {
  return sets.reduce<OfflineSet | undefined>((found, set) => (!found || set.savedAt > found.savedAt ? set : found), undefined);
}

/**
 * Only the saved languages can be chosen; the one chosen when they were saved
 * stays chosen if it is among them. The label filters show the labels of the
 * chosen one's cards.
 */
function languages(sets: OfflineSet[]): LearnLanguagesDto | undefined {
  const last = newest(sets);
  if (!last) return undefined;
  const chosen = sets.find(set => set.language === last.languages.chosen) ?? last;
  const saved = LEARN_LANGUAGE_CODES.filter(code => sets.some(set => set.language === code));
  return {
    chosen: chosen.language,
    languages: saved,
    // A set is saved because it is learned; leaving it removes it once online (ADR 0019)
    learns: saved,
    labelIds: chosen.languages.labelIds,
  };
}

/** As the API does it: the cards with any of the labels, shuffled. */
function browse(saved: LearnBrowseDto, params: URLSearchParams): LearnBrowseDto {
  const labels = (params.get('labels') ?? '').split(',').filter(Boolean).map(Number);
  const cards = saved.cards.filter(card => labels.length === 0 || card.labelIds.some(id => labels.includes(id)));
  // Fisher–Yates
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return { cards };
}

/**
 * Answers the reads of the cards pages from what was saved for offline use
 * (ADR 0018) when the API cannot be reached: the request failed without an
 * answer (status 0). Online every request goes to the API as before, and an
 * answer of the API (401, 404, 500) is never covered up. The stores do not
 * know where an answer came from.
 *
 * Every request to the API goes past the service worker (ngsw-bypass): its
 * own 504 for a request it cannot fetch would hide that there is no
 * connection.
 */
export const offlineInterceptor: HttpInterceptorFn = (original, next) => {
  const apiBaseUrl = inject(API_BASE_URL);
  if (!original.url.startsWith(`${apiBaseUrl}/`)) return next(original);
  // Past the service worker, which would answer a failed request with a 504 of its own
  const request = original.clone({ setHeaders: BYPASS_SERVICE_WORKER });
  if (request.method !== 'GET' || request.context.get(FROM_NETWORK_ONLY) || !request.url.startsWith(`${apiBaseUrl}/learn/`)) return next(request);
  const answer = answerFor(request.url.slice(apiBaseUrl.length));
  if (!answer) return next(request);

  const storage = inject(OfflineStorage);
  const auth = inject(AuthStore);
  return next(request).pipe(
    catchError((error: unknown): Observable<HttpResponse<unknown>> => {
      if (!isOffline(error)) return throwError(() => error);
      return storage.sets().pipe(
        map(sets => {
          const account = auth.user()?.id;
          const body = answer(
            sets.filter(set => set.account === account),
            new URLSearchParams(request.params.toString()),
          );
          // Nothing saved for it: the request fails as it did
          if (body === undefined) throw error;
          return new HttpResponse({ status: 200, statusText: 'OK (saved for offline use)', url: request.url, body });
        }),
        catchError(() => throwError(() => error)),
      );
    }),
  );
};
