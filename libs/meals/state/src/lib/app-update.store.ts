import { computed, inject } from '@angular/core';
import { signalStore } from '@ngrx/signals';
import { withAppUpdate } from '@jost/shared';
import { MealStore } from './meal.store';
import { NewMealStore } from './new-meal.store';

/** Tells when a new version of the app is ready; not while a reload would lose a photo or corrections. */
export const MealsUpdateStore = signalStore(
  { providedIn: 'root' },

  withAppUpdate(() => {
    const newMeal = inject(NewMealStore);
    const meal = inject(MealStore);
    return computed(() => newMeal.hasUnsentPhoto() || meal.edited());
  }),
);
