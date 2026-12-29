import { Component, computed, input } from '@angular/core';
import type { EstimatorName } from '@jost/models';
import { AmountPipe, DifferencePipe } from '../amount';
import { ESTIMATOR_LABELS } from '../estimate-comparison/estimate-comparison.component';

/** How one model did over the weighed meals. */
export interface MeasuredModel {
  estimator: EstimatorName;
  model: string;
  promptVersion: string | null;
  photoEdge: number | null;
  meals: number;
  compared: number;
  early: boolean;
  failed: number;
  unclear: number;
  incomplete: number;
  kcalOff: number | null;
  kcalBias: number | null;
  sugarOff: number | null;
  durationMs: number | null;
  costUsd: number | null;
  shared: number;
  closest: number;
}

/** One model's numbers: how far off first, then what it takes. */
@Component({
  selector: 'jost-model-result',
  imports: [AmountPipe, DifferencePipe],
  template: `
    <h3>{{ name() }}</h3>
    <p class="how">{{ how() }}</p>
    <p class="off">
      <strong>{{ result().kcalOff | amount: 'kcal' }}</strong> off per meal
    </p>
    @if (result().early) {
      <p class="how">A first impression only: too few meals to tell.</p>
    }
    <dl>
      <div>
        <dt>On average too much or too little</dt>
        <dd>{{ result().kcalBias | difference: 'kcal' }}</dd>
      </div>
      <div>
        <dt>Sugar off per meal</dt>
        <dd>{{ result().sugarOff | amount: 'g' }}</dd>
      </div>
      @if (result().shared > 0) {
        <div>
          <dt>Closest</dt>
          <dd>{{ result().closest }} of {{ result().shared }}</dd>
        </div>
      }
      <div>
        <dt>Time</dt>
        <dd>{{ seconds() }}</dd>
      </div>
      <div>
        <dt>Cost per photo</dt>
        <dd>{{ cost() }}</dd>
      </div>
      <div>
        <dt>Meals compared</dt>
        <dd>{{ result().compared }} of {{ result().meals }}</dd>
      </div>
    </dl>
    @if (left(); as text) {
      <p class="how">{{ text }}</p>
    }
  `,
  styleUrl: './model-result.component.scss',
})
export class ModelResultComponent {
  readonly result = input.required<MeasuredModel>();

  protected readonly name = computed(() => ESTIMATOR_LABELS[this.result().estimator]);
  protected readonly how = computed(() => {
    const { model, photoEdge, promptVersion } = this.result();
    return [model, photoEdge && `photo ${photoEdge} px`, promptVersion && `prompt ${promptVersion}`].filter(Boolean).join(' · ');
  });
  protected readonly seconds = computed(() => {
    const ms = this.result().durationMs;
    return ms === null ? '–' : `${Math.max(1, Math.round(ms / 1000))} s`;
  });
  protected readonly cost = computed(() => {
    const usd = this.result().costUsd;
    return usd === null ? '–' : `${(usd * 100).toFixed(1)} US cents`;
  });
  /** Why some meals are not in the numbers. */
  protected readonly left = computed(() => {
    const { failed, unclear, incomplete } = this.result();
    return [
      failed && `${failed} without an answer`,
      unclear && `${unclear} with a food the table could not settle`,
      incomplete && `${incomplete} with a food on the plate that has no value`,
    ]
      .filter(Boolean)
      .join(', ');
  });
}
