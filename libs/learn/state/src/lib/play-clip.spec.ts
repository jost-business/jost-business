import { firstValueFrom } from 'rxjs';
import { deviceMemory, LEARN_CLIP_CACHE } from '@jost/shared';
import { playClip } from './play-clip';

describe('playClip', () => {
  let played: string[];

  beforeEach(async () => {
    await firstValueFrom(deviceMemory.forget());
    played = [];
    // No sound in tests: note what would play, and end at once
    vi.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      queueMicrotask(() => this.onended?.(new Event('ended')));
      return Promise.resolve();
    });
  });

  afterEach(() => vi.restoreAllMocks());

  it('plays from the URL while online', async () => {
    await firstValueFrom(playClip('/api/learn/clips/a.m4a'), { defaultValue: undefined });

    expect(played).toEqual([new URL('/api/learn/clips/a.m4a', document.baseURI).href]);
  });

  it('plays a clip saved for offline use from the device when offline', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    await (await caches.open(LEARN_CLIP_CACHE)).put('/api/learn/clips/a.m4a', new Response(new Blob(['sound'], { type: 'audio/mp4' })));

    await firstValueFrom(playClip('/api/learn/clips/a.m4a'), { defaultValue: undefined });

    expect(played).toHaveLength(1);
    expect(played[0]).toMatch(/^blob:/);
  });

  it('tries the URL offline when the clip was not saved', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);

    await firstValueFrom(playClip('/api/learn/clips/b.m4a'), { defaultValue: undefined });

    expect(played).toEqual([new URL('/api/learn/clips/b.m4a', document.baseURI).href]);
  });

  it('plays the saved clip when the URL fails online, as on Wi-Fi without internet', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      if (!this.src.startsWith('blob:')) return Promise.reject(new DOMException('No source', 'NotSupportedError'));
      queueMicrotask(() => this.onended?.(new Event('ended')));
      return Promise.resolve();
    });
    await (await caches.open(LEARN_CLIP_CACHE)).put('/api/learn/clips/a.m4a', new Response(new Blob(['sound'], { type: 'audio/mp4' })));

    await firstValueFrom(playClip('/api/learn/clips/a.m4a'), { defaultValue: undefined });

    expect(played).toHaveLength(2);
    expect(played[1]).toMatch(/^blob:/);
  });

  it('tries nothing else when the browser refuses to play sound', async () => {
    vi.mocked(HTMLMediaElement.prototype.play).mockImplementation(function (this: HTMLMediaElement) {
      played.push(this.src);
      return Promise.reject(new DOMException('No gesture', 'NotAllowedError'));
    });
    await (await caches.open(LEARN_CLIP_CACHE)).put('/api/learn/clips/a.m4a', new Response(new Blob(['sound'], { type: 'audio/mp4' })));

    await firstValueFrom(playClip('/api/learn/clips/a.m4a'), { defaultValue: undefined });

    expect(played).toHaveLength(1);
  });
});
