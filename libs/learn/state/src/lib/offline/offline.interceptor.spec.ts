import { TestBed } from '@angular/core/testing';
import { HttpClient, HttpContext } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { firstValueFrom } from 'rxjs';
import type { LearnBrowseDto, LearnLanguagesDto, LearnWordsDto } from '@jost/models';
import { FROM_NETWORK_ONLY } from './offline.interceptor';
import { OfflineStorage } from './offline-storage';
import { LABELS, LANGUAGES, noConnection as failed, offlineTestBed, savedSet, WORDS } from './offline-testing';

describe('offlineInterceptor', () => {
  let http: HttpTestingController;
  let storage: OfflineStorage;

  beforeEach(async () => {
    http = await offlineTestBed();
    storage = TestBed.inject(OfflineStorage);
  });

  afterEach(() => http.verify());

  const noConnection = (url: string) => failed(http, url);
  const get = <T>(url: string, params?: Record<string, string>, context?: HttpContext) =>
    firstValueFrom(TestBed.inject(HttpClient).get<T>(url, { params, context }));

  it('sends every request to the API past the service worker, whose own 504 would hide that there is no connection', async () => {
    const write = firstValueFrom(TestBed.inject(HttpClient).post('/api/learn/wishes', {}));
    const elsewhere = firstValueFrom(TestBed.inject(HttpClient).get('/media/scene.webp'));

    const [wish] = http.match('/api/learn/wishes');
    expect(wish.request.headers.get('ngsw-bypass')).toBe('true');
    wish.flush({});
    const [media] = http.match('/media/scene.webp');
    expect(media.request.headers.has('ngsw-bypass')).toBe(false);
    media.flush({});
    await Promise.all([write, elsewhere]);
  });

  it('answers the cards with any of the labels from the device when the API cannot be reached', async () => {
    await firstValueFrom(storage.put(savedSet()));

    const answered = get<LearnBrowseDto>('/api/learn/sets/darija/browse', { labels: '2,3' });
    await noConnection('/api/learn/sets/darija/browse');

    expect((await answered).cards.map(card => card.id).sort()).toEqual(['a', 'b']);
  });

  it('answers the words, labels and the saved languages from the device', async () => {
    await firstValueFrom(storage.put(savedSet()));
    await firstValueFrom(
      storage.put(savedSet({ language: 'german', savedAt: '2026-12-20T08:00:00.000Z', languages: { ...LANGUAGES, chosen: 'german', labelIds: [9] } })),
    );

    const words = get<LearnWordsDto>('/api/learn/sets/darija/words');
    await noConnection('/api/learn/sets/darija/words');
    expect(await words).toEqual(WORDS);

    const labels = get('/api/learn/labels');
    await noConnection('/api/learn/labels');
    expect(await labels).toEqual(LABELS);

    // The newest save chose Darija; the label filters are Darija's
    const languages = get<LearnLanguagesDto>('/api/learn/languages');
    await noConnection('/api/learn/languages');
    expect(await languages).toEqual({ chosen: 'darija', languages: ['darija', 'german'], learns: ['darija', 'german'], labelIds: [2, 3] });
  });

  it('passes on what the API answers, errors included', async () => {
    await firstValueFrom(storage.put(savedSet()));

    const online = get<LearnWordsDto>('/api/learn/sets/darija/words');
    http.expectOne('/api/learn/sets/darija/words').flush({ words: [] });
    expect(await online).toEqual({ words: [] });

    const refused = get('/api/learn/sets/darija/words');
    http.expectOne('/api/learn/sets/darija/words').flush({ message: 'Log in' }, { status: 401, statusText: 'Unauthorized' });
    await expect(refused).rejects.toMatchObject({ status: 401 });
  });

  it('fails as before for what was not saved, what another account saved, and requests that must come from the API', async () => {
    await firstValueFrom(storage.put(savedSet({ account: 'u2' })));

    const otherAccount = get('/api/learn/sets/darija/words');
    await noConnection('/api/learn/sets/darija/words');
    await expect(otherAccount).rejects.toMatchObject({ status: 0 });

    const notSaved = get('/api/learn/sets/german/browse');
    await noConnection('/api/learn/sets/german/browse');
    await expect(notSaved).rejects.toMatchObject({ status: 0 });

    await firstValueFrom(storage.put(savedSet()));
    const fromNetwork = get('/api/learn/sets/darija/words', undefined, new HttpContext().set(FROM_NETWORK_ONLY, true));
    await noConnection('/api/learn/sets/darija/words');
    await expect(fromNetwork).rejects.toMatchObject({ status: 0 });
  });
});
