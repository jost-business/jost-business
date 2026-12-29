import { Component, computed, inject } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { MeasurementStore, modelsPageEvents, off } from '@jost/meals/state';
import { AmountPipe, DifferencePipe, ESTIMATOR_LABELS, ModelResultComponent } from '@jost/meals/ui';

/** Which model estimates better: how far each was off on the meals that were weighed (ADR 0021). */
@Component({
  selector: 'jost-models-page',
  imports: [AmountPipe, DatePipe, DifferencePipe, ModelResultComponent, RouterLink],
  templateUrl: './models-page.component.html',
  styleUrls: ['../page.scss', './models-page.component.scss'],
})
export class ModelsPageComponent {
  protected readonly store = inject(MeasurementStore);
  protected readonly dispatch = injectDispatch(modelsPageEvents);

  protected readonly meals = computed(() =>
    (this.store.meals() ?? []).map(meal => ({
      ...meal,
      models: meal.estimates.map(estimate => ({
        name: ESTIMATOR_LABELS[estimate.estimator],
        failed: estimate.status === 'failed',
        off: off(estimate, meal, 'kcal'),
      })),
    })),
  );

  constructor() {
    this.dispatch.opened();
  }
}
