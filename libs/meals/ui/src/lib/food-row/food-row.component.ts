import { Component, computed, input, output } from '@angular/core';
import { type FoodDto, MAX_ITEM_GRAMS } from '@jost/models';
import { formatAmount } from '../amount';

/** How much − and + change the weight by. */
const STEP_GRAMS = 10;

/** One food of a meal: what it is, how much of it, and what that makes. */
@Component({
  selector: 'jost-food-row',
  templateUrl: './food-row.component.html',
  styleUrl: './food-row.component.scss',
})
export class FoodRowComponent {
  /** Null while the user still has to choose one. */
  readonly food = input.required<FoodDto | null>();
  readonly grams = input.required<number>();
  /** What the model called it. */
  readonly suggestedName = input<string | null>(null);
  /** The food is the user's choice of last time for these words. */
  readonly remembered = input(false);
  readonly readOnly = input(false);

  readonly gramsChanged = output<number>();
  readonly choosing = output<void>();
  readonly removed = output<void>();

  protected readonly maxGrams = MAX_ITEM_GRAMS;
  protected readonly name = computed(() => this.food()?.name ?? this.suggestedName() ?? 'Unknown food');
  protected readonly valid = computed(() => Number.isInteger(this.grams()) && this.grams() > 0 && this.grams() <= MAX_ITEM_GRAMS);
  protected readonly kcal = computed(() => this.share('kcal', 'kcal'));
  protected readonly sugar = computed(() => this.share('sugar', 'g'));

  protected step(direction: 1 | -1): void {
    const next = (Math.round(this.grams() / STEP_GRAMS) + direction) * STEP_GRAMS;
    this.gramsChanged.emit(Math.min(MAX_ITEM_GRAMS, Math.max(STEP_GRAMS, next || STEP_GRAMS)));
  }

  /** An emptied field is not a weight: the row says so, and the meal cannot be saved until it is one. */
  protected typed(field: HTMLInputElement): void {
    this.gramsChanged.emit(Number.isNaN(field.valueAsNumber) ? 0 : field.valueAsNumber);
  }

  private share(key: 'kcal' | 'sugar', unit: string): string {
    const per100g = this.food()?.values[key];
    return formatAmount(per100g === undefined || !this.valid() ? null : (per100g * this.grams()) / 100, unit);
  }
}
