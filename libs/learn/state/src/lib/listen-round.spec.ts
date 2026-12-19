import { answerChoices, CHOICE_COUNT, dealRound, hasEnoughMeanings, meaningKey, shuffled } from './listen-round';
import { toBrowseCard, type LearnBrowseCard } from './learn-models';
import { cardDto } from './test-data';

function card(id: string, back: string, labelIds: number[] = []): LearnBrowseCard {
  return toBrowseCard(cardDto(id, { back, labelIds }), '/api');
}

/** Always swaps with the first place: a known order too. */
const first = () => 0;
/** Always the last place: shuffled() keeps the order. */
const keep = () => 0.999;

describe('listen round', () => {
  it('shuffles with the random numbers given, leaving the input alone', () => {
    const items = [1, 2, 3, 4];
    expect(shuffled(items, keep)).toEqual([1, 2, 3, 4]);
    expect(shuffled(items, first)).toEqual([2, 3, 4, 1]);
    expect(items).toEqual([1, 2, 3, 4]);
  });

  it('treats meanings that differ only in case and spaces as the same', () => {
    expect(meaningKey('  Thank   you ')).toBe(meaningKey('thank you'));
    expect(meaningKey('thanks')).not.toBe(meaningKey('thank you'));
  });

  it('offers the meaning among three others, those of cards with a shared label first', () => {
    const asked = card('a', 'cat', [1]);
    const pool = [asked, card('b', 'hello'), card('c', 'dog', [1]), card('d', 'goodbye'), card('e', 'bird', [1, 2]), card('f', 'please')];

    const choices = answerChoices(asked, pool, keep);

    expect(choices).toHaveLength(CHOICE_COUNT);
    expect([...(choices ?? [])].sort()).toEqual(['bird', 'cat', 'dog', 'hello']);
  });

  it('fills up from the rest of the language when the label has too few', () => {
    const asked = card('a', 'cat', [1]);
    const pool = [asked, card('c', 'dog', [1]), card('b', 'hello'), card('d', 'goodbye')];

    expect([...(answerChoices(asked, pool, keep) ?? [])].sort()).toEqual(['cat', 'dog', 'goodbye', 'hello']);
  });

  it('never offers the same meaning twice, nor the right one as a wrong one', () => {
    const asked = card('a', 'Thank you');
    const pool = [asked, card('b', 'thank you'), card('c', 'hello'), card('d', 'Hello '), card('e', 'yes'), card('f', 'no')];

    const choices = answerChoices(asked, pool, keep) ?? [];

    expect(new Set(choices.map(meaningKey)).size).toBe(CHOICE_COUNT);
    expect(choices.filter(choice => meaningKey(choice) === 'thank you')).toEqual(['Thank you']);
  });

  it('offers nothing when the language has fewer than four meanings', () => {
    const asked = card('a', 'yes');
    const pool = [asked, card('b', 'no'), card('c', 'maybe'), card('d', 'No')];

    expect(answerChoices(asked, pool, keep)).toBeNull();
    expect(hasEnoughMeanings(pool)).toBe(false);
    expect(hasEnoughMeanings([...pool, card('e', 'never')])).toBe(true);
  });

  it('asks the cards of the labels, with wrong meanings from the whole language', () => {
    const cards = [card('a', 'cat', [1]), card('b', 'hello'), card('c', 'goodbye'), card('d', 'please'), card('e', 'dog', [1])];

    const round = dealRound(cards, [1], Math.random);

    expect(round.map(question => question.card.id).sort()).toEqual(['a', 'e']);
    for (const question of round) {
      expect(question.choices).toContain(question.card.back);
      expect(question.again).toBe(false);
    }
    expect(dealRound(cards, [], Math.random)).toHaveLength(5);
    expect(dealRound(cards.slice(0, 3), [], Math.random)).toEqual([]);
  });
});
