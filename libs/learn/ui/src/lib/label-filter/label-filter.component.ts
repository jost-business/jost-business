import { Component, computed, input, output } from '@angular/core';
import type { LearnLabelDto } from '@jost/models';

/**
 * Toggle buttons to narrow a list to some labels; several chosen show what
 * has any of them. "All" clears the choice. Folded away behind a line that
 * names the choice, so many labels do not push the content off a phone.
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
  /** Offers "No label" next to the labels, for pages that can show what has none. */
  readonly noLabelOption = input(false);
  readonly unlabelled = input(false);
  readonly unlabelledChanged = output<boolean>();

  /** The new choice, in id order so the same choice gives the same address. */
  readonly changed = output<number[]>();

  protected readonly choice = computed(() => {
    const selected = this.selected();
    const unlabelled = this.unlabelled();
    if (selected.length === 0) return unlabelled ? 'No label' : 'All';
    const names = this.labels()
      .filter(label => selected.includes(label.id))
      .map(label => label.name);
    if (unlabelled) names.push('No label');
    // Ids from an old link may name labels that are gone; the filter still holds
    return names.length > 0 ? names.join(', ') : 'Unknown labels';
  });

  protected showAll(): void {
    this.changed.emit([]);
    if (this.unlabelled()) this.unlabelledChanged.emit(false);
  }

  protected toggle(id: number): void {
    const selected = this.selected();
    const next = selected.includes(id) ? selected.filter(chosen => chosen !== id) : [...selected, id];
    this.changed.emit(next.sort((a, b) => a - b));
  }
}
