import { Component, input } from '@angular/core';
import type { EstimateStatus, EstimatorName } from '@jost/models';
import { AmountPipe } from '../amount';

/** What a model had said, in the numbers this compares. */
export interface ComparedEstimate {
  estimator: EstimatorName;
  model: string;
  status: EstimateStatus;
  kcal: number | null;
  sugar: number | null;
  unmatched: number;
  durationMs: number | null;
  costUsd: number | null;
}

export const ESTIMATOR_LABELS: Record<EstimatorName, string> = { hosted: 'Hosted model', ollama: 'Local model' };

/** The models side by side, next to what was on the plate (ADR 0021). */
@Component({
  selector: 'jost-estimate-comparison',
  imports: [AmountPipe],
  template: `
    <ul>
      <li>
        <strong>On the plate</strong>
        <span>{{ kcal() | amount: 'kcal' }} · {{ sugar() | amount: 'g' }} sugar</span>
      </li>
      @for (estimate of estimates(); track estimate.estimator) {
        <li>
          <strong>{{ names[estimate.estimator] }}</strong>
          @switch (estimate.status) {
            @case ('done') {
              <span>{{ estimate.kcal | amount: 'kcal' }} · {{ estimate.sugar | amount: 'g' }} sugar</span>
              <small>
                {{ estimate.model }}
                @if (estimate.durationMs !== null) {
                  · {{ seconds(estimate.durationMs) }} s
                }
                @if (estimate.costUsd !== null) {
                  · {{ cents(estimate.costUsd) }} US cents
                }
                @if (estimate.unmatched > 0) {
                  · without {{ estimate.unmatched }} unclear {{ estimate.unmatched === 1 ? 'food' : 'foods' }}
                }
              </small>
            }
            @case ('failed') {
              <span>No answer</span>
              <small>{{ estimate.model }}</small>
            }
            @default {
              <span>Still looking…</span>
              <small>{{ estimate.model }}</small>
            }
          }
        </li>
      }
    </ul>
  `,
  styleUrl: './estimate-comparison.component.scss',
})
export class EstimateComparisonComponent {
  readonly kcal = input.required<number | null>();
  readonly sugar = input.required<number | null>();
  readonly estimates = input.required<readonly ComparedEstimate[]>();

  protected readonly names = ESTIMATOR_LABELS;

  protected seconds(ms: number): number {
    return Math.max(1, Math.round(ms / 1000));
  }

  protected cents(usd: number): string {
    return (usd * 100).toFixed(1);
  }
}
