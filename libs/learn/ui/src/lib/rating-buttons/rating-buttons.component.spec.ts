import { TestBed } from '@angular/core/testing';
import { page, userEvent } from 'vitest/browser';
import type { LearnRating } from '@jost/models';
import { formatInterval, type NextDueDates, RatingButtonsComponent } from './rating-buttons.component';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;

describe('RatingButtonsComponent', () => {
  function render(nextDue: NextDueDates) {
    const fixture = TestBed.createComponent(RatingButtonsComponent);
    fixture.componentRef.setInput('nextDue', nextDue);
    const rated: LearnRating[] = [];
    fixture.componentInstance.rated.subscribe(rating => rated.push(rating));
    fixture.detectChanges();
    return rated;
  }

  const inFuture = (ms: number) => new Date(Date.now() + ms);
  const NEXT: NextDueDates = { again: inFuture(MINUTE), hard: inFuture(6 * MINUTE), good: inFuture(10 * MINUTE), easy: inFuture(3 * DAY) };

  it('names each choice with when the card comes back, and its key', async () => {
    render(NEXT);

    const group = page.getByRole('group', { name: 'How well did you know it?' });
    await expect.element(group.getByRole('button', { name: 'Again 1 min' })).toHaveAttribute('aria-keyshortcuts', '1');
    await expect.element(group.getByRole('button', { name: 'Hard 6 min' })).toHaveAttribute('aria-keyshortcuts', '2');
    await expect.element(group.getByRole('button', { name: 'Good 10 min' })).toHaveAttribute('aria-keyshortcuts', '3');
    await expect.element(group.getByRole('button', { name: 'Easy 3 days' })).toHaveAttribute('aria-keyshortcuts', '4');
  });

  it('tells which choice was made', async () => {
    const rated = render(NEXT);

    await userEvent.click(page.getByRole('button', { name: /^Good/ }));
    await userEvent.click(page.getByRole('button', { name: /^Again/ }));

    expect(rated).toEqual([3, 1]);
  });
});

describe('formatInterval', () => {
  it.each([
    [10_000, '1 min'],
    [10 * MINUTE, '10 min'],
    [3 * 60 * MINUTE, '3 hr'],
    [DAY, '1 day'],
    [12 * DAY, '12 days'],
    [65 * DAY, '2 mths'],
    [400 * DAY, '1.1 yrs'],
  ])('says %i ms as %s', (ms, text) => {
    expect(formatInterval(ms)).toBe(text);
  });

  it('shows no dates in a practice round', async () => {
    const fixture = TestBed.createComponent(RatingButtonsComponent);
    fixture.componentRef.setInput('nextDue', null);
    fixture.detectChanges();

    await expect.element(page.getByRole('button', { name: 'Again', exact: true })).toBeVisible();
    await expect.element(page.getByRole('button', { name: 'Easy', exact: true })).toBeVisible();
  });
});
