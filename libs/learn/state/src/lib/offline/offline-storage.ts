import { DOCUMENT, inject, Injectable } from '@angular/core';
import { filter, from, map, mergeMap, Observable, of, switchMap, toArray } from 'rxjs';
import type { LearnBrowseDto, LearnLabelDto, LearnLanguage, LearnLanguagesDto, LearnWordsDto } from '@jost/models';
import { LEARN_CLIP_CACHE, LEARN_OFFLINE_DATABASE } from '@jost/shared';

/** One language saved for offline use, as the API answered when it was saved. */
export interface OfflineSet {
  language: LearnLanguage;
  /** The account that saved it: another one never sees it. */
  account: string;
  /** ISO 8601. */
  savedAt: string;
  /** With this set chosen, so its labelIds are this set's. */
  languages: LearnLanguagesDto;
  labels: LearnLabelDto[];
  /** Every card of the set, without a label filter. */
  browse: LearnBrowseDto;
  words: LearnWordsDto;
}

/** What the pages say about a saved set. */
export interface OfflineSummary {
  language: LearnLanguage;
  savedAt: Date;
  cards: number;
}

export function summaryOf(set: OfflineSet): OfflineSummary {
  return { language: set.language, savedAt: new Date(set.savedAt), cards: set.browse.cards.length };
}

const STORE = 'sets';
const VERSION = 1;

/** A request of IndexedDB as an Observable of its result. */
function result<T>(request: IDBRequest<T>): Observable<T> {
  return new Observable<T>(subscriber => {
    request.onsuccess = () => {
      subscriber.next(request.result);
      subscriber.complete();
    };
    request.onerror = () => subscriber.error(request.error);
  });
}

/** Completes once the transaction's writes are on disk. */
function committed(transaction: IDBTransaction): Observable<void> {
  return new Observable<void>(subscriber => {
    transaction.oncomplete = () => {
      subscriber.next();
      subscriber.complete();
    };
    transaction.onerror = transaction.onabort = () => subscriber.error(transaction.error);
  });
}

/**
 * The cards and clips saved for offline use (ADR 0018): the API's answers in
 * IndexedDB, one entry per language, and the clips in Cache Storage, under
 * the URL the app plays them by. IndexedDB is used directly, wrapped in
 * Observables: four calls do not need a library.
 *
 * Each call opens the database and closes it when done, so no connection
 * stays open to block deleting it on logout (device-memory.ts).
 */
@Injectable({ providedIn: 'root' })
export class OfflineStorage {
  private readonly document = inject(DOCUMENT);

  /** Runs `work` with the database open; closes it when the work is done or dropped. */
  private withDatabase<T>(work: (database: IDBDatabase) => Observable<T>): Observable<T> {
    return new Observable<T>(subscriber => {
      const request = indexedDB.open(LEARN_OFFLINE_DATABASE, VERSION);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE, { keyPath: 'language' });
      request.onerror = () => subscriber.error(request.error);
      let database: IDBDatabase | undefined;
      let subscription: { unsubscribe(): void } | undefined;
      request.onsuccess = () => {
        database = request.result;
        // A newer version or a delete elsewhere waits for no one here
        database.onversionchange = () => database?.close();
        subscription = work(database).subscribe(subscriber);
      };
      return () => {
        subscription?.unsubscribe();
        if (database) database.close();
        // Dropped while opening: close it once open, or it blocks deleting the database on logout
        else request.onsuccess = () => request.result.close();
      };
    });
  }

  /** Every saved set, of any account. */
  sets(): Observable<OfflineSet[]> {
    return this.withDatabase(database => result(database.transaction(STORE).objectStore(STORE).getAll() as IDBRequest<OfflineSet[]>));
  }

  /** Saves a set, replacing the one of its language. */
  put(set: OfflineSet): Observable<void> {
    return this.withDatabase(database => {
      const transaction = database.transaction(STORE, 'readwrite');
      transaction.objectStore(STORE).put(set);
      return committed(transaction);
    });
  }

  /** Removes the sets of these languages. */
  remove(languages: LearnLanguage[]): Observable<void> {
    if (languages.length === 0) return of(undefined);
    return this.withDatabase(database => {
      const transaction = database.transaction(STORE, 'readwrite');
      for (const language of languages) transaction.objectStore(STORE).delete(language);
      return committed(transaction);
    });
  }

  /** The clips not in the cache yet; those there are kept, as clips never change under their name. */
  missingClips(urls: string[]): Observable<string[]> {
    return from(caches.open(LEARN_CLIP_CACHE)).pipe(
      switchMap(cache => from(Promise.all(urls.map(url => cache.match(url))))),
      map(hits => urls.filter((_url, index) => !hits[index])),
    );
  }

  /** Keeps a clip under the URL the app plays it by. */
  putClip(url: string, clip: Blob): Observable<void> {
    return from(caches.open(LEARN_CLIP_CACHE).then(cache => cache.put(url, new Response(clip))));
  }

  /** Removes the clips no saved set plays any more. */
  keepOnlyClips(urls: string[]): Observable<void> {
    // Keys are absolute; the app's URLs are relative to the page
    const kept = new Set(urls.map(url => new URL(url, this.document.baseURI).href));
    return from(caches.open(LEARN_CLIP_CACHE)).pipe(
      switchMap(cache =>
        from(cache.keys()).pipe(
          switchMap(requests => from(requests)),
          filter(request => !kept.has(request.url)),
          mergeMap(request => from(cache.delete(request))),
          toArray(),
        ),
      ),
      map(() => undefined),
    );
  }

  /**
   * Asks the browser to keep what is saved when space runs low. Answers
   * whether it will; asking again is harmless. Safari may still clear it
   * after weeks without a visit.
   */
  persist(): Observable<boolean> {
    return from(navigator.storage?.persist?.() ?? Promise.resolve(false));
  }
}
