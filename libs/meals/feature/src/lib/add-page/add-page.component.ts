import { Component, computed, DOCUMENT, effect, inject, input, linkedSignal, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Router, RouterLink } from '@angular/router';
import { Events, injectDispatch } from '@ngrx/signals/events';
import { MAX_HINT_LENGTH } from '@jost/models';
import { addPageEvents, dayOf, isDay, localDateTime, mealsApiEvents, NewMealStore } from '@jost/meals/state';

/** A meal starts with its photo; a note tells what the photo cannot. */
@Component({
  selector: 'jost-add-page',
  imports: [RouterLink],
  templateUrl: './add-page.component.html',
  styleUrls: ['../page.scss', './add-page.component.scss'],
})
export class AddPageComponent {
  /** The day the user came from (?date=), if it is not today. */
  readonly date = input<string>();

  protected readonly store = inject(NewMealStore);
  protected readonly dispatch = injectDispatch(addPageEvents);
  protected readonly maxHint = MAX_HINT_LENGTH;

  protected readonly now = localDateTime(new Date());
  protected readonly eatenAt = linkedSignal(() => {
    const date = this.date();
    return isDay(date) && date < this.now.slice(0, 10) ? `${date}T12:00` : this.now;
  });
  protected readonly hint = signal('');
  protected readonly back = computed(() => {
    const date = this.date();
    return isDay(date) ? { date } : {};
  });

  /** The photo as an address for <img>, given back when another one comes or the page goes. */
  protected readonly preview = signal<string | null>(null);

  constructor() {
    const { URL } = inject(DOCUMENT).defaultView as Window & typeof globalThis;
    effect(onCleanup => {
      const photo = this.store.photo();
      const url = photo && URL.createObjectURL(photo);
      this.preview.set(url);
      if (url) onCleanup(() => URL.revokeObjectURL(url));
    });

    const router = inject(Router);
    inject(Events)
      .on(mealsApiEvents.mealAdded)
      .pipe(takeUntilDestroyed())
      // In place of this page: going back leads to the day, not to an empty form
      .subscribe(({ payload }) => void router.navigate(['/', payload.meal.id], { replaceUrl: true }));

    this.dispatch.opened();
  }

  protected choose(field: HTMLInputElement): void {
    const photo = field.files?.[0];
    // Emptied, so choosing the same photo again is a change too
    field.value = '';
    if (photo) this.dispatch.photoChosen({ photo, id: crypto.randomUUID() });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    const eatenAt = new Date(this.eatenAt());
    // An emptied time field: the browser says so at the field (required)
    if (Number.isNaN(eatenAt.getTime())) return;
    this.dispatch.submitted({ eatenAt: eatenAt.toISOString(), eatenOn: dayOf(eatenAt), hint: this.hint() });
  }
}
