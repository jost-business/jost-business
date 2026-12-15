import { Component, computed, input, output } from '@angular/core';
import type { LearnRating } from '@jost/models';

/** When a card would be due next for each rating. */
export interface NextDueDates {
  again: Date;
  hard: Date;
  good: Date;
  easy: Date;
}

const RATINGS = [
  { rating: 1, label: 'Again', key: 'again' },
  { rating: 2, label: 'Hard', key: 'hard' },
  { rating: 3, label: 'Good', key: 'good' },
  { rating: 4, label: 'Easy', key: 'easy' },
] as const satisfies readonly { rating: LearnRating; label: string; key: keyof NextDueDates }[];

/**
 * How well the user knew a card, each choice with when the card comes back
 * (in a review; a practice round has no dates).
 * Keys 1–4 are the page's to handle; the buttons name them.
 */
@Component({
  selector: 'jost-rating-buttons',
  templateUrl: './rating-buttons.component.html',
  styleUrl: './rating-buttons.component.scss',
})
export class RatingButtonsComponent {
  /** None in a practice round: the schedule stays as it is (ADR 0009). */
  readonly nextDue = input.required<NextDueDates | null>();

  readonly rated = output<LearnRating>();

  protected readonly choices = computed(() => {
    const nextDue = this.nextDue();
    // Measured from when the card is shown: the server worked the dates out moments ago
    const now = Date.now();
    return RATINGS.map(choice => ({ ...choice, after: nextDue && formatInterval(nextDue[choice.key].getTime() - now) }));
  });
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A time span the short way people say it: "10 min", "3 hr", "4 days", "2 mths". */
export function formatInterval(ms: number): string {
  const [value, unit] =
    ms < HOUR
      ? [Math.max(1, Math.round(ms / MINUTE)), 'minute']
      : ms < DAY
        ? [Math.round(ms / HOUR), 'hour']
        : ms < 30 * DAY
          ? [Math.round(ms / DAY), 'day']
          : ms < 365 * DAY
            ? [Math.round(ms / (30 * DAY)), 'month']
            : [Math.round(ms / (36.5 * DAY)) / 10, 'year'];
  return new Intl.NumberFormat('en', { style: 'unit', unit, unitDisplay: 'short' }).format(value);
}
