import { Component, computed, DestroyRef, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { Events, injectDispatch } from '@ngrx/signals/events';
import { documentEvents } from '@jost/shared';
import { addDays, dayOf, dayPageEvents, DayStore, isDay, MealApi } from '@jost/meals/state';
import { DayGoalComponent, MealCardComponent, NutrientListComponent } from '@jost/meals/ui';

/** One day: how much was eaten of what may be, the meals, and every value of the food table. */
@Component({
  selector: 'jost-day-page',
  imports: [DatePipe, DayGoalComponent, MealCardComponent, NutrientListComponent, RouterLink],
  templateUrl: './day-page.component.html',
  styleUrls: ['../page.scss', './day-page.component.scss'],
})
export class DayPageComponent {
  /** From the address (?date=); without one, today. */
  readonly date = input<string>();

  protected readonly store = inject(DayStore);
  protected readonly dispatch = injectDispatch(dayPageEvents);
  private readonly api = inject(MealApi);

  private readonly today = signal(dayOf(new Date()));
  protected readonly day = computed(() => {
    const date = this.date();
    return isDay(date) ? date : this.today();
  });
  protected readonly isToday = computed(() => this.day() === this.today());
  protected readonly before = computed(() => ({ date: addDays(this.day(), -1) }));
  /** Today has no date in its address, so a bookmark or the installed app opens on the day it is then. */
  protected readonly after = computed(() => this.dayParams(addDays(this.day(), 1)));
  protected readonly addParams = computed(() => this.dayParams(this.day()));

  constructor() {
    effect(() => {
      const date = this.day();
      untracked(() => this.dispatch.opened({ date }));
    });
    // The installed app stays open over midnight
    inject(Events)
      .on(documentEvents.becameVisible)
      .pipe(takeUntilDestroyed())
      .subscribe(() => this.today.set(dayOf(new Date())));
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());
  }

  protected photoUrl(id: string): string {
    return this.api.photoUrl(id);
  }

  protected dayParams(date: string) {
    return date === this.today() ? {} : { date };
  }
}
