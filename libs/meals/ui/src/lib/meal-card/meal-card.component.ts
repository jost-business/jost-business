import { Component, computed, input } from '@angular/core';
import { DatePipe } from '@angular/common';
import { RouterLink } from '@angular/router';
import { type MealDto, sumNutrients } from '@jost/models';
import { formatTotal } from '../amount';

/** One meal in the list of a day; the whole card opens it. */
@Component({
  selector: 'jost-meal-card',
  imports: [DatePipe, RouterLink],
  template: `
    <a [routerLink]="['/', meal().id]">
      <img [src]="photoUrl()" alt="" width="72" height="72" loading="lazy" />
      <span class="text">
        <span class="time">{{ meal().eatenAt | date: 'HH:mm' }}</span>
        @switch (meal().status) {
          @case ('confirmed') {
            <strong>{{ kcal() }}</strong>
            <span class="soft">{{ sugar() }} sugar · {{ names() }}</span>
          }
          @case ('estimating') {
            <strong>Looking at the photo…</strong>
            <span class="soft">Does not count yet</span>
          }
          @case ('suggested') {
            <strong>Ready to check</strong>
            <span class="soft">Does not count yet</span>
          }
          @case ('failed') {
            <strong>No suggestion</strong>
            <span class="soft">Open it to try again</span>
          }
        }
      </span>
    </a>
  `,
  styleUrl: './meal-card.component.scss',
})
export class MealCardComponent {
  readonly meal = input.required<MealDto>();
  readonly photoUrl = input.required<string>();

  private readonly totals = computed(() => sumNutrients(this.meal().items));
  protected readonly kcal = computed(() => formatTotal(this.totals().kcal, 'kcal'));
  protected readonly sugar = computed(() => formatTotal(this.totals().sugar, 'g'));
  protected readonly names = computed(() =>
    this.meal()
      .items.map(({ name }) => name)
      .join(', '),
  );
}
