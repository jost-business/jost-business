import { Component, computed, input } from '@angular/core';
import { LEARN_LANGUAGES, type LearnerProgressDto } from '@jost/models';
import { dateTime, duration } from '../format';

/**
 * How a learner is doing, one section per set: where the cards stand, how
 * much they learned lately, and the words they keep forgetting (ADR 0013).
 */
@Component({
  selector: 'jost-progress-view',
  templateUrl: './progress-view.component.html',
  styleUrl: './progress-view.component.scss',
})
export class ProgressViewComponent {
  readonly progress = input.required<LearnerProgressDto>();

  protected readonly sets = computed(() =>
    this.progress().sets.map(set => ({
      ...set,
      name: LEARN_LANGUAGES[set.language].name,
      lang: LEARN_LANGUAGES[set.language].lang,
      share: { new: percent(set.new, set.cards), learning: percent(set.learning, set.cards), learned: percent(set.learned, set.cards) },
    })),
  );
  protected readonly dateTime = dateTime;
  protected readonly duration = duration;
}

function percent(part: number, whole: number): number {
  return whole > 0 ? (part / whole) * 100 : 0;
}
