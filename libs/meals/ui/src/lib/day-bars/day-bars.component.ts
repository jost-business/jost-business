import { Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import type { DaySummaryDto } from '@jost/models';
import { AmountPipe } from '../amount';

/**
 * The calories of some days under each other, each against the goal it had.
 * Every bar has its number beside it, and a line marks the goal, so nothing
 * depends on seeing colours.
 */
@Component({
  selector: 'jost-day-bars',
  imports: [AmountPipe, DatePipe, RouterLink],
  template: `
    <ul>
      @for (row of rows(); track row.date) {
        <li>
          <a routerLink="/" [queryParams]="row.date === today() ? {} : { date: row.date }">
            <span class="day">{{ row.date | date: 'EEE d' }}</span>
            <span class="track" aria-hidden="true">
              <span class="bar" [class.over]="row.over" [style.width.%]="row.width"></span>
              @if (row.goal !== null) {
                <span class="goal" [style.inset-inline-start.%]="row.goal"></span>
              }
            </span>
            <span class="kcal">
              {{ row.kcal | amount: 'kcal' }}
              @if (row.over) {
                <span class="visually-hidden">, over the goal</span>
              }
            </span>
            @if (row.open > 0) {
              <span class="open">{{ row.open }} not checked</span>
            }
          </a>
        </li>
      }
    </ul>
    @if (hasGoal()) {
      <p><span class="key" aria-hidden="true"></span> The line is the goal of the day.</p>
    }
  `,
  styleUrl: './day-bars.component.scss',
})
export class DayBarsComponent {
  readonly days = input.required<readonly DaySummaryDto[]>();
  /** Its link has no date, so the day page moves on at midnight. */
  readonly today = input.required<string>();

  protected readonly hasGoal = computed(() => this.days().some(({ goalKcal }) => goalKcal !== null));
  protected readonly rows = computed(() => {
    // One scale for all days, from 0: the lengths can be compared
    const most = Math.max(1, ...this.days().flatMap(({ goalKcal, totals }) => [goalKcal ?? 0, totals.kcal.amount ?? 0]));
    return this.days().map(({ date, goalKcal, open, totals }) => {
      const kcal = totals.kcal.amount;
      return {
        date,
        kcal,
        open,
        width: ((kcal ?? 0) / most) * 100,
        goal: goalKcal === null ? null : (goalKcal / most) * 100,
        over: goalKcal !== null && Math.round(kcal ?? 0) > goalKcal,
      };
    });
  });
}
