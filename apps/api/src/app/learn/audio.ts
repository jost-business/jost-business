import { execFile } from 'node:child_process';
import { randomBytes, randomUUID } from 'node:crypto';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';

const run = promisify(execFile);

/**
 * Where the learning app's audio is kept (ADR 0004). In Docker a volume that
 * nginx does not mount: the reels' audio belongs to their creators, so only
 * the API hands it out, to the user it belongs to.
 */
export const LEARN_DIR = process.env['LEARN_DIR'] ?? join(process.cwd(), 'tmp', 'learn');
export const SOURCES_DIR = join(LEARN_DIR, 'sources');
export const CLIPS_DIR = join(LEARN_DIR, 'clips');

export const MAX_SOURCE_MS = 10 * 60 * 1000;
// The app checks the same limits before it sends a range (@jost/models)
export const MIN_CLIP_MS = 200;
export const MAX_CLIP_MS = 15_000;

/** The file names the API hands out, and the only ones it accepts back. */
export const AUDIO_NAME_PATTERN = '^[a-z0-9][a-z0-9-]{0,80}\\.m4a$';

/** A file ffmpeg could not read as audio, or one that is too long. */
export class AudioError extends Error {}

// Mono AAC at 96 kbit/s: plenty for speech, plays everywhere incl. Safari on
// iOS. faststart puts the index first, so playback starts before the whole
// file is loaded. No metadata from the upload is kept.
const AAC_OUTPUT = ['-vn', '-ac', '1', '-c:a', 'aac', '-b:a', '96k', '-map_metadata', '-1', '-movflags', '+faststart', '-f', 'mp4'];

// An upload is untrusted: ffmpeg would follow a playlist or concat list
// disguised as a video to other files or URLs. Only local files and the
// containers browsers and phones record into are opened.
const UPLOAD_INPUT = ['-protocol_whitelist', 'file', '-format_whitelist', 'mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,ogg,wav,mp3'];

export async function ensureLearnDirs(): Promise<void> {
  await mkdir(SOURCES_DIR, { recursive: true });
  await mkdir(CLIPS_DIR, { recursive: true });
}

/**
 * Converts an uploaded recording (tab audio as WebM, a screen recording as
 * MP4, …) into a source file. Only the first 10 minutes and a bit are
 * converted, so a long upload costs little before it is turned down.
 * Throws AudioError if there is no audio or it is too long.
 */
export async function toSourceAudio(input: string): Promise<{ file: string; durationMs: number }> {
  const file = `${randomUUID()}.m4a`;
  const output = join(SOURCES_DIR, file);
  try {
    await ffmpeg([...UPLOAD_INPUT, '-i', input, '-t', String(MAX_SOURCE_MS / 1000 + 1), ...AAC_OUTPUT, output], 120_000);
    const durationMs = await durationOf(output);
    if (durationMs > MAX_SOURCE_MS) throw new AudioError('Recordings can be at most 10 minutes long');
    return { file, durationMs };
  } catch (error) {
    // Nothing points to a file of a failed upload, so it would never be deleted
    await rm(output, { force: true });
    if (error instanceof AudioError || !isUnreadableInput(error)) throw error;
    throw new AudioError('No audio found in this file');
  }
}

/**
 * Cuts a card's clip out of a source. Seeking before the input while
 * re-encoding is exact to the sample in current ffmpeg. 10 ms fades keep the
 * cut from clicking. Every cut gets a new name, so a cached old clip is never
 * mistaken for the new one.
 */
export async function cutClip(sourceFile: string, cardId: string, startMs: number, endMs: number): Promise<string> {
  const file = `${cardId}-${randomBytes(4).toString('hex')}.m4a`;
  const seconds = (endMs - startMs) / 1000;
  const fades = `afade=t=in:d=0.01,afade=t=out:st=${Math.max(0, seconds - 0.01).toFixed(3)}:d=0.01`;
  const output = join(CLIPS_DIR, file);
  try {
    await ffmpeg(
      ['-ss', (startMs / 1000).toFixed(3), '-i', join(SOURCES_DIR, sourceFile), '-t', seconds.toFixed(3), '-af', fades, ...AAC_OUTPUT, output],
      30_000,
    );
  } catch (error) {
    await rm(output, { force: true });
    throw error;
  }
  return file;
}

/** A spoken word recorded on a phone is a few seconds; only the first minute of a recording is read. */
export const MAX_SPOKEN_UPLOAD_MS = 60_000;

// Silence before and after the word goes: trimmed from the start, reversed,
// trimmed again and turned back (ADR 0014). A little is kept so the word is
// not clipped: 50 ms before, for the breath a first consonant starts with,
// 50 ms after, for the fading end of a word that falls below the threshold
// first. -45 dB keeps a quiet room's hum out, not a soft voice.
const trimSilence = (keptSeconds: number) => `silenceremove=start_periods=1:start_threshold=-45dB:start_silence=${keptSeconds}`;
const TRIM_BOTH_ENDS = `${trimSilence(0.05)},areverse,${trimSilence(0.05)},areverse`;

/**
 * Turns a word recorded with the microphone into a card's clip: the silence
 * around it trimmed, AAC like every clip, no source kept. Throws AudioError
 * if nothing is heard, or the word is longer than a clip may be.
 */
export async function toSpokenClip(input: string, cardId: string): Promise<{ file: string; durationMs: number }> {
  const file = `${cardId}-${randomBytes(4).toString('hex')}.m4a`;
  const output = join(CLIPS_DIR, file);
  try {
    // -t before -i limits what is decoded: areverse holds all of it in memory,
    // and a few MB of low-bitrate Opus can be hours of sound
    await ffmpeg([...UPLOAD_INPUT, '-t', String(MAX_SPOKEN_UPLOAD_MS / 1000), '-i', input, '-af', TRIM_BOTH_ENDS, ...AAC_OUTPUT, output], 60_000);
    const durationMs = await durationOf(output).catch((error: unknown) => {
      if (error instanceof AudioError) return 0;
      throw error;
    });
    if (durationMs < MIN_CLIP_MS) throw new AudioError('Nothing was heard in the recording: record the word again');
    if (durationMs > MAX_CLIP_MS) throw new AudioError(`A word can be at most ${MAX_CLIP_MS / 1000} seconds long`);
    return { file, durationMs };
  } catch (error) {
    await rm(output, { force: true });
    if (error instanceof AudioError || !isUnreadableInput(error)) throw error;
    throw new AudioError('No audio found in this file');
  }
}

/** Length of an audio file in ms, read from the container. */
export async function durationOf(file: string): Promise<number> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { timeout: 10_000 });
  const seconds = Number(stdout.trim());
  if (!Number.isFinite(seconds) || seconds <= 0) throw new AudioError('No audio found in this file');
  return Math.round(seconds * 1000);
}

export async function deleteSourceFile(file: string): Promise<void> {
  await rm(join(SOURCES_DIR, file), { force: true });
}

export async function deleteClipFile(file: string): Promise<void> {
  await rm(join(CLIPS_DIR, file), { force: true });
}

/**
 * ffmpeg with an argument list, never through a shell, so no text can turn
 * into a command. All paths are built by the API from random names.
 */
/**
 * ffmpeg turned the file down (it exited with an error code). A missing
 * ffmpeg (ENOENT) or a timeout is a fault of the server, not of the file,
 * and must not be reported as one.
 */
function isUnreadableInput(error: unknown): boolean {
  const failed = error as { code?: unknown; killed?: boolean };
  return typeof failed.code === 'number' && !failed.killed;
}

async function ffmpeg(args: string[], timeout: number): Promise<void> {
  await run('ffmpeg', ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { timeout });
}
