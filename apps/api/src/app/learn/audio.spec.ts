import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { makeRecording } from '../../test/test-app';

type Audio = typeof import('./audio');

describe('learn audio', () => {
  let dir: string;
  let audio: Audio;

  beforeAll(async () => {
    dir = await mkdtemp(join(tmpdir(), 'learn-audio-'));
    // Read when the module loads, so set before importing it
    process.env['LEARN_DIR'] = dir;
    audio = await import('./audio');
    await audio.ensureLearnDirs();
  });

  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it('converts a recording into a source and cuts an exact clip from it', async () => {
    const source = await audio.toSourceAudio(await makeRecording(3, dir));

    expect(source.file).toMatch(new RegExp(audio.AUDIO_NAME_PATTERN));
    expect(source.durationMs).toBeGreaterThan(2900);
    expect(source.durationMs).toBeLessThan(3100);

    const clip = await audio.cutClip(source.file, 'card-1', 1000, 1800);
    const length = await audio.durationOf(join(audio.CLIPS_DIR, clip));

    expect(clip).toMatch(/^card-1-[0-9a-f]{8}\.m4a$/);
    // AAC frames are ~21 ms; the cut is exact up to that
    expect(Math.abs(length - 800)).toBeLessThan(50);
  });

  it('gives every cut a new name', async () => {
    const source = await audio.toSourceAudio(await makeRecording(2, dir));

    const first = await audio.cutClip(source.file, 'card-2', 0, 500);
    const second = await audio.cutClip(source.file, 'card-2', 0, 500);

    expect(first).not.toBe(second);
  });

  it('turns down a file without audio', async () => {
    const text = join(dir, 'not-audio.mp4');
    await writeFile(text, 'hello');

    await expect(audio.toSourceAudio(text)).rejects.toBeInstanceOf(audio.AudioError);
  });

  it('turns down a recording longer than 10 minutes and keeps nothing of it', async () => {
    await expect(audio.toSourceAudio(await makeRecording(601.5, dir))).rejects.toThrow('at most 10 minutes');

    // Only the sources of the tests above
    expect(await readdir(audio.SOURCES_DIR)).toHaveLength(2);
  });
});
