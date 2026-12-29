import { Component, computed, input } from '@angular/core';
import { NUTRIENTS, type NutrientTotals } from '@jost/models';
import { formatTotal } from '../amount';

const GROUPS = [
  { group: 'more', title: 'More' },
  { group: 'vitamins', title: 'Vitamins' },
  { group: 'minerals', title: 'Minerals' },
] as const;

/** Every value there is of a meal or a day: the main ones first, the rest one tap away. */
@Component({
  selector: 'jost-nutrient-list',
  templateUrl: './nutrient-list.component.html',
  styleUrl: './nutrient-list.component.scss',
})
export class NutrientListComponent {
  readonly totals = input.required<NutrientTotals>();

  protected readonly main = computed(() => this.rows('main'));
  protected readonly groups = computed(() => GROUPS.map(({ group, title }) => ({ title, rows: this.rows(group) })));

  private rows(group: (typeof NUTRIENTS)[number]['group']) {
    return NUTRIENTS.filter(nutrient => nutrient.group === group).map(({ key, name, unit }) => ({ key, name, value: formatTotal(this.totals()[key], unit) }));
  }
}
