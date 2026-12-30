import { Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Events, injectDispatch } from '@ngrx/signals/events';
import { documentEvents } from '@jost/shared';
import { addDays, dayOf, historyPageEvents, HistoryStore, isDay, monthOf, weekOf } from '@jost/meals/state';
import { AmountPipe, DayBarsComponent, NutrientListComponent } from '@jost/meals/ui';

/** A week or a month: the calories of each day against its goal, and what an average day held. */
@Component({
  selector: 'jost-history-page',
  imports: [AmountPipe, DatePipe, DayBarsComponent, NutrientListComponent, RouterLink],
  templateUrl: './history-page.component.html',
  styleUrls: ['../page.scss', './history-page.component.scss'],
})
export class HistoryPageComponent {
  /** From the address: ?view=month, a week without it; ?date= any day of it, today without it. */
  readonly view = input<string>();
  readonly date = input<string>();

  protected readonly store = inject(HistoryStore);
  protected readonly dispatch = injectDispatch(historyPageEvents);

  protected readonly today = signal(dayOf(new Date()));
  protected readonly isMonth = computed(() => this.view() === 'month');
  private readonly day = computed(() => {
    const date = this.date();
    return isDay(date) && date < this.today() ? date : this.today();
  });
  protected readonly range = computed(() => (this.isMonth() ? monthOf(this.day()) : weekOf(this.day())));
  protected readonly isNow = computed(() => this.range().to >= this.today());

  protected readonly before = computed(() => this.address(this.isMonth(), addDays(this.range().from, -1)));
  protected readonly after = computed(() => this.address(this.isMonth(), addDays(this.range().to, 1)));
  protected readonly asWeek = computed(() => this.address(false, this.day()));
  protected readonly asMonth = computed(() => this.address(true, this.day()));

  constructor() {
    // The installed app stays open over midnight
    inject(Events)
      .on(documentEvents.becameVisible)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.today.set(dayOf(new Date())));
    effect(() => {
      const { from, to } = this.range();
      // Days to come have nothing to show
      untracked(() => this.dispatch.opened({ from, to: to < this.today() ? to : this.today() }));
    });
  }

  private address(month: boolean, date: string) {
    return { ...(month && { view: 'month' }), ...(date < this.today() && { date }) };
  }
}
