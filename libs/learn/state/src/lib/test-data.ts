import type { LearnCardDto, LearnQueueCardDto, LearnSourceDto } from '@jost/models';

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
    back: `Wort ${id}`,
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
    ...overrides,
  };
}

export function queueCardDto(id: string, overrides: Partial<LearnCardDto> = {}): LearnQueueCardDto {
  return { ...cardDto(id, overrides), nextDue: { again: at(MINUTE), hard: at(6 * MINUTE), good: at(10 * MINUTE), easy: at(4 * DAY) } };
}

export function sourceDto(id: string, overrides: Partial<LearnSourceDto> = {}): LearnSourceDto {
  return {
    id,
    title: `Reel ${id}`,
    reelUrl: 'https://www.instagram.com/reel/abc',
    creator: 'darija.daily',
    durationMs: 30_000,
    createdAt: at(-DAY),
    cardCount: 0,
    ...overrides,
  };
}

export { MINUTE, DAY };
