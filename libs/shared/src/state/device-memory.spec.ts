import { firstValueFrom } from 'rxjs';
import { HttpErrorResponse } from '@angular/common/http';
import { deviceMemory, isOffline, LEARN_CLIP_CACHE, LEARN_OFFLINE_DATABASE, OFFLINE_DAYS } from './device-memory';

const ME = { id: 'u1', email: 'me@example.com', name: 'Me' };
const DAY = 24 * 60 * 60 * 1000;

describe('deviceMemory', () => {
  beforeEach(() => firstValueFrom(deviceMemory.forget()));
  afterEach(() => vi.useRealTimers());

  it('remembers who is logged in, without the e-mail address', () => {
    deviceMemory.rememberSession(ME);

    expect(deviceMemory.recallSession()).toEqual({ id: 'u1', name: 'Me', email: '' });
    expect(JSON.stringify(localStorage)).not.toContain('me@example.com');
  });

  it(`trusts what the API said for ${OFFLINE_DAYS} days and no longer`, () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    deviceMemory.rememberSession(ME);
    deviceMemory.rememberAnswers('u1', { 'can_view set:darija': true });

    vi.setSystemTime(Date.now() + OFFLINE_DAYS * DAY);
    expect(deviceMemory.recallSession()?.id).toBe('u1');
    expect(deviceMemory.recallAnswers('u1')).toEqual({ 'can_view set:darija': true });

    vi.setSystemTime(Date.now() + 60_000);
    expect(deviceMemory.recallSession()).toBeNull();
    expect(deviceMemory.recallAnswers('u1')).toEqual({});
  });

  it('adds answers for the same account and drops those of another', () => {
    deviceMemory.rememberAnswers('u1', { 'can_view set:darija': true });
    deviceMemory.rememberAnswers('u1', { 'can_capture set:darija': false });
    expect(deviceMemory.recallAnswers('u1')).toEqual({ 'can_view set:darija': true, 'can_capture set:darija': false });
    expect(deviceMemory.recallAnswers('u2')).toEqual({});

    deviceMemory.rememberAnswers('u2', { 'can_view set:german': true });
    expect(deviceMemory.recallAnswers('u1')).toEqual({});
  });

  it('forgets the account and its answers when the API says there is no session', () => {
    deviceMemory.rememberSession(ME);
    deviceMemory.rememberAnswers('u1', { 'can_view set:darija': true });

    deviceMemory.rememberSession(null);

    expect(deviceMemory.recallSession()).toBeNull();
    expect(deviceMemory.recallAnswers('u1')).toEqual({});
  });

  it('forgets everything on logout, the cards and clips saved for offline use too', async () => {
    deviceMemory.rememberSession(ME);
    await (await caches.open(LEARN_CLIP_CACHE)).put('/api/learn/clips/a.m4a', new Response('sound'));
    await new Promise<void>(resolve => {
      const request = indexedDB.open(LEARN_OFFLINE_DATABASE);
      request.onsuccess = () => {
        request.result.close();
        resolve();
      };
    });

    await firstValueFrom(deviceMemory.forget());

    expect(deviceMemory.recallSession()).toBeNull();
    expect(await caches.has(LEARN_CLIP_CACHE)).toBe(false);
    expect((await indexedDB.databases()).map(database => database.name)).not.toContain(LEARN_OFFLINE_DATABASE);
  });

  it('counts only a request without any answer as offline', () => {
    expect(isOffline(new HttpErrorResponse({ status: 0 }))).toBe(true);
    expect(isOffline(new HttpErrorResponse({ status: 502 }))).toBe(false);
    expect(isOffline(new HttpErrorResponse({ status: 401 }))).toBe(false);
    expect(isOffline(new Error('other'))).toBe(false);
  });
});
