import { Component, computed, input } from '@angular/core';
import { AmountPipe } from '../amount';

/** The day in one number: calories eaten, and what is left of the goal if there is one. */
@Component({
  selector: 'jost-day-goal',
  imports: [AmountPipe],
  template: `
    <p class="eaten">
      <strong>{{ eatenKcal() | amount: 'kcal' }}</strong>
      @if (goalKcal(); as goal) {
        <span>of {{ goal | amount: 'kcal' }}</span>
      }
    </p>
    @if (goalKcal()) {
      <!-- Says what the line below says -->
      <div class="bar" [class.over]="left() < 0" aria-hidden="true"><span [style.width.%]="percent()"></span></div>
      <p class="left" [class.over]="left() < 0">
        @if (left() < 0) {
          {{ -left() | amount: 'kcal' }} over the goal
        } @else {
          {{ left() | amount: 'kcal' }} left
        }
      </p>
    }
  `,
  styleUrl: './day-goal.component.scss',
})
export class DayGoalComponent {
  readonly eatenKcal = input.required<number>();
  readonly goalKcal = input.required<number | null>();

  protected readonly left = computed(() => Math.round(this.goalKcal() ?? 0) - Math.round(this.eatenKcal()));
  protected readonly percent = computed(() => Math.min(100, (this.eatenKcal() / (this.goalKcal() || 1)) * 100));
}
