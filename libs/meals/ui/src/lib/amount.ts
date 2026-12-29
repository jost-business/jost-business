import { Pipe, type PipeTransform } from '@angular/core';
import type { NutrientTotals } from '@jost/models';

/** A value as the app writes it: whole numbers from 10 up, a decimal below; a dash for no value. */
export function formatAmount(amount: number | null, unit: string): string {
  if (amount === null) return '–';
  const digits = unit === 'kcal' || amount >= 10 ? 0 : 1;
  return `${amount.toLocaleString('en-CH', { maximumFractionDigits: digits })} ${unit}`;
}

/**
 * A total, which is a lower bound when the table has no value for some of
 * the foods: `at least 12 g`. Pass how many foods lack one.
 */
export function formatTotal({ amount, missing }: NutrientTotals[keyof NutrientTotals], unit: string): string {
  return amount !== null && missing > 0 ? `at least ${formatAmount(amount, unit)}` : formatAmount(amount, unit);
}

@Pipe({ name: 'amount' })
export class AmountPipe implements PipeTransform {
  transform(amount: number | null, unit: string): string {
    return formatAmount(amount, unit);
  }
}
