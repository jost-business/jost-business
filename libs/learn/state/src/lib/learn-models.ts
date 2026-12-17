import type { LearnBrowseCardDto, LearnCardDto, LearnNextDue, LearnQueueCardDto, LearnSourceDto, LearnWordDto } from '@jost/models';

/** A source as the app uses it: dates as Date, the audio URL worked out. */
export interface LearnSource extends Omit<LearnSourceDto, 'createdAt' | 'doneAt'> {
  createdAt: Date;
  /** When its sound was deleted (ADR 0008); null while words can be marked. */
  doneAt: Date | null;
  audioUrl: string;
}

/** A card as the app uses it: dates as Date, the clip URL worked out. */
export interface LearnCard extends Omit<LearnCardDto, 'due' | 'lastReviewAt' | 'createdAt'> {
  due: Date;
  lastReviewAt: Date | null;
  createdAt: Date;
  clipUrl: string;
}

/** A card to go through without rating, with the clip URL worked out. */
export interface LearnBrowseCard extends LearnBrowseCardDto {
  clipUrl: string;
}

/** A card with the title of the recording it comes from. */
export interface LearnWord extends LearnCard {
  sourceTitle: string | null;
}

/** A card to review, with when it would be due after each rating. */
export interface LearnQueueCard extends LearnCard {
  nextDue: Record<keyof LearnNextDue, Date>;
}

/** A part of a recording, in milliseconds from its start. */
export interface LearnRange {
  startMs: number;
  endMs: number;
}

/** What the user sends to create a source: the recording and what it is. */
export interface NewLearnSource {
  file: Blob;
  fileName: string;
  title: string;
  reelUrl: string | null;
  creator: string | null;
}

export function toSource(dto: LearnSourceDto, apiBaseUrl: string): LearnSource {
  return {
    ...dto,
    createdAt: new Date(dto.createdAt),
    doneAt: dto.doneAt ? new Date(dto.doneAt) : null,
    audioUrl: `${apiBaseUrl}/learn/sources/${encodeURIComponent(dto.id)}/audio`,
  };
}

export function toCard(dto: LearnCardDto, apiBaseUrl: string): LearnCard {
  return {
    ...dto,
    due: new Date(dto.due),
    lastReviewAt: dto.lastReviewAt ? new Date(dto.lastReviewAt) : null,
    createdAt: new Date(dto.createdAt),
    clipUrl: `${apiBaseUrl}/learn/clips/${encodeURIComponent(dto.clip)}`,
  };
}

export function toQueueCard(dto: LearnQueueCardDto, apiBaseUrl: string): LearnQueueCard {
  const { nextDue, ...card } = dto;
  return {
    ...toCard(card, apiBaseUrl),
    nextDue: {
      again: new Date(nextDue.again),
      hard: new Date(nextDue.hard),
      good: new Date(nextDue.good),
      easy: new Date(nextDue.easy),
    },
  };
}

export function toWord(dto: LearnWordDto, apiBaseUrl: string): LearnWord {
  return { ...toCard(dto, apiBaseUrl), sourceTitle: dto.sourceTitle };
}

export function toBrowseCard(dto: LearnBrowseCardDto, apiBaseUrl: string): LearnBrowseCard {
  return { ...dto, clipUrl: `${apiBaseUrl}/learn/clips/${encodeURIComponent(dto.clip)}` };
}
