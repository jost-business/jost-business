import { Component, input, output } from '@angular/core';
import type { LearnLabelDto } from '@jost/models';

/**
 * Toggle buttons to narrow a list to some labels; several chosen show what
 * has any of them. "All" clears the choice.
 */
@Component({
  selector: 'jost-label-filter',
  templateUrl: './label-filter.component.html',
  styleUrl: './label-filter.component.scss',
})
export class LabelFilterComponent {
  readonly labels = input.required<LearnLabelDto[]>();
  readonly selected = input<number[]>([]);
  /** The group's name for screen readers. */
  readonly groupLabel = input('Show labels');

  /** The new choice, in id order so the same choice gives the same address. */
  readonly changed = output<number[]>();

  protected toggle(id: number): void {
    const selected = this.selected();
    const next = selected.includes(id) ? selected.filter(chosen => chosen !== id) : [...selected, id];
    this.changed.emit(next.sort((a, b) => a - b));
  }
}
