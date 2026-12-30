import { Component, computed, DestroyRef, effect, type ElementRef, inject, input, signal, untracked, viewChild } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { DatePipe } from '@angular/common';
import { Router, RouterLink } from '@angular/router';
import { Events, injectDispatch } from '@ngrx/signals/events';
import { type FoodDto, MAX_MEAL_ITEMS } from '@jost/models';
import { dayOf, foodSearchEvents, FoodSearchStore, MealApi, mealPageEvents, type MealRow, mealsApiEvents, MealStore } from '@jost/meals/state';
import { AmountPipe, EstimateComparisonComponent, FoodPickerComponent, FoodRowComponent, NutrientListComponent } from '@jost/meals/ui';

/** What the dialog picks a food for: a row, or null for a new one. */
interface Picking {
  row: MealRow | null;
  heading: string;
}

/** One meal: what the model saw, for the user to correct and confirm; later the same page to change it. */
@Component({
  selector: 'jost-meal-page',
  imports: [AmountPipe, DatePipe, EstimateComparisonComponent, FoodPickerComponent, FoodRowComponent, NutrientListComponent, RouterLink],
  templateUrl: './meal-page.component.html',
  styleUrls: ['../page.scss', './meal-page.component.scss'],
})
export class MealPageComponent {
  /** From the route (:id). */
  readonly id = input.required<string>();

  protected readonly store = inject(MealStore);
  protected readonly search = inject(FoodSearchStore);
  protected readonly dispatch = injectDispatch(mealPageEvents);
  private readonly dispatchSearch = injectDispatch(foodSearchEvents);
  private readonly api = inject(MealApi);

  /** What a photo hides, and what makes the most of the calories a model misses. */
  protected readonly hidden = ['Oil', 'Butter', 'Sauce', 'Sugar'];
  protected readonly picking = signal<Picking | null>(null);
  protected readonly photoUrl = computed(() => this.api.photoUrl(this.id()));
  protected readonly dayParams = computed(() => dayParams(this.store.loaded()?.eatenOn));
  protected readonly confirmed = computed(() => this.store.loaded()?.status === 'confirmed');
  private readonly heading = viewChild.required<ElementRef<HTMLElement>>('heading');
  /** One per meal opened: tapped again after a lost answer, it is still one new meal. */
  private readonly copyId = computed(() => (this.id(), crypto.randomUUID()));
  protected readonly isFull = computed(() => this.store.rows().length >= MAX_MEAL_ITEMS);
  /** Nothing to edit yet, and a model is still at it. */
  protected readonly waiting = computed(() => this.store.loaded()?.status === 'estimating' && this.store.rows().length === 0);
  protected readonly failed = computed(() => this.store.loaded()?.status === 'failed' && this.store.rows().length === 0);

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => this.dispatch.opened({ id }));
    });
    // The button tapped is gone on the page of the new meal: start at its top
    effect(() => {
      if (this.store.justCopied()) this.heading().nativeElement.focus();
    });
    const router = inject(Router);
    inject(Events)
      .on(mealsApiEvents.mealConfirmed, mealsApiEvents.mealDeleted)
      .pipe(takeUntilDestroyed())
      .subscribe(({ payload }) => {
        // The answer to a change of the meal before this one
        if (('meal' in payload ? payload.meal.id : payload.id) !== this.id()) return;
        const day = 'meal' in payload ? payload.meal.eatenOn : payload.eatenOn;
        void router.navigate(['/'], { queryParams: dayParams(day) });
      });
    inject(Events)
      .on(mealsApiEvents.mealCopied)
      .pipe(takeUntilDestroyed())
      // To the new one: the weights may be others this time
      .subscribe(({ payload }) => {
        if (payload.from === this.id()) void router.navigate(['/', payload.meal.id]);
      });
    inject(DestroyRef).onDestroy(() => this.dispatch.closed());
  }

  protected eatAgain(): void {
    const now = new Date();
    this.dispatch.eatenAgain({ copyId: this.copyId(), eatenAt: now.toISOString(), eatenOn: dayOf(now) });
  }

  protected pickFor(row: MealRow): void {
    this.dispatchSearch.opened();
    // Nothing to offer: search for what the model called it
    if (row.alternatives.length === 0 && !row.food && row.suggestedName) this.dispatchSearch.typed({ text: row.suggestedName });
    this.picking.set({ row, heading: row.food ? `Instead of ${row.food.name}` : `Which food is “${row.suggestedName}”?` });
  }

  protected pickNew(text = ''): void {
    this.dispatchSearch.opened();
    if (text) this.dispatchSearch.typed({ text });
    this.picking.set({ row: null, heading: 'Add a food' });
  }

  protected typed(text: string): void {
    this.dispatchSearch.typed({ text });
  }

  protected chosen(food: FoodDto): void {
    const row = this.picking()?.row;
    if (row) this.dispatch.foodChosen({ key: row.key, food });
    else this.dispatch.foodAdded({ food });
    this.picking.set(null);
  }
}

function dayParams(day: string | undefined) {
  return day && day !== dayOf(new Date()) ? { date: day } : {};
}
