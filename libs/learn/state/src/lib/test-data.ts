import { TestBed } from '@angular/core/testing';
import type { Dispatcher } from '@ngrx/signals/events';
import type { LearnCardDto, LearnQueueCardDto, LearnSourceDto, LearnWordDto } from '@jost/models';

import { LanguageStore } from './language.store';
import { learnApiEvents } from './learn-events';

// Test data in the shape the API sends. Only imported by specs.

export const NOW = Date.parse('2026-12-13T10:00:00.000Z');
const MINUTE = 60 * 1000;
const DAY = 24 * 60 * MINUTE;

export const at = (offset: number) => new Date(NOW + offset).toISOString();

export function cardDto(id: string, overrides: Partial<LearnCardDto> = {}): LearnCardDto {
  return {
    id,
    language: 'darija',
    front: `word ${id}`,
    back: `word ${id} in English`,
    usage: null,
    example: null,
    sourceId: 'source-1',
    startMs: 1000,
    endMs: 1800,
    clip: `${id}-abcd1234.m4a`,
    due: at(0),
    status: 'new',
    reps: 0,
    lapses: 0,
    lastReviewAt: null,
    createdAt: at(-DAY),
    labelIds: [],
    ...overrides,
  };
}

export function queueCardDto(id: string, overrides: Partial<LearnCardDto> = {}): LearnQueueCardDto {
  return { ...cardDto(id, overrides), nextDue: { again: at(MINUTE), hard: at(6 * MINUTE), good: at(10 * MINUTE), easy: at(4 * DAY) } };
}

export function wordDto(id: string, overrides: Partial<LearnWordDto> = {}): LearnWordDto {
  return { ...cardDto(id), sourceTitle: 'At the café', ...overrides };
}

export function sourceDto(id: string, overrides: Partial<LearnSourceDto> = {}): LearnSourceDto {
  return {
    id,
    language: 'darija',
    title: `Reel ${id}`,
    reelUrl: 'https://www.instagram.com/reel/abc',
    creator: 'darija.daily',
    durationMs: 30_000,
    createdAt: at(-DAY),
    doneAt: null,
    cardCount: 0,
    labelIds: [],
    ...overrides,
  };
}

export { MINUTE, DAY };

/**
 * A WAV file: silence, then a tone from toneFrom seconds on, so a waveform
 * has a quiet and a loud part. Browsers decode WAV without any codec.
 */
export function wavFile(seconds: number, toneFrom = 0, sampleRate = 48_000): ArrayBuffer {
  const samples = Math.round(seconds * sampleRate);
  const view = new DataView(new ArrayBuffer(44 + samples * 2));
  const text = (offset: number, value: string) => [...value].forEach((char, index) => view.setUint8(offset + index, char.charCodeAt(0)));
  text(0, 'RIFF');
  view.setUint32(4, 36 + samples * 2, true);
  text(8, 'WAVEfmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  text(36, 'data');
  view.setUint32(40, samples * 2, true);
  for (let index = 0; index < samples; index++) {
    const loud = index >= toneFrom * sampleRate;
    view.setInt16(44 + index * 2, loud ? Math.round(Math.sin((2 * Math.PI * 440 * index) / sampleRate) * 0.8 * 32767) : 0, true);
  }
  return view.buffer;
}

/**
 * The account learns Darija only, and its cards have every label, so the
 * chosen language narrows no filter; the LanguageStore asks nothing more.
 */
export function languagesKnown(dispatcher: Dispatcher): void {
  TestBed.inject(LanguageStore);
  dispatcher.dispatch(
    learnApiEvents.languagesLoaded({ chosen: 'darija', languages: ['darija'], labelIds: Array.from({ length: 100 }, (_, index) => index + 1) }),
  );
}

/** No labels, known already: for specs of stores that do not filter by them. */
export function noLabels(dispatcher: Dispatcher): void {
  dispatcher.dispatch(learnApiEvents.labelsLoaded({ labels: [] }));
}
