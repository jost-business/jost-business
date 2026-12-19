import { TestBed } from '@angular/core/testing';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { expect, vi } from 'vitest';
import type { LearnBrowseDto, LearnLanguagesDto, LearnWordsDto, SessionDto } from '@jost/models';
import { AuthStore, deviceMemory, LEARN_CLIP_CACHE } from '@jost/shared';
import { cardDto } from '../test-data';
import { offlineInterceptor } from './offline.interceptor';
import type { OfflineSet } from './offline-storage';

// For the offline specs: a logged-in account, its lists, and a clean device

export const ME: SessionDto = { user: { id: 'u1', email: 'me@example.com', name: 'Me' } };
export const LANGUAGES: LearnLanguagesDto = { chosen: 'darija', languages: ['darija'], learns: ['darija'], labelIds: [2, 3] };
const CARDS = [cardDto('a', { labelIds: [2] }), cardDto('b', { labelIds: [3] }), cardDto('c', { labelIds: [] })];
export const BROWSE: LearnBrowseDto = {
  cards: CARDS.map(({ id, language, front, back, usage, example, clip, labelIds }) => ({ id, language, front, back, usage, example, clip, labelIds })),
};
export const WORDS: LearnWordsDto = { words: CARDS };
export const LABELS = [2, 3].map(id => ({ id, name: `Label ${id}`, color: 'mint' as const }));

/** A set as saving it would leave it, for the reads. */
export function savedSet(overrides: Partial<OfflineSet> = {}): OfflineSet {
  return {
    language: 'darija',
    account: 'u1',
    savedAt: '2026-12-21T08:00:00.000Z',
    languages: LANGUAGES,
    labels: LABELS,
    browse: BROWSE,
    words: WORDS,
    ...overrides,
  };
}

/** A clean device, the app's HTTP setup, and ME logged in. */
export async function offlineTestBed(): Promise<HttpTestingController> {
  await firstValueFrom(deviceMemory.forget());
  TestBed.configureTestingModule({
    providers: [provideHttpClient(withInterceptors([offlineInterceptor])), provideHttpClientTesting(), provideRouter([])],
  });
  const http = TestBed.inject(HttpTestingController);
  TestBed.inject(AuthStore).user();
  const session = await vi.waitFor(() => {
    const [found] = http.match('/api/auth/session');
    if (!found) throw new Error('no session request yet');
    return found;
  });
  session.flush(ME);
  await vi.waitFor(() => expect(TestBed.inject(AuthStore).user()?.id).toBe('u1'));
  return http;
}

/** Waits for a request to the URL and lets it fail as without a connection. */
export async function noConnection(http: HttpTestingController, url: string): Promise<void> {
  const request = await vi.waitFor(() => {
    const [found] = http.match(req => req.url === url);
    if (!found) throw new Error(`no request to ${url} yet`);
    return found;
  });
  request.error(new ProgressEvent('error'));
}

export const clipCached = async (name: string) => !!(await caches.match(`/api/learn/clips/${name}`, { cacheName: LEARN_CLIP_CACHE }));
