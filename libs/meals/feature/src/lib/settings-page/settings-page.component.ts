import { Component, inject, linkedSignal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { injectDispatch } from '@ngrx/signals/events';
import { MAX_GOAL_KCAL, MIN_GOAL_KCAL } from '@jost/models';
import { GoalStore, settingsPageEvents } from '@jost/meals/state';

/** The one number the user sets, calories a day not to go over, and the way to the comparison of the models. */
@Component({
  selector: 'jost-meals-settings-page',
  imports: [RouterLink],
  template: `
    <header>
      <a routerLink="/">Back to the day</a>
      <h1>Settings</h1>
    </header>

    <section aria-labelledby="goal-title">
      <h2 id="goal-title">Daily goal</h2>
      @switch (store.status()) {
        @case ('loading') {
          <p class="soft">Loading…</p>
        }
        @case ('failed') {
          <p class="error" role="alert">The goal could not be loaded: {{ store.error() }}</p>
          <button type="button" (click)="dispatch.opened()">Try again</button>
        }
        @case ('ready') {
          <form (submit)="save($event)">
            <label for="goal">Calories a day, not more than (kcal)</label>
            <input
              #field
              id="goal"
              type="number"
              inputmode="numeric"
              step="1"
              aria-describedby="goal-hint"
              [min]="min"
              [max]="max"
              [value]="typed()"
              (input)="typed.set(field.value)"
            />
            <p id="goal-hint" class="soft">Counts from today; the days before keep the goal they had. Leave it empty for no goal.</p>
            @if (store.error(); as error) {
              <p class="error" role="alert">The goal was not saved: {{ error }}</p>
            }
            <button type="submit" class="primary" [disabled]="store.saving()">Save</button>
            <p class="soft" role="status">{{ store.saved() ? 'Saved.' : '' }}</p>
          </form>
        }
      }
    </section>

    <section aria-labelledby="models-title">
      <h2 id="models-title">Models</h2>
      <p class="soft">The meals you weighed show how close the models come.</p>
      <a class="more" routerLink="/models">Compare the models</a>
    </section>
  `,
  styleUrls: ['../page.scss', './settings-page.component.scss'],
})
export class SettingsPageComponent {
  protected readonly store = inject(GoalStore);
  protected readonly dispatch = injectDispatch(settingsPageEvents);
  protected readonly min = MIN_GOAL_KCAL;
  protected readonly max = MAX_GOAL_KCAL;
  protected readonly typed = linkedSignal(() => String(this.store.kcal() ?? ''));

  constructor() {
    this.dispatch.opened();
  }

  /** The browser has checked the limits before a form is submitted. */
  protected save(event: Event): void {
    event.preventDefault();
    this.dispatch.goalSubmitted({ kcal: this.typed() === '' ? null : Number(this.typed()) });
  }
}
