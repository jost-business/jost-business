import type { LearnBrowseCard } from './learn-models';

/** How many meanings a question offers: the right one and the others. */
export const CHOICE_COUNT = 4;

/** A number in [0, 1), like Math.random; tests pass their own to know the order. */
export type Random = () => number;

/** One question of a listening round: hear the card, pick its meaning. */
export interface ListenQuestion {
  card: LearnBrowseCard;
  /** The card's meaning and others, in the order shown. */
  choices: string[];
  /** Asked again after a wrong answer: it does not count as a first try. */
  again: boolean;
}

/** Two meanings that differ only in case or spaces are the same answer: offering both would make the right one a coin toss. */
export function meaningKey(meaning: string): string {
  return meaning.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en');
}

/** Fisher–Yates, with the given random numbers. */
export function shuffled<T>(items: readonly T[], random: Random): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/**
 * The card's meaning among others from the pool, shuffled; null when the
 * pool has too few other meanings. Meanings of cards that share a label with
 * the card come first: all animals or all greetings make the ear do the work,
 * not the topic. The rest of the language fills up.
 */
export function answerChoices(card: LearnBrowseCard, pool: readonly LearnBrowseCard[], random: Random): string[] | null {
  const taken = new Set([meaningKey(card.back)]);
  const near: string[] = [];
  const far: string[] = [];
  // Shuffled first, so the meaning kept of two cards that share it is not always the same
  for (const other of shuffled(pool, random)) {
    const key = meaningKey(other.back);
    if (taken.has(key)) continue;
    taken.add(key);
    (other.labelIds.some(id => card.labelIds.includes(id)) ? near : far).push(other.back);
  }
  const others = [...near, ...far].slice(0, CHOICE_COUNT - 1);
  if (others.length < CHOICE_COUNT - 1) return null;
  return shuffled([card.back, ...others], random);
}

/**
 * A round: the cards with any of the labels (all without labels), shuffled,
 * each with its choices from the whole language. Empty when the language has
 * too few meanings for a question.
 */
export function dealRound(cards: readonly LearnBrowseCard[], labelIds: readonly number[], random: Random): ListenQuestion[] {
  const asked = labelIds.length === 0 ? cards : cards.filter(card => card.labelIds.some(id => labelIds.includes(id)));
  const questions: ListenQuestion[] = [];
  for (const card of shuffled(asked, random)) {
    const choices = answerChoices(card, cards, random);
    if (choices) questions.push({ card, choices, again: false });
  }
  return questions;
}

/** Whether the language has enough different meanings for one question. */
export function hasEnoughMeanings(cards: readonly LearnBrowseCard[]): boolean {
  return new Set(cards.map(card => meaningKey(card.back))).size >= CHOICE_COUNT;
}
