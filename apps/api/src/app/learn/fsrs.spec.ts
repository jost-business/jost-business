import { newCardState, nextDue, review } from './fsrs';

const DAY = 24 * 60 * 60 * 1000;
const now = new Date('2026-12-13T10:00:00.000Z');

describe('FSRS scheduling', () => {
  it('makes a new card due right away', async () => {
    const state = await newCardState('card-1', now);

    expect(state).toMatchObject({ due: now, fsrsState: 0, scheduleStatus: 'new', reps: 0, lapses: 0, lastReviewAt: null });
  });

  it('pushes a card known well further out than one forgotten', async () => {
    const state = await newCardState('card-1', now);

    const good = await review('card-1', state, 3, now);
    const again = await review('card-1', state, 1, now);

    expect(good.reps).toBe(1);
    expect(good.lastReviewAt).toEqual(now);
    expect(good.due.getTime()).toBeGreaterThan(now.getTime() + DAY);
    expect(again.due.getTime()).toBeLessThan(now.getTime() + DAY);
  });

  it('counts a lapse when a learned card is forgotten', async () => {
    let state = await newCardState('card-1', now);
    state = await review('card-1', state, 3, now);
    state = await review('card-1', state, 1, state.due);

    expect(state.lapses).toBe(1);
    expect(state.fsrsState).toBe(3); // Relearning
  });

  it('keeps working with a state that went through JSON and the database', async () => {
    const state = await review('card-1', await newCardState('card-1', now), 3, now);
    const stored = { ...state, due: new Date(state.due.toISOString()), lastReviewAt: new Date(now.toISOString()) };

    const next = await review('card-1', stored, 3, stored.due);

    expect(next.due.getTime()).toBeGreaterThan(stored.due.getTime());
  });

  it('rates a card whose last review lies a little in the future, as after a clock change', async () => {
    const state = await review('card-1', await newCardState('card-1', now), 3, now);

    await expect(review('card-1', state, 3, new Date(now.getTime() - 60_000))).resolves.toBeDefined();
  });

  it('shows the next due date of every rating, from short to long', async () => {
    const due = await nextDue('card-1', await newCardState('card-1', now), now);
    const times = [due.again, due.hard, due.good, due.easy].map(iso => new Date(iso).getTime());

    expect(times).toEqual([...times].sort((a, b) => a - b));
    expect(times[0]).toBeGreaterThan(now.getTime());
  });
});
